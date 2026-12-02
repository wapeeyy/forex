"""Phase 5 RLS: bridge tokens and account snapshots are private; ingestion is service-only."""
import pytest
from psycopg import errors

from conftest import as_user

BA = "insert into broker_accounts (user_id, broker_name, account_label, account_number_reference, account_type, server_name) values (%s,'Vantage','Main',%s,'DEMO','V-Demo') returning id::text"


def acct(db, uid, login="70000001"):
    with as_user(db, uid) as cur:
        cur.execute(BA, (uid, login)); return cur.fetchone()[0]


def token(db, uid, acc):
    with as_user(db, uid) as cur:
        cur.execute("select create_bridge_token(%s)", (acc,)); return cur.fetchone()[0]


def ingest(db, tok, login="70000001", seq=1):
    import json
    p = {"seq": seq, "source": "simulator", "terminal": {"connected": True, "broker_connected": True},
         "account": {"login": login, "server": "V-Demo", "currency": "USD", "balance": 1000, "equity": 1001, "margin": 0, "free_margin": 1001},
         "ea": {"state": None}, "positions": []}
    with as_user(db, None, role="service_role") as cur:
        cur.execute("select bridge_ingest(encode(extensions.digest(%s,'sha256'),'hex'), %s::jsonb)", (tok, json.dumps(p)))
        return cur.fetchone()[0]


def test_token_hash_column_not_readable(db, make_user):
    a = make_user(); acc = acct(db, a["id"]); token(db, a["id"], acc)
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, a["id"]) as cur:
            cur.execute("select token_hash from bridge_tokens")
    with as_user(db, a["id"]) as cur:
        cur.execute("select token_prefix from bridge_tokens"); assert len(cur.fetchall()) == 1


def test_snapshot_private_to_owner(db, make_user):
    a, b = make_user(), make_user()
    acc = acct(db, a["id"]); tok = token(db, a["id"], acc)
    assert ingest(db, tok)["ok"] is True
    with as_user(db, a["id"]) as cur:
        cur.execute("select count(*) from account_state"); assert cur.fetchone()[0] == 1
    with as_user(db, b["id"]) as cur:
        cur.execute("select count(*) from account_state"); assert cur.fetchone()[0] == 0
        cur.execute("select count(*) from bridge_tokens"); assert cur.fetchone()[0] == 0


def test_customers_cannot_ingest_or_write_state(db, make_user):
    a = make_user(); acc = acct(db, a["id"])
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, a["id"]) as cur:
            cur.execute("select bridge_ingest('x', '{}'::jsonb)")
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, a["id"]) as cur:
            cur.execute("insert into account_state (broker_account_id, source, seq, currency, balance, equity, margin, free_margin) values (%s,'bridge',1,'USD',1,1,0,1)", (acc,))
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, a["id"]) as cur:
            cur.execute("insert into bridge_tokens (broker_account_id, user_id, token_hash, token_prefix) values (%s,%s,%s,'apxb_xxxxxxx')", (acc, a["id"], "a" * 64))


def test_ingest_rejections(db, make_user):
    a = make_user(); acc = acct(db, a["id"]); tok = token(db, a["id"], acc)
    assert ingest(db, tok, seq=5)["ok"] is True
    assert ingest(db, tok, seq=5)["code"] == "stale_sequence"
    assert ingest(db, tok, login="70000002", seq=6)["code"] == "account_mismatch"
    assert ingest(db, "apxb_wrong", seq=7)["code"] == "invalid_token"
    with as_user(db, a["id"]) as cur:
        cur.execute("select revoke_bridge_token(%s)", (acc,))
    assert ingest(db, tok, seq=8)["code"] == "invalid_token"


def test_peak_equity_tracked(db, make_user):
    import json
    a = make_user(); acc = acct(db, a["id"]); tok = token(db, a["id"], acc)
    ingest(db, tok, seq=1)
    with db.cursor() as cur:
        cur.execute("select peak_equity from account_state where broker_account_id=%s", (acc,)); assert float(cur.fetchone()[0]) == 1001.0
