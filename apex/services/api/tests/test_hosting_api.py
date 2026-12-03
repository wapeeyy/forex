"""Hosted EA end to end: real RSA-OAEP encryption (as the browser does), API never sees the password,
worker decrypts locally, binds to account+login, reports; stop flow."""
from pathlib import Path

import pytest

from apex_agent.hosting import HostingAgent, KeyStore, SimHostingDriver, encrypt_for_worker

from .conftest import db_exec, integration
from .helpers import new_account, rpc
from .test_workers import mk_worker, no_rate_limit  # noqa: F401  (fixture cleans test workers)

pytestmark = integration


@pytest.fixture()
def hosting(client, users, tmp_path):
    db_exec("update execution_workers set status = 'DISABLED' where name not like 'test-%%'")
    adm = users("admin")
    wid, tok = mk_worker(client, adm, "test-host-1", cap=2)
    agent = HostingAgent(client, tok, KeyStore(Path(tmp_path) / "k.pem").load_or_create(), SimHostingDriver())
    agent.publish_key()
    client.post("/v1/worker/heartbeat", headers={"Authorization": f"Worker {tok}"}, json={"agent_version": "t", "cpu_pct": 1, "ram_pct": 1})
    return wid, agent


def submit(u, acc, password, login="12345678", account_id=None):
    k = rpc(u, "hosting_public_key", {}).json()
    assert k["available"], k
    ct = encrypt_for_worker(k["public_key"], {"account_id": account_id or acc["id"], "login": login, "password": password})
    return rpc(u, "hosting_request", {"_account": acc["id"], "_worker": k["worker_id"], "_template": "VANTAGE", "_server": "VantageMarkets-Live 11", "_ciphertext": ct})


def status(acc):
    return db_exec("select status, credential_ciphertext is null, error_code from hosting_requests where broker_account_id = %s", acc["id"])[0]


def test_hosted_login_runs_and_password_only_on_worker(client, users, hosting):
    _, agent = hosting
    u = users(); acc = new_account(client, u)
    secret = "S3cret-Broker-Pw!"
    r = submit(u, acc, secret)
    assert r.status_code == 200, r.text
    assert secret not in str(db_exec("select row_to_json(h)::text from hosting_requests h where broker_account_id = %s", acc["id"]))
    assert agent.tick()[0][1] == "RUNNING"
    assert agent.driver.seen_passwords == [secret]
    assert status(acc) == ("RUNNING", True, None)
    tok = agent.driver.terminals["acc-" + acc["id"].replace("-", "")]["bridge_token"]
    assert tok.startswith("apxb_")


def test_wrong_password_login_failed_and_erased(client, users, hosting):
    _, agent = hosting
    u = users(); acc = new_account(client, u)
    submit(u, acc, "wrong"); agent.tick()
    assert status(acc) == ("LOGIN_FAILED", True, "invalid_account")


def test_ciphertext_for_another_account_is_refused(client, users, hosting):
    _, agent = hosting
    u = users(); acc = new_account(client, u); other = new_account(client, u, account_number_reference="87654321")
    submit(u, acc, "pw-12345", account_id=other["id"])       # replayed / swapped ciphertext
    agent.tick()
    assert status(acc) == ("FAILED", True, "credential_mismatch")
    assert agent.driver.seen_passwords == []


def test_stop_removes_terminal(client, users, hosting):
    _, agent = hosting
    u = users(); acc = new_account(client, u)
    submit(u, acc, "pw-12345"); agent.tick()
    assert rpc(u, "hosting_stop", {"_account": acc["id"]}).status_code in (200, 204)
    assert agent.tick()[0][1] == "STOPPED"
    assert agent.driver.terminals == {} and status(acc)[0] == "STOPPED"


def test_worker_endpoints_need_worker_token(client):
    assert client.post("/v1/worker/jobs").status_code == 401
    assert client.post("/v1/worker/jobs", headers={"Authorization": "Worker apxw_nope"}).status_code == 401
    assert client.post("/v1/worker/key", json={"public_key": "A" * 300}).status_code == 401
