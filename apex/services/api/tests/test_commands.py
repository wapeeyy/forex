"""Phase 6 — EA commands: idempotency, sequence, expiry, authorization, acks, disconnect/retry safety."""
import time
import uuid

from apex_agent.bridge_sim import SimState, build_payload, process_commands, send

from .conftest import db_exec, integration
from .helpers import bridge_token, new_account, rpc

pytestmark = integration
LOGIN, SERVER = "12345678", "VantageInternational-Demo"


def setup(client, users, **acc):
    u = users(); a = new_account(client, u, **acc); return u, a, bridge_token(u, a["id"])


def req(client, u, acc_id, typ, key=None, **body):
    return client.post(f"/api/v1/broker-accounts/{acc_id}/commands", json={"type": typ, **body},
                       headers={**u["h"], "Idempotency-Key": key or f"k-{uuid.uuid4().hex}"})


def status_of(cid):
    return db_exec("select status::text from ea_commands where id=%s", cid)[0][0]


def test_request_is_pending_not_confirmed(client, users):
    u, a, _ = setup(client, users)
    r = req(client, u, a["id"], "PAUSE")
    assert r.status_code == 202 and r.json()["data"]["status"] == "PENDING" and r.json()["data"]["confirmed_state"] is None


def test_idempotency_key_required_and_duplicates_collapse(client, users):
    u, a, _ = setup(client, users)
    r = client.post(f"/api/v1/broker-accounts/{a['id']}/commands", json={"type": "PAUSE"}, headers=u["h"])
    assert r.status_code == 422
    r1 = req(client, u, a["id"], "PAUSE", key="dup-key-0001")
    r2 = req(client, u, a["id"], "PAUSE", key="dup-key-0001")
    assert r1.json()["data"]["id"] == r2.json()["data"]["id"]
    assert db_exec("select count(*) from ea_commands where broker_account_id=%s", a["id"])[0][0] == 1
    assert req(client, u, a["id"], "RESUME", key="dup-key-0001").status_code == 409


def test_sequence_monotonic_per_account(client, users):
    u, a, _ = setup(client, users)
    seqs = [req(client, u, a["id"], t).json()["data"]["seq"] for t in ("PAUSE", "RESUME", "SAFE_STOP")]
    assert seqs == [1, 2, 3]
    b = new_account(client, u, account_number_reference="22223333")
    assert req(client, u, b["id"], "PAUSE").json()["data"]["seq"] == 1


def test_authorization(client, users):
    u, a, tok = setup(client, users)
    other = users()
    assert req(client, other, a["id"], "PAUSE").status_code == 403
    db_exec("update profiles set account_status='SUSPENDED' where id=%s", u["id"])
    assert req(client, u, a["id"], "PAUSE").status_code == 403
    db_exec("update profiles set account_status='ACTIVE' where id=%s", u["id"])
    cid = req(client, u, a["id"], "PAUSE").json()["data"]["id"]
    # another account's bridge token cannot see or ack this command
    _, _, tok2 = setup(client, users, account_number_reference="44445555")
    assert client.post(f"/v1/agent/commands/{cid}/ack", json={"status": "ACKNOWLEDGED"}, headers={"Authorization": f"Agent {tok2}"}).status_code == 404
    assert client.get("/v1/agent/commands", headers={"Authorization": f"Agent {tok2}"}).json()["data"] == []
    assert client.get("/v1/agent/commands").status_code == 401
    assert client.get(f"/api/v1/broker-accounts/{a['id']}/commands", headers=other["h"]).status_code == 404


def test_full_lifecycle_confirmed_by_terminal(client, users):
    u, a, tok = setup(client, users)
    st = SimState(LOGIN, SERVER, ea_state="RUNNING", hook_active=True, entries_allowed=True)
    cid = req(client, u, a["id"], "PAUSE").json()["data"]["id"]
    out = process_commands(client, tok, st)
    assert out == [(cid, "confirmed")]
    row = db_exec("select status::text, confirmed_state, acknowledged_at is not null, completed_at is not null from ea_commands where id=%s", cid)[0]
    assert row[0] == "CONFIRMED" and "entries=off" in row[1] and "ea_ack=" in row[1] and row[2] and row[3]
    send(client, tok, build_payload(st))
    s = client.get(f"/api/v1/broker-accounts/{a['id']}/state", headers=u["h"]).json()["data"]
    assert s["snapshot"]["entries_allowed"] is False and s["display_state"] == "PAUSED"
    actions = {r[0] for r in db_exec("select action from audit_logs where resource_id=%s", cid)}
    assert {"ea_command.requested", "ea_command.acknowledged", "ea_command.confirmed"} <= actions


def test_safe_stop_blocks_entries_only(client, users):
    u, a, tok = setup(client, users)
    st = SimState(LOGIN, SERVER, ea_state="RUNNING", hook_active=True, entries_allowed=True)
    send(client, tok, build_payload(st))
    req(client, u, a["id"], "SAFE_STOP"); process_commands(client, tok, st)
    assert st.entries_allowed is False and st.ea_state == "STOPPED"
    assert len(st.positions) == 2   # positions untouched: SL/TP and protective management stay with the EA


def test_expiry_not_delivered_and_ack_rejected(client, users):
    u, a, tok = setup(client, users)
    cid = req(client, u, a["id"], "PAUSE", ttl_sec=15).json()["data"]["id"]
    db_exec("update ea_commands set requested_at = now() - interval '2 minutes', expires_at = now() - interval '1 second' where id=%s", cid)
    assert client.get("/v1/agent/commands", headers={"Authorization": f"Agent {tok}"}).json()["data"] == []
    assert status_of(cid) == "EXPIRED"
    r = client.post(f"/v1/agent/commands/{cid}/ack", json={"status": "ACKNOWLEDGED"}, headers={"Authorization": f"Agent {tok}"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "already_final"


def test_bridge_skips_command_expired_on_its_clock(client, users):
    u, a, tok = setup(client, users)
    st = SimState(LOGIN, SERVER, hook_active=True, entries_allowed=True)
    cid = req(client, u, a["id"], "PAUSE", ttl_sec=15).json()["data"]["id"]
    out = process_commands(client, tok, st, now_epoch=time.time() + 600)
    assert out == [(cid, "skipped_expired")] and st.entries_allowed is True


def test_disconnected_bridge_commands_expire(client, users):
    u, a, _ = setup(client, users)
    cid = req(client, u, a["id"], "PAUSE", ttl_sec=15).json()["data"]["id"]
    db_exec("update ea_commands set requested_at = now() - interval '1 minute', expires_at = now() - interval '1 second' where id=%s", cid)
    db_exec("select _expire_due(%s)", a["id"])
    assert status_of(cid) == "EXPIRED"


def test_crash_after_ack_never_executes_twice(client, users):
    u, a, tok = setup(client, users)
    st = SimState(LOGIN, SERVER, hook_active=True, entries_allowed=True)
    cid = req(client, u, a["id"], "PAUSE").json()["data"]["id"]
    assert process_commands(client, tok, st, crash_after_ack=True) == [(cid, "crashed")]
    assert status_of(cid) == "ACKNOWLEDGED" and st.entries_allowed is True
    # restart with persisted last seq → not redelivered
    assert process_commands(client, tok, st) == []
    # restart WITHOUT persisted seq → still not redelivered (only PENDING is ever delivered)
    st.last_cmd_seq = 0
    assert process_commands(client, tok, st) == []
    assert st.entries_allowed is True


def test_redelivery_of_pending_is_idempotent(client, users):
    u, a, tok = setup(client, users)
    cid = req(client, u, a["id"], "PAUSE").json()["data"]["id"]
    h = {"Authorization": f"Agent {tok}"}
    c1 = client.get("/v1/agent/commands", headers=h).json()["data"]
    c2 = client.get("/v1/agent/commands", headers=h).json()["data"]   # network retry
    assert [c["id"] for c in c1] == [c["id"] for c in c2] == [cid]
    assert client.post(f"/v1/agent/commands/{cid}/ack", json={"status": "ACKNOWLEDGED"}, headers=h).status_code == 200
    r = client.post(f"/v1/agent/commands/{cid}/ack", json={"status": "ACKNOWLEDGED"}, headers=h)
    assert r.status_code == 200 and r.json()["data"]["idempotent"] is True
    assert client.get("/v1/agent/commands", headers=h).json()["data"] == []
    assert db_exec("select delivered_count from ea_commands where id=%s", cid)[0][0] == 2


def test_invalid_transitions_and_confirmation_needs_state(client, users):
    u, a, tok = setup(client, users)
    h = {"Authorization": f"Agent {tok}"}
    cid = req(client, u, a["id"], "PAUSE").json()["data"]["id"]
    assert client.post(f"/v1/agent/commands/{cid}/ack", json={"status": "CONFIRMED", "confirmed_state": "x"}, headers=h).status_code == 409
    client.post(f"/v1/agent/commands/{cid}/ack", json={"status": "ACKNOWLEDGED"}, headers=h)
    assert client.post(f"/v1/agent/commands/{cid}/ack", json={"status": "CONFIRMED"}, headers=h).status_code == 422
    # a terminal flag read-back alone is NOT an EA acknowledgement
    r = client.post(f"/v1/agent/commands/{cid}/ack", json={"status": "CONFIRMED", "confirmed_state": "entries=off"}, headers=h)
    assert r.status_code == 409 and r.json()["error"]["code"] == "ea_ack_required"
    seq = db_exec("select seq from ea_commands where id=%s", cid)[0][0]
    r = client.post(f"/v1/agent/commands/{cid}/ack", json={"status": "CONFIRMED", "confirmed_state": f"ea_ack={seq + 1};mode=2"}, headers=h)
    assert r.status_code == 409 and r.json()["error"]["code"] == "ea_ack_required"     # ack for another command
    assert status_of(cid) == "ACKNOWLEDGED"
    assert client.post(f"/v1/agent/commands/{cid}/ack", json={"status": "CONFIRMED", "confirmed_state": f"ea_ack={seq};mode=2;entries=off"}, headers=h).status_code == 200
    assert client.post(f"/v1/agent/commands/{cid}/ack", json={"status": "FAILED"}, headers=h).status_code == 409


def test_close_all_gated_separate_and_refused_by_bridge(client, users):
    owner, cust = users("owner"), None
    u, a, tok = setup(client, users)
    assert req(client, u, a["id"], "CLOSE_ALL", confirm_text=f"CLOSE ALL {LOGIN}").status_code == 403   # flag off
    assert rpc(u, "owner_set_flag", {"_key": "position_commands", "_enabled": True}).status_code == 403
    adm = users("admin")
    assert rpc(adm, "owner_set_flag", {"_key": "position_commands", "_enabled": True}).status_code == 403
    assert rpc(owner, "owner_set_flag", {"_key": "position_commands", "_enabled": True}).status_code in (200, 204)
    try:
        assert req(client, u, a["id"], "CLOSE_ALL").status_code == 422
        assert req(client, u, a["id"], "CLOSE_ALL", confirm_text="CLOSE ALL 99999999").status_code == 422
        r = req(client, u, a["id"], "CLOSE_ALL", confirm_text=f"CLOSE ALL {LOGIN}")
        assert r.status_code == 202 and r.json()["data"]["params"] == {"scope": "account", "login": LOGIN, "magic": 888444}
        st = SimState(LOGIN, SERVER, hook_active=True, entries_allowed=True)
        assert process_commands(client, tok, st) == [(r.json()["data"]["id"], "failed_not_supported")]
        assert len(st.positions) == 2
        row = db_exec("select status::text, error_code from ea_commands where id=%s", r.json()["data"]["id"])[0]
        assert row == ("FAILED", "not_supported")
    finally:
        db_exec("update platform_flags set enabled=false where key='position_commands'")
        db_exec("delete from user_roles where role='owner'")


def test_too_many_open_commands(client, users):
    u, a, _ = setup(client, users)
    for _ in range(10):
        assert req(client, u, a["id"], "PAUSE").status_code == 202
    assert req(client, u, a["id"], "PAUSE").status_code == 429


def test_customer_cannot_write_commands_directly(client, users):
    import httpx
    from .conftest import LOCAL, SUPABASE_URL
    u, a, _ = setup(client, users)
    r = httpx.post(f"{SUPABASE_URL}/rest/v1/ea_commands", json={"broker_account_id": a["id"], "seq": 1, "idempotency_key": "abcdefgh1", "type": "START", "expires_at": "2099-01-01T00:00:00Z"},
                   headers={"apikey": LOCAL["ANON_KEY"], "Authorization": f"Bearer {u['token']}"})
    assert r.status_code in (401, 403)
    assert rpc(u, "bridge_ack_command", {"_token_hash": "x", "_id": str(uuid.uuid4()), "_status": "CONFIRMED"}).status_code in (401, 403, 404)


def test_no_ea_hook_never_confirmed(client, users):
    """Bridge without a strategy-EA hook: the command ends FAILED ea_no_ack, never CONFIRMED."""
    u, a, tok = setup(client, users)
    st = SimState(LOGIN, SERVER, ea_state=None, hook_active=None)
    cid = req(client, u, a["id"], "PAUSE").json()["data"]["id"]
    assert process_commands(client, tok, st) == [(cid, "failed_ea_no_ack")]
    row = db_exec("select status::text, error_code, confirmed_state from ea_commands where id=%s", cid)[0]
    assert row == ("FAILED", "ea_no_ack", None)
    hist = client.get(f"/api/v1/broker-accounts/{a['id']}/commands", headers=u["h"]).json()["data"]
    assert [c["status"] for c in hist] == ["FAILED"]
