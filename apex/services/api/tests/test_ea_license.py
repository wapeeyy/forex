"""EA entitlement stub (migration 20261202000013): flag OFF → every EA allowed; flag ON → server-side licence decision
tied to the bridge token's account (a copied .ex5 on another account gets nothing)."""
import pytest

from .conftest import db_exec, integration
from .helpers import bridge_token, new_account

pytestmark = integration


@pytest.fixture()
def licensing_on():
    db_exec("update platform_flags set enabled = true where key = 'ea_licensing'")
    try:
        yield
    finally:
        db_exec("update platform_flags set enabled = false where key = 'ea_licensing'")


def lic(client, tok, ea="PAATIK_APEX_SCALP_16", fmt="json"):
    return client.get("/v1/agent/license", params={"ea": ea, "format": fmt}, headers={"Authorization": f"Agent {tok}"})


def setup(client, users):
    u = users()
    acc = new_account(client, u)
    return u, acc, bridge_token(u, acc["id"])


def test_flag_off_by_default_everything_allowed(client, users):
    assert db_exec("select enabled from platform_flags where key='ea_licensing'")[0][0] is False
    _, _, tok = setup(client, users)
    d = lic(client, tok).json()["data"]
    assert d["allowed"] is True and d["enforced"] is False
    assert lic(client, tok, fmt="lines").text.startswith("LIC|PAATIK_APEX_SCALP_16|1|0|")


def test_invalid_token_refused(client):
    assert lic(client, "apxb_" + "x" * 64).status_code == 401
    assert client.get("/v1/agent/license", params={"ea": "PAATIK_APEX_SCALP_16"}).status_code == 401


def test_bad_ea_id_rejected(client, users):
    _, _, tok = setup(client, users)
    assert lic(client, tok, ea="bad id;drop").status_code == 422


def test_enforced_needs_subscription_and_slot(client, users, licensing_on):
    u, acc, tok = setup(client, users)
    d = lic(client, tok).json()["data"]
    assert d == {**d, "allowed": False, "enforced": True, "reason": "no_active_subscription"}
    db_exec("insert into subscriptions (user_id, plan_name, status, expires_at) values (%s,'standard','ACTIVE', now() + interval '10 days')", u["id"])
    assert lic(client, tok).json()["data"]["reason"] == "no_base_slot"
    db_exec("insert into account_ea_slots (broker_account_id, ea_id) values (%s, 'PAATIK_APEX_SCALP_16')", acc["id"])
    d = lic(client, tok).json()["data"]
    assert d["allowed"] is True and d["reason"] is None
    assert lic(client, tok, ea="NOT_IN_CATALOGUE").json()["data"]["reason"] == "unknown_ea"


def test_addon_needs_entitlement_and_copy_to_other_account_fails(client, users, licensing_on):
    db_exec("insert into ea_products (id, name, tier) values ('TEST_ADDON_EA', 'Test add-on', 'ADDON') on conflict do nothing")
    u, acc, tok = setup(client, users)
    other, oacc, otok = setup(client, users)
    for x in (u, other):
        db_exec("insert into subscriptions (user_id, plan_name, status, expires_at) values (%s,'standard','ACTIVE', now() + interval '10 days')", x["id"])
    assert lic(client, tok, ea="TEST_ADDON_EA").json()["data"]["reason"] == "not_entitled"
    db_exec("insert into ea_entitlements (user_id, ea_id, source) values (%s, 'TEST_ADDON_EA', 'GRANT')", u["id"])
    assert lic(client, tok, ea="TEST_ADDON_EA").json()["data"]["allowed"] is True
    assert lic(client, otok, ea="TEST_ADDON_EA").json()["data"]["allowed"] is False      # shared .ex5 = no licence
    db_exec("update subscriptions set status='CANCELED' where user_id=%s", u["id"])
    assert lic(client, tok, ea="TEST_ADDON_EA").json()["data"]["reason"] == "no_active_subscription"   # add-on needs a live sub


def test_customer_cannot_grant_self_entitlement(client, users):
    from .helpers import rpc
    import httpx
    from .conftest import LOCAL, SUPABASE_URL
    u = users()
    r = httpx.post(f"{SUPABASE_URL}/rest/v1/ea_entitlements", json={"user_id": u["id"], "ea_id": "PAATIK_APEX_SCALP_16", "source": "GRANT"},
                   headers={"apikey": LOCAL["ANON_KEY"], "Authorization": f"Bearer {u['token']}"})
    assert r.status_code in (401, 403)
    assert rpc(u, "bridge_ea_license", {"_token_hash": "x", "_ea_id": "PAATIK_APEX_SCALP_16"}).status_code in (401, 403, 404)
