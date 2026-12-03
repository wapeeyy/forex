"""Hosted EA: ciphertext-only credentials, never readable by customers/admins, erased after provisioning;
worker-scoped claims; fresh bridge token for the hosted terminal; stop flow."""
import base64
import hashlib
import json
import secrets
import uuid

import pytest
from psycopg import errors

from conftest import as_user, grant_role
from test_phase5_bridge import acct

KEY = base64.b64encode(b"k" * 300).decode()          # stands in for an SPKI public key (format checked only)
CT = base64.b64encode(b"c" * 256).decode()            # stands in for RSA-OAEP ciphertext


def worker(db, capacity=2, key=True, beat=True):
    tok = "apxw_" + secrets.token_hex(24)
    h = hashlib.sha256(tok.encode()).hexdigest()
    wid = db.execute("insert into execution_workers (name, region, os, capacity_max, token_hash, token_prefix, last_heartbeat_at) "
                     "values (%s,'SG','sim',%s,%s,%s, case when %s then now() end) returning id::text",
                     (f"w-{uuid.uuid4().hex[:8]}", capacity, h, tok[:12], beat)).fetchone()[0]
    if key:
        svc(db, "select worker_set_public_key(%s,%s)", (h, KEY))
    return wid, h


def svc(db, q, args=()):
    with as_user(db, None, role="service_role") as cur:
        cur.execute(q, args); return cur.fetchone()[0]


def request(db, uid, acc, wid, template="VANTAGE", server="VantageMarkets-Live 11"):
    with as_user(db, uid) as cur:
        cur.execute("select hosting_request(%s,%s,%s,%s,%s)::text", (acc, wid, template, server, CT)); return cur.fetchone()[0]


@pytest.fixture(autouse=True)
def isolate_workers(db):
    db.execute("update execution_workers set status = 'DISABLED'")   # earlier tests' workers must not be picked
    yield


def test_public_key_only_from_live_worker_with_capacity(db, make_user):
    a = make_user()
    with as_user(db, a["id"]) as cur:
        cur.execute("select hosting_public_key()"); assert cur.fetchone()[0] == {"available": False}
    worker(db, beat=False)                                       # no recent heartbeat → not offered
    wid, _ = worker(db)
    with as_user(db, a["id"]) as cur:
        cur.execute("select hosting_public_key()"); k = cur.fetchone()[0]
    assert k["available"] and k["worker_id"] == wid and k["public_key"] == KEY and k["alg"] == "RSA-OAEP-256"


def test_ciphertext_never_readable_by_customer_or_admin(db, make_user):
    a, adm = make_user(), make_user()
    grant_role(db, adm["id"], "admin")
    acc = acct(db, a["id"]); wid, _ = worker(db)
    request(db, a["id"], acc, wid)
    for uid in (a["id"], adm["id"]):
        with as_user(db, uid) as cur:
            with pytest.raises(errors.InsufficientPrivilege):
                cur.execute("select credential_ciphertext from hosting_requests")
    with as_user(db, a["id"]) as cur:
        cur.execute("select status, template_id from hosting_requests where broker_account_id = %s", (acc,))
        assert cur.fetchone() == ("PENDING", "VANTAGE")


def test_cannot_host_someone_elses_account_or_twice(db, make_user):
    a, b = make_user(), make_user()
    acc = acct(db, a["id"]); wid, _ = worker(db)
    with as_user(db, b["id"]) as cur:
        with pytest.raises(errors.InsufficientPrivilege):
            cur.execute("select hosting_request(%s,%s,'VANTAGE','X-Live',%s)", (acc, wid, CT))
    request(db, a["id"], acc, wid)
    with as_user(db, a["id"]) as cur:
        with pytest.raises(errors.UniqueViolation):
            cur.execute("select hosting_request(%s,%s,'VANTAGE','X-Live',%s)", (acc, wid, CT))


def test_worker_claims_only_its_jobs_and_gets_fresh_bridge_token(db, make_user):
    a = make_user(); acc = acct(db, a["id"])
    wid, h = worker(db); _, h2 = worker(db)
    request(db, a["id"], acc, wid)
    assert svc(db, "select worker_claim_jobs(%s)", (h2,))["jobs"] == []
    jobs = svc(db, "select worker_claim_jobs(%s)", (h,))["jobs"]
    assert len(jobs) == 1 and jobs[0]["kind"] == "START" and jobs[0]["ciphertext"] == CT and jobs[0]["login"] == "70000001"
    tok = jobs[0]["bridge_token"]
    assert tok.startswith("apxb_")
    n = db.execute("select count(*) from bridge_tokens where broker_account_id = %s and revoked_at is null and token_hash = encode(extensions.digest(%s,'sha256'),'hex')", (acc, tok)).fetchone()[0]
    assert n == 1
    assert svc(db, "select worker_claim_jobs(%s)", (h,))["jobs"] == []          # claimed once


def test_report_erases_ciphertext_and_notifies(db, make_user):
    a = make_user(); acc = acct(db, a["id"]); wid, h = worker(db)
    jid = request(db, a["id"], acc, wid)
    svc(db, "select worker_claim_jobs(%s)", (h,))
    assert svc(db, "select worker_report_job(%s,%s,'STOPPED')", (h, jid))["code"] == "invalid_transition"
    assert svc(db, "select worker_report_job(%s,%s,'RUNNING',null,'Logged in to VantageMarkets-Live 11')", (h, jid))["ok"]
    assert db.execute("select credential_ciphertext, status from hosting_requests where id = %s", (jid,)).fetchone() == (None, "RUNNING")
    with as_user(db, a["id"]) as cur:
        cur.execute("select count(*) from notifications where title = 'Your MT5 is running on APEX'"); assert cur.fetchone()[0] == 1


def test_login_failed_erases_and_allows_retry(db, make_user):
    a = make_user(); acc = acct(db, a["id"]); wid, h = worker(db)
    jid = request(db, a["id"], acc, wid)
    svc(db, "select worker_claim_jobs(%s)", (h,))
    svc(db, "select worker_report_job(%s,%s,'LOGIN_FAILED','invalid_account','Wrong password or server')", (h, jid))
    assert db.execute("select credential_ciphertext from hosting_requests where id = %s", (jid,)).fetchone()[0] is None
    assert request(db, a["id"], acc, wid) == jid                                 # retry reuses the row


def test_stop_flow(db, make_user):
    a = make_user(); acc = acct(db, a["id"]); wid, h = worker(db)
    jid = request(db, a["id"], acc, wid)
    svc(db, "select worker_claim_jobs(%s)", (h,)); svc(db, "select worker_report_job(%s,%s,'RUNNING')", (h, jid))
    with as_user(db, a["id"]) as cur:
        cur.execute("select hosting_stop(%s)", (acc,))
    jobs = svc(db, "select worker_claim_jobs(%s)", (h,))["jobs"]
    assert jobs == [{"id": jid, "kind": "STOP", "broker_account_id": acc}]
    assert svc(db, "select worker_report_job(%s,%s,'STOPPED')", (h, jid))["ok"]
    assert db.execute("select count(*) from bridge_tokens where broker_account_id = %s and revoked_at is null", (acc,)).fetchone()[0] == 0
    assert db.execute("select count(*) from worker_assignments where broker_account_id = %s", (acc,)).fetchone()[0] == 0


def test_customers_cannot_call_worker_functions(db, make_user):
    a = make_user()
    with as_user(db, a["id"]) as cur:
        with pytest.raises(errors.InsufficientPrivilege):
            cur.execute("select worker_claim_jobs('x')")


def test_templates_visible(db, make_user):
    a = make_user()
    with as_user(db, a["id"]) as cur:
        cur.execute("select id from broker_templates order by id"); assert [r[0] for r in cur.fetchall()] >= ["OTHER", "VANTAGE", "XM"]
