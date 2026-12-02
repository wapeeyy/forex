"""Phase 7 DB guarantees for risk profiles (independent of the API)."""
import json

import pytest
from psycopg import errors

from conftest import as_user, grant_role

BA = "insert into broker_accounts (user_id, broker_name, account_label, account_number_reference, account_type, server_name) values (%s,'Broker','L',%s,'DEMO','S-1') returning id::text"


def acct(db, uid, login="81000001"):
    with as_user(db, uid) as cur:
        cur.execute(BA, (uid, login)); return cur.fetchone()[0]


def setr(db, uid, acc, s):
    with as_user(db, uid) as cur:
        cur.execute("select customer_set_risk_settings(%s, %s::jsonb)", (acc, json.dumps(s) if isinstance(s, dict) else s))


@pytest.mark.parametrize("bad,err", [
    ('{"max_lot": -1}', errors.CheckViolation), ('{"max_lot": 1e400}', errors.CheckViolation),
    ('{"max_positions": 2.5}', errors.InvalidParameterValue), ('{"nope": 1}', errors.InvalidParameterValue),
    ('{"max_lot": "1"}', errors.InvalidParameterValue), ('{"max_lot": null}', errors.InvalidParameterValue)])
def test_invalid_values_rejected_in_db(db, make_user, bad, err):
    a = make_user(); acc = acct(db, a["id"])
    with pytest.raises(err):
        setr(db, a["id"], acc, bad)


def test_ceiling_enforced_and_admin_only(db, make_user):
    a, adm = make_user(), make_user(); grant_role(db, adm["id"], "admin")
    acc = acct(db, a["id"])
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, a["id"]) as cur:
            cur.execute("select admin_set_risk_limits(%s, '{\"max_lot\": 50}'::jsonb)", (acc,))
    with as_user(db, adm["id"]) as cur:
        cur.execute("select admin_set_risk_limits(%s, '{\"max_lot\": 1}'::jsonb)", (acc,))
    with pytest.raises(errors.CheckViolation):
        setr(db, a["id"], acc, {"max_lot": 1.5})
    setr(db, a["id"], acc, {"max_lot": 1})
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, a["id"]) as cur:
            cur.execute("update risk_profiles set admin_limits='{}' where broker_account_id=%s", (acc,))
    with pytest.raises(errors.CheckViolation):     # admins are bounded too
        with as_user(db, adm["id"]) as cur:
            cur.execute("select admin_set_risk_limits(%s, '{\"max_lot\": 1000}'::jsonb)", (acc,))


def test_cannot_attach_profile_to_another_users_account(db, make_user):
    a, b = make_user(), make_user()
    acc_b = acct(db, b["id"], "81000002")
    with pytest.raises(errors.InsufficientPrivilege):
        setr(db, a["id"], acc_b, {"max_lot": 1})
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, a["id"]) as cur:
            cur.execute("insert into risk_profiles (user_id, broker_account_id, profile_name, risk_settings) values (%s,%s,'x','{}')", (a["id"], acc_b))


def test_engine_functions_are_service_only(db, make_user):
    a = make_user(); acc = acct(db, a["id"])
    for sql in ["select record_risk_evaluation(%s,'ALLOW','[]','[]',now())", "select effective_risk_limits(%s)"]:
        with pytest.raises(errors.InsufficientPrivilege):
            with as_user(db, a["id"]) as cur:
                cur.execute(sql, (acc,))
