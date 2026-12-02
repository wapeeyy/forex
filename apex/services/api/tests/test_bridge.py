"""Phase 5 — read-only bridge: token auth, validation, replay protection, stale/disconnected derivation."""
from datetime import datetime, timedelta, timezone

from apex_agent.bridge_sim import SimState, build_payload, send

from .conftest import db_exec, integration
from .helpers import bridge_token, new_account, rpc

pytestmark = integration
LOGIN, SERVER = "12345678", "VantageInternational-Demo"


def setup_bridge(client, users):
    u = users()
    acc = new_account(client, u)
    return u, acc, bridge_token(u, acc["id"])


def hb(client, token, payload):
    return client.post("/v1/agent/heartbeat", json=payload, headers={"Authorization": f"Agent {token}"})


def test_token_is_stored_hashed_and_shown_once(client, users):
    u, acc, tok = setup_bridge(client, users)
    assert tok.startswith("apxb_") and len(tok) == 69
    rows = db_exec("select token_hash, token_prefix from bridge_tokens where broker_account_id=%s", acc["id"])
    assert rows[0][0] != tok and len(rows[0][0]) == 64 and rows[0][1] == tok[:12]
    # customer cannot read the hash column
    r = rpc(u, "create_bridge_token", {"_account": acc["id"]})   # rotate
    assert r.status_code == 200
    assert db_exec("select count(*) from bridge_tokens where broker_account_id=%s and revoked_at is null", acc["id"])[0][0] == 1


def test_cannot_create_token_for_another_users_account(client, users):
    a, acc, _ = setup_bridge(client, users)
    b = users()
    r = rpc(b, "create_bridge_token", {"_account": acc["id"]})
    assert r.status_code == 403
    assert rpc(b, "revoke_bridge_token", {"_account": acc["id"]}).status_code == 403


def test_suspended_cannot_create_token(client, users):
    u = users(); acc = new_account(client, u)
    db_exec("update profiles set account_status='SUSPENDED' where id=%s", u["id"])
    assert rpc(u, "create_bridge_token", {"_account": acc["id"]}).status_code == 403


def test_simulator_heartbeat_accepted_and_visible_to_owner_only(client, users):
    u, acc, tok = setup_bridge(client, users)
    st = SimState(LOGIN, SERVER, ea_state="RUNNING")
    r = send(client, tok, build_payload(st))
    assert r.status_code == 200, r.text
    s = client.get(f"/api/v1/broker-accounts/{acc['id']}/state", headers=u["h"]).json()["data"]
    assert s["snapshot"]["source"] == "simulator" and s["freshness"] == "fresh" and s["display_state"] == "RUNNING"
    assert len(s["snapshot"]["positions"]) == 2
    assert db_exec("select connection_status::text from broker_accounts where id=%s", acc["id"])[0][0] == "CONNECTED"
    other = users()
    assert client.get(f"/api/v1/broker-accounts/{acc['id']}/state", headers=other["h"]).status_code == 404


def test_missing_invalid_revoked_token_rejected(client, users):
    u, acc, tok = setup_bridge(client, users)
    p = build_payload(SimState(LOGIN, SERVER))
    assert client.post("/v1/agent/heartbeat", json=p).status_code == 401
    assert hb(client, "apxb_" + "0" * 64, p).status_code == 401
    assert hb(client, "Bearer x", p).status_code == 401
    rpc(u, "revoke_bridge_token", {"_account": acc["id"]})
    assert hb(client, tok, p).status_code == 401
    assert db_exec("select count(*) from bridge_errors where code='invalid_token' and token_prefix=%s", tok[:12])[0][0] >= 1


def test_token_bound_to_login_and_server(client, users):
    _, _, tok = setup_bridge(client, users)
    assert hb(client, tok, build_payload(SimState("99999999", SERVER))).status_code == 403
    assert hb(client, tok, build_payload(SimState(LOGIN, "Other-Server"))).status_code == 403


def test_replay_and_sequence(client, users):
    _, _, tok = setup_bridge(client, users)
    st = SimState(LOGIN, SERVER)
    p1 = build_payload(st)
    assert hb(client, tok, p1).status_code == 200
    r = hb(client, tok, p1)            # exact replay
    assert r.status_code == 409 and r.json()["error"]["code"] == "stale_sequence"
    st.seq = 0                         # restart without persisted seq
    assert hb(client, tok, build_payload(st)).status_code == 409
    st.seq = 10
    assert hb(client, tok, build_payload(st)).status_code == 200


def test_clock_skew_rejected(client, users):
    _, _, tok = setup_bridge(client, users)
    old = datetime.now(timezone.utc) - timedelta(minutes=10)
    r = hb(client, tok, build_payload(SimState(LOGIN, SERVER), now=old))
    assert r.status_code == 422 and r.json()["error"]["code"] == "clock_skew"


def test_payload_validation(client, users):
    _, _, tok = setup_bridge(client, users)
    base = build_payload(SimState(LOGIN, SERVER))
    bad = [
        {**base, "schema_version": 2},
        {**base, "source": "mt5-live"},
        {**base, "account": {**base["account"], "equity": float("nan")}},
        {**base, "account": {**base["account"], "margin": -1}},
        {**base, "account": {**base["account"], "currency": "usd"}},
        {**base, "positions": [{**base["positions"][0], "volume": -0.1}]},
        {**base, "positions": [base["positions"][0]] * 501},
        {**base, "command": "CLOSE_ALL"},
        {**base, "sent_at": "2026-12-02T10:00:00"},
    ]
    for p in bad:
        import json
        r = client.post("/v1/agent/heartbeat", content=json.dumps(p, allow_nan=True), headers={"Authorization": f"Agent {tok}", "Content-Type": "application/json"})
        assert r.status_code == 422, (r.status_code, list(p.keys()))


def test_stale_and_disconnected_derivation(client, users):
    u, acc, tok = setup_bridge(client, users)
    st = SimState(LOGIN, SERVER, ea_state="RUNNING")
    assert send(client, tok, build_payload(st)).status_code == 200
    url = f"/api/v1/broker-accounts/{acc['id']}/state"
    db_exec("update account_state set received_at = now() - interval '30 seconds' where broker_account_id=%s", acc["id"])
    d = client.get(url, headers=u["h"]).json()["data"]
    assert d["display_state"] == "UNKNOWN" and d["freshness"] == "stale"
    db_exec("update account_state set received_at = now() - interval '5 minutes' where broker_account_id=%s", acc["id"])
    d = client.get(url, headers=u["h"]).json()["data"]
    assert d["display_state"] == "DISCONNECTED" and d["freshness"] == "lost"
    st.broker_connected = False
    assert send(client, tok, build_payload(st)).status_code == 200
    d = client.get(url, headers=u["h"]).json()["data"]
    assert d["display_state"] == "DISCONNECTED"
    assert db_exec("select connection_status::text from broker_accounts where id=%s", acc["id"])[0][0] == "DISCONNECTED"


def test_no_ea_state_means_unknown(client, users):
    u, acc, tok = setup_bridge(client, users)
    send(client, tok, build_payload(SimState(LOGIN, SERVER, ea_state=None)))
    assert client.get(f"/api/v1/broker-accounts/{acc['id']}/state", headers=u["h"]).json()["data"]["display_state"] == "UNKNOWN"


def test_disabled_owner_heartbeats_rejected(client, users):
    u, acc, tok = setup_bridge(client, users)
    db_exec("update profiles set account_status='DISABLED' where id=%s", u["id"])
    assert hb(client, tok, build_payload(SimState(LOGIN, SERVER))).status_code == 403


def test_customer_cannot_write_state_or_call_ingest(client, users):
    u, acc, tok = setup_bridge(client, users)
    r = rpc(u, "bridge_ingest", {"_token_hash": "0" * 64, "_p": {}})
    assert r.status_code in (401, 403, 404)
    import httpx
    from .conftest import LOCAL, SUPABASE_URL
    r = httpx.post(f"{SUPABASE_URL}/rest/v1/account_state", json={"broker_account_id": acc["id"]},
                   headers={"apikey": LOCAL["ANON_KEY"], "Authorization": f"Bearer {u['token']}"})
    assert r.status_code in (401, 403)


def test_rate_limit(client, users, monkeypatch):
    from app.routers import agent
    from app.ratelimit import MinInterval
    monkeypatch.setattr(agent, "_limiter", MinInterval(60_000))
    _, _, tok = setup_bridge(client, users)
    st = SimState(LOGIN, SERVER)
    assert hb(client, tok, build_payload(st)).status_code == 200
    assert hb(client, tok, build_payload(st)).status_code == 429
