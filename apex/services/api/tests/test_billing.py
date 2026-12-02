"""Phase 9 — plans, mock webhooks (signature, idempotency, failures), IB eligibility, entitlements, isolation."""
import json
import time
import uuid

import pytest

from app.config import get_settings
from app.payments_mock import sign

from .conftest import db_exec, integration
from .helpers import new_account, rpc

pytestmark = integration
SECRET = "test-webhook-secret-123456"


@pytest.fixture(autouse=True)
def mock_payments(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "payments_mode", "mock")
    monkeypatch.setattr(s, "mock_payment_webhook_secret", SECRET)
    yield
    db_exec("update subscription_plans set price_minor=null, currency=null, is_available=false")
    db_exec("update platform_flags set enabled=false where key='enforce_subscriptions'")
    db_exec("delete from user_roles where role='owner'")


def owner_prices(users, price=9900, cur="MYR"):
    owner = users("owner")
    for code in ("standard", "ib_partner"):
        r = rpc(owner, "owner_set_plan", {"_code": code, "_price_minor": price if code == "standard" else price // 2, "_currency": cur, "_available": True})
        assert r.status_code in (200, 204), r.text
    return owner


def post_event(client, ev, secret=SECRET, ts=None, body=None):
    raw = body if body is not None else json.dumps(ev).encode()
    return client.post("/v1/webhooks/mock", content=raw, headers={"Content-Type": "application/json", "X-Apex-Signature": sign(secret, json.dumps(ev).encode() if body is not None else raw, ts)})


def ev(user_id, typ="payment.succeeded", plan="standard", amount=9900, cur="MYR", eid=None):
    return {"id": eid or f"evt_{uuid.uuid4().hex[:16]}", "type": typ,
            "data": {"user_id": user_id, "plan_code": plan, "amount_minor": amount, "currency": cur, "provider_ref": f"ref_{uuid.uuid4().hex[:10]}"}}


def sub(uid):
    r = db_exec("select status, expires_at from subscriptions where user_id=%s order by created_at desc", uid)
    return r[0] if r else None


def test_plans_have_no_invented_prices(client, users):
    u = users()
    plans = client.get("/api/v1/billing/plans", headers=u["h"]).json()["data"]
    assert {p["code"] for p in plans} == {"standard", "ib_partner"}
    assert all(p["price_minor"] is None and not p["is_available"] and p["price_status"] == "owner_decision_pending" for p in plans)


def test_only_owner_sets_plans_and_needs_price(client, users):
    u, adm, owner = users(), users("admin"), users("owner")
    assert rpc(u, "owner_set_plan", {"_code": "standard", "_price_minor": 1, "_currency": "MYR", "_available": True}).status_code == 403
    assert rpc(adm, "owner_set_plan", {"_code": "standard", "_price_minor": 1, "_currency": "MYR", "_available": True}).status_code == 403
    assert rpc(owner, "owner_set_plan", {"_code": "standard", "_price_minor": None, "_currency": None, "_available": True}).status_code == 400


def test_webhook_disabled_by_default(client, users, monkeypatch):
    monkeypatch.setattr(get_settings(), "payments_mode", "disabled")
    assert post_event(client, ev(str(uuid.uuid4()))).status_code == 404
    assert client.post("/v1/webhooks/stripe", json={}).status_code == 404


def test_signature_required_fresh_and_untampered(client, users):
    u = users(); owner_prices(users)
    e = ev(u["id"])
    assert client.post("/v1/webhooks/mock", json=e).status_code == 401
    assert post_event(client, e, secret="wrong-secret").status_code == 401
    assert post_event(client, e, ts=int(time.time()) - 3600).status_code == 401
    tampered = json.dumps({**e, "data": {**e["data"], "amount_minor": 1}}).encode()
    assert post_event(client, e, body=tampered).status_code == 401
    assert sub(u["id"]) is None


def test_success_idempotent_and_audited(client, users):
    u = users(); owner_prices(users)
    e = ev(u["id"])
    r1, r2 = post_event(client, e), post_event(client, e)
    assert r1.json()["data"]["result"] == "PROCESSED" and r2.json()["data"]["duplicate"] is True
    assert sub(u["id"])[0] == "ACTIVE"
    assert db_exec("select count(*) from subscriptions where user_id=%s", u["id"])[0][0] == 1
    assert db_exec("select count(*) from billing_transactions where user_id=%s", u["id"])[0][0] == 1
    assert db_exec("select count(*) from audit_logs where action='subscription.insert' and metadata->>'user'=%s", u["id"])[0][0] == 1
    me = client.get("/api/v1/billing/me", headers=u["h"]).json()["data"]
    assert me["entitlements"] == {"bridge": True, "ea_commands": True}


def test_rejections_amount_unavailable_unknown(client, users):
    u = users()
    assert post_event(client, ev(u["id"])).json()["data"]["detail"].startswith("plan not available")
    owner_prices(users)
    r = post_event(client, ev(u["id"], amount=1)).json()["data"]
    assert r["result"] == "REJECTED" and "amount" in r["detail"]
    assert post_event(client, ev(u["id"], cur="USD")).json()["data"]["result"] == "REJECTED"
    assert post_event(client, ev(str(uuid.uuid4()))).json()["data"]["result"] == "REJECTED"
    assert post_event(client, ev(u["id"], typ="invoice.weird")).json()["data"]["result"] == "IGNORED"
    assert sub(u["id"]) is None


def test_failed_renewal_and_cancel(client, users):
    u = users(); owner_prices(users)
    post_event(client, ev(u["id"]))
    exp1 = sub(u["id"])[1]
    post_event(client, ev(u["id"], typ="payment.failed"))
    assert sub(u["id"])[0] == "PAST_DUE"
    post_event(client, ev(u["id"]))                       # recovery payment extends from current expiry
    s2 = sub(u["id"]); assert s2[0] == "ACTIVE" and (s2[1] - exp1).days == 30
    assert db_exec("select count(*) from billing_transactions where user_id=%s and status='FAILED'", u["id"])[0][0] == 1
    post_event(client, ev(u["id"], typ="subscription.canceled"))
    assert sub(u["id"])[0] == "CANCELED"


def test_ib_plan_requires_admin_verified_ib(client, users):
    u = users(); owner = owner_prices(users)
    adm = users("admin")
    assert post_event(client, ev(u["id"], plan="ib_partner", amount=4950)).json()["data"]["detail"] == "IB status not verified"
    r = client.post("/api/v1/billing/ib-verification", json={"broker_name": "XM", "account_number_reference": "55667788"}, headers=u["h"])
    assert r.status_code == 201
    assert client.post("/api/v1/billing/ib-verification", json={"broker_name": "XM", "account_number_reference": "55667788"}, headers=u["h"]).status_code == 409
    ib_id = r.json()["data"]["id"]
    assert client.post(f"/api/v1/admin/ib-verifications/{ib_id}/review", json={"approve": True}, headers=u["h"]).status_code == 403
    assert client.post(f"/api/v1/admin/ib-verifications/{ib_id}/review", json={"approve": True, "note": "checked partner portal"}, headers=adm["h"]).status_code == 200
    assert post_event(client, ev(u["id"], plan="ib_partner", amount=4950)).json()["data"]["result"] == "PROCESSED"
    assert db_exec("select plan_name from subscriptions where user_id=%s", u["id"])[0][0] == "ib_partner"


def test_admin_cannot_verify_own_ib(client, users):
    adm = users("admin")
    ib = client.post("/api/v1/billing/ib-verification", json={"broker_name": "XM", "account_number_reference": "11223344"}, headers=adm["h"]).json()["data"]["id"]
    assert client.post(f"/api/v1/admin/ib-verifications/{ib}/review", json={"approve": True}, headers=adm["h"]).status_code == 403


def test_customers_cannot_write_billing_or_see_others(client, users):
    import httpx
    from .conftest import LOCAL, SUPABASE_URL
    a, b = users(), users(); owner_prices(users)
    post_event(client, ev(a["id"]))
    h = {"apikey": LOCAL["ANON_KEY"], "Authorization": f"Bearer {b['token']}"}
    for table, row in [("subscriptions", {"user_id": b["id"], "plan_name": "standard", "status": "ACTIVE"}),
                       ("billing_transactions", {"user_id": b["id"], "provider": "mock", "provider_ref": "x", "plan_code": "standard", "amount_minor": 0, "currency": "MYR", "status": "SUCCEEDED"}),
                       ("ib_verifications", {"user_id": b["id"], "broker_name": "XM", "account_number_reference": "12345678", "status": "VERIFIED"})]:
        assert httpx.post(f"{SUPABASE_URL}/rest/v1/{table}", json=row, headers=h).status_code in (401, 403), table
    ha = {"apikey": LOCAL["ANON_KEY"], "Authorization": f"Bearer {a['token']}"}   # even the subscriber cannot edit their own row
    assert httpx.patch(f"{SUPABASE_URL}/rest/v1/subscriptions?user_id=eq.{a['id']}", json={"expires_at": "2099-01-01T00:00:00Z"}, headers=ha).status_code in (401, 403)
    assert rpc(b, "apply_payment_event", {"_provider": "mock", "_event_id": "evt_xxxxxx", "_type": "payment.succeeded", "_data": {}, "_sha": "0" * 64}).status_code in (401, 403, 404)
    me_b = client.get("/api/v1/billing/me", headers=b["h"]).json()["data"]
    assert me_b["subscriptions"] == [] and me_b["transactions"] == []
    assert httpx.get(f"{SUPABASE_URL}/rest/v1/payment_events", headers=h).json() == []


def test_entitlement_enforcement_flag(client, users):
    u = users(); a = new_account(client, u)
    db_exec("update platform_flags set enabled=true where key='enforce_subscriptions'")
    key = lambda: {**u["h"], "Idempotency-Key": f"k-{uuid.uuid4().hex}"}
    assert client.post(f"/api/v1/broker-accounts/{a['id']}/commands", json={"type": "PAUSE"}, headers=key()).status_code == 403
    assert rpc(u, "create_bridge_token", {"_account": a["id"]}).status_code == 403
    owner_prices(users); post_event(client, ev(u["id"]))
    assert client.post(f"/api/v1/broker-accounts/{a['id']}/commands", json={"type": "PAUSE"}, headers=key()).status_code == 202
    db_exec("update subscriptions set starts_at = now() - interval '40 days', expires_at = now() - interval '1 minute' where user_id=%s", u["id"])
    assert client.post(f"/api/v1/broker-accounts/{a['id']}/commands", json={"type": "PAUSE"}, headers=key()).status_code == 403
    assert db_exec("select expire_subscriptions()")[0][0] >= 1 and sub(u["id"])[0] == "EXPIRED"
