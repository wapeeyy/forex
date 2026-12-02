"""Risk profiles + engine through the API and local Supabase."""
from apex_agent.bridge_sim import SimState, build_payload, send

from .conftest import db_exec, integration
from .helpers import bridge_token, new_account, rpc

pytestmark = integration
LOGIN, SERVER = "12345678", "VantageInternational-Demo"


def setup(client, users):
    u = users(); a = new_account(client, u); return u, a, bridge_token(u, a["id"])


def put_settings(client, u, acc, s):
    return client.put(f"/api/v1/broker-accounts/{acc}/risk", json={"settings": s}, headers=u["h"])


def test_customer_settings_validated(client, users):
    u, a, _ = setup(client, users)
    assert put_settings(client, u, a["id"], {"max_lot": 0.5, "max_positions": 6}).status_code == 200
    for bad in ({"max_lot": -1}, {"max_lot": 0}, {"max_positions": 2.5}, {"max_lot": 1e300}, {"unknown_key": 1}, {"max_lot": True}):
        assert put_settings(client, u, a["id"], bad).status_code == 422, bad
    r = client.put(f"/api/v1/broker-accounts/{a['id']}/risk", content='{"settings":{"max_lot":NaN}}', headers={**u["h"], "Content-Type": "application/json"})
    assert r.status_code == 422


def test_customer_cannot_exceed_or_change_admin_ceiling(client, users):
    u, a, _ = setup(client, users)
    adm = users("admin")
    assert client.put(f"/api/v1/admin/broker-accounts/{a['id']}/risk-limits", json={"limits": {"max_lot": 1}}, headers=adm["h"]).status_code == 200
    assert put_settings(client, u, a["id"], {"max_lot": 2}).status_code == 422
    assert put_settings(client, u, a["id"], {"max_lot": 0.8}).status_code == 200
    assert client.put(f"/api/v1/admin/broker-accounts/{a['id']}/risk-limits", json={"limits": {"max_lot": 100}}, headers=u["h"]).status_code == 403
    import httpx
    from .conftest import LOCAL, SUPABASE_URL
    r = httpx.patch(f"{SUPABASE_URL}/rest/v1/risk_profiles?broker_account_id=eq.{a['id']}", json={"admin_limits": {"max_lot": 100}},
                    headers={"apikey": LOCAL["ANON_KEY"], "Authorization": f"Bearer {u['token']}"})
    assert r.status_code in (401, 403)
    assert db_exec("select admin_limits->>'max_lot' from risk_profiles where broker_account_id=%s", a["id"])[0][0] == "1"
    actions = [r[0] for r in db_exec("select action from audit_logs a join risk_profiles p on p.id::text=a.resource_id where p.broker_account_id=%s", a["id"])]
    assert "risk_profile.insert" in actions and "risk_profile.update" in actions


def test_other_user_and_suspended_cannot_set(client, users):
    u, a, _ = setup(client, users)
    other = users()
    assert put_settings(client, other, a["id"], {"max_lot": 0.5}).status_code == 403
    db_exec("update profiles set account_status='SUSPENDED' where id=%s", u["id"])
    assert put_settings(client, u, a["id"], {"max_lot": 0.5}).status_code == 403


def test_breach_issues_one_safe_stop_and_is_audited(client, users):
    u, a, tok = setup(client, users)
    put_settings(client, u, a["id"], {"max_positions": 2})      # simulator opens 2 positions → at limit
    st = SimState(LOGIN, SERVER)
    r1 = send(client, tok, build_payload(st)); r2 = send(client, tok, build_payload(st))
    assert r1.json()["data"]["risk_decision"] == "BLOCK_NEW_ENTRIES" == r2.json()["data"]["risk_decision"]
    cmds = db_exec("select type::text, requested_by from ea_commands where broker_account_id=%s", a["id"])
    assert cmds == [("SAFE_STOP", "risk_engine")]              # once, idempotent
    assert db_exec("select count(*) from ea_commands where broker_account_id=%s and type='CLOSE_ALL'", a["id"])[0][0] == 0
    assert db_exec("select count(*) from audit_logs where action='risk_engine.decision' and resource_id=%s", a["id"])[0][0] == 1
    g = client.get(f"/api/v1/broker-accounts/{a['id']}/risk", headers=u["h"]).json()["data"]
    assert g["evaluation"]["decision"] == "BLOCK_NEW_ENTRIES" and g["last_recorded"]["safe_stop_command"]
    assert len(st.positions) == 2   # positions never touched


def test_auto_safe_stop_flag_off_records_only(client, users):
    u, a, tok = setup(client, users)
    put_settings(client, u, a["id"], {"max_positions": 1})
    db_exec("update platform_flags set enabled=false where key='risk_auto_safe_stop'")
    try:
        assert send(client, tok, build_payload(SimState(LOGIN, SERVER))).json()["data"]["risk_decision"] == "BLOCK_NEW_ENTRIES"
        assert db_exec("select count(*) from ea_commands where broker_account_id=%s", a["id"])[0][0] == 0
    finally:
        db_exec("update platform_flags set enabled=true where key='risk_auto_safe_stop'")


def test_stale_data_reported_unknown_not_zero(client, users):
    u, a, tok = setup(client, users)
    put_settings(client, u, a["id"], {"max_positions": 10, "max_drawdown_pct": 20})
    send(client, tok, build_payload(SimState(LOGIN, SERVER)))
    db_exec("update account_state set received_at = now() - interval '10 minutes' where broker_account_id=%s", a["id"])
    ev = client.get(f"/api/v1/broker-accounts/{a['id']}/risk", headers=u["h"]).json()["data"]["evaluation"]
    assert ev["decision"] == "UNKNOWN" and ev["reasons"] == ["stale_data"] and all(c["value"] is None for c in ev["checks"])


def test_bridge_gets_effective_local_limits(client, users):
    u, a, tok = setup(client, users)
    adm = users("admin")
    client.put(f"/api/v1/admin/broker-accounts/{a['id']}/risk-limits", json={"limits": {"max_lot": 1, "max_drawdown_pct": 30}}, headers=adm["h"])
    put_settings(client, u, a["id"], {"max_lot": 0.5, "max_positions": 4})
    r = client.get("/v1/agent/risk-limits", headers={"Authorization": f"Agent {tok}"})
    assert r.json()["data"] == {"max_lot": 0.5, "max_positions": 4, "max_drawdown_pct": 30}
    lines = client.get("/v1/agent/risk-limits?format=lines", headers={"Authorization": f"Agent {tok}"}).text
    assert "RISK|max_lot|0.5" in lines
    assert client.get("/v1/agent/risk-limits").status_code == 401


def test_duplicate_commands_unaffected_by_risk_engine(client, users):
    """User's own SAFE_STOP and the engine's are separate commands with distinct idempotency keys; retries never duplicate."""
    u, a, tok = setup(client, users)
    put_settings(client, u, a["id"], {"max_positions": 1})
    st = SimState(LOGIN, SERVER)
    for _ in range(3):
        send(client, tok, build_payload(st))
    assert db_exec("select count(*) from ea_commands where broker_account_id=%s and requested_by='risk_engine'", a["id"])[0][0] == 1
