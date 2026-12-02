"""End-to-end API authorization against the local Supabase stack with real user tokens."""
from .conftest import db_exec, integration

pytestmark = integration

ACC = {"broker_name": "Vantage", "account_label": "Main", "account_number_reference": "12345678",
       "account_type": "DEMO", "server_name": "VantageInternational-Demo"}


def test_me_reports_db_roles_not_token_claims(client, users):
    u = users()
    r = client.get("/api/v1/users/me", headers=u["h"])
    assert r.status_code == 200
    assert r.json()["data"]["roles"] == ["customer"]
    assert r.json()["data"]["account_status"] == "ACTIVE"


def test_profile_read_and_update_permitted_fields(client, users):
    u = users()
    r = client.patch("/api/v1/profile", headers=u["h"], json={"full_name": "Wafi", "timezone": "Asia/Kuala_Lumpur", "country": "MY"})
    assert r.status_code == 200 and r.json()["data"]["full_name"] == "Wafi"


def test_profile_rejects_privileged_fields(client, users):
    u = users()
    for body in ({"account_status": "ACTIVE"}, {"role": "owner"}, {"roles": ["admin"]}):
        r = client.patch("/api/v1/profile", headers=u["h"], json=body)
        assert r.status_code == 422
    assert client.get("/api/v1/users/me", headers=u["h"]).json()["data"]["roles"] == ["customer"]


def test_profile_invalid_values_rejected(client, users):
    u = users()
    for body in ({"timezone": "Mars/Olympus"}, {"avatar_url": "http://insecure"}, {"phone_number": "0123"}, {"country": "malaysia"}):
        assert client.patch("/api/v1/profile", headers=u["h"], json=body).status_code == 422


def test_broker_account_crud_and_isolation(client, users):
    a, b = users(), users()
    r = client.post("/api/v1/broker-accounts", headers=a["h"], json=ACC)
    assert r.status_code == 201, r.text
    acc = r.json()["data"]
    assert acc["connection_status"] == "NOT_CONNECTED"
    assert client.patch(f"/api/v1/broker-accounts/{acc['id']}", headers=a["h"], json={"account_label": "Scalper"}).json()["data"]["account_label"] == "Scalper"
    # B cannot see / change / delete A's account by guessing the id
    assert client.get(f"/api/v1/broker-accounts/{acc['id']}", headers=b["h"]).status_code == 404
    assert client.patch(f"/api/v1/broker-accounts/{acc['id']}", headers=b["h"], json={"account_label": "x"}).status_code == 404
    assert client.delete(f"/api/v1/broker-accounts/{acc['id']}", headers=b["h"]).status_code == 404
    assert client.get("/api/v1/broker-accounts", headers=b["h"]).json()["meta"]["total"] == 0
    # duplicate login → 409
    assert client.post("/api/v1/broker-accounts", headers=a["h"], json=ACC).status_code == 409
    assert client.delete(f"/api/v1/broker-accounts/{acc['id']}", headers=a["h"]).status_code == 204


def test_broker_account_rejects_credentials_and_ownership_fields(client, users):
    a, b = users(), users()
    for extra in ({"password": "hunter2"}, {"investor_password": "x"}, {"user_id": b["id"]}, {"connection_status": "CONNECTED"}):
        assert client.post("/api/v1/broker-accounts", headers=a["h"], json={**ACC, **extra}).status_code == 422
    rows = db_exec("select count(*) from broker_accounts where user_id=%s", b["id"])
    assert rows[0][0] == 0


def test_broker_account_validation(client, users):
    a = users()
    for bad in ({"account_number_reference": "abc"}, {"account_type": "REAL"}, {"server_name": "x;drop"}, {"platform": "MT4"}):
        assert client.post("/api/v1/broker-accounts", headers=a["h"], json={**ACC, **bad}).status_code == 422


def test_suspended_customer_cannot_add_accounts_but_can_read(client, users):
    a = users()
    db_exec("update profiles set account_status='SUSPENDED' where id=%s", a["id"])
    r = client.post("/api/v1/broker-accounts", headers=a["h"], json=ACC)
    assert r.status_code == 403 and r.json()["error"]["code"] == "account_restricted"
    assert client.get("/api/v1/broker-accounts", headers=a["h"]).status_code == 200


def test_disabled_account_blocked_everywhere(client, users):
    a = users()
    db_exec("update profiles set account_status='DISABLED' where id=%s", a["id"])
    r = client.get("/api/v1/profile", headers=a["h"])
    assert r.status_code == 403 and r.json()["error"]["code"] == "account_disabled"


def test_subscription_isolation(client, users):
    a, b = users(), users()
    db_exec("insert into subscriptions (user_id, plan_name, status) values (%s,'standard','ACTIVE')", b["id"])
    assert client.get("/api/v1/subscriptions/me", headers=a["h"]).json()["data"] == []
    assert len(client.get("/api/v1/subscriptions/me", headers=b["h"]).json()["data"]) == 1


def test_notifications_isolation_and_mark_read(client, users):
    a, b = users(), users()
    nid = db_exec("insert into notifications (user_id,title,message,notification_type) values (%s,'Welcome','Hi','SYSTEM') returning id::text", a["id"])[0][0]
    assert client.patch(f"/api/v1/notifications/{nid}/read", headers=b["h"]).status_code == 404
    r = client.patch(f"/api/v1/notifications/{nid}/read", headers=a["h"])
    assert r.status_code == 200 and r.json()["data"]["is_read"] is True
    assert client.get("/api/v1/notifications?unread_only=true", headers=a["h"]).json()["meta"]["total"] == 0


def test_customer_cannot_use_admin_endpoints(client, users):
    a, b = users(), users()
    assert client.get("/api/v1/admin/users", headers=a["h"]).status_code == 403
    assert client.get(f"/api/v1/admin/users/{b['id']}", headers=a["h"]).status_code == 403
    assert client.post(f"/api/v1/admin/users/{b['id']}/status", headers=a["h"], json={"status": "SUSPENDED"}).status_code == 403
    assert client.post(f"/api/v1/admin/users/{a['id']}/admin-role", headers=a["h"], json={"grant": True}).status_code == 403
    assert client.get("/api/v1/admin/audit-logs", headers=a["h"]).status_code == 403


def test_admin_manages_customers_but_not_roles_or_owner(client, users):
    owner, adm, c = users("owner"), users("admin"), users()
    r = client.get("/api/v1/admin/users", headers=adm["h"], params={"q": c["email"]})
    assert r.status_code == 200 and r.json()["data"][0]["email"] == c["email"]
    assert client.post(f"/api/v1/admin/users/{c['id']}/status", headers=adm["h"], json={"status": "SUSPENDED", "reason": "review"}).status_code == 200
    assert client.get(f"/api/v1/admin/users/{c['id']}", headers=adm["h"]).json()["data"]["account_status"] == "SUSPENDED"
    assert client.post(f"/api/v1/admin/users/{owner['id']}/status", headers=adm["h"], json={"status": "DISABLED"}).status_code == 403
    assert client.post(f"/api/v1/admin/users/{c['id']}/admin-role", headers=adm["h"], json={"grant": True}).status_code == 403
    assert client.post(f"/api/v1/admin/users/{adm['id']}/admin-role", headers=adm["h"], json={"grant": True}).status_code == 403
    assert client.get("/api/v1/admin/audit-logs", headers=adm["h"]).status_code == 200
    db_exec("delete from user_roles where role='owner'")


def test_owner_grants_admin(client, users):
    owner, c = users("owner"), users()
    assert client.post(f"/api/v1/admin/users/{c['id']}/admin-role", headers=owner["h"], json={"grant": True}).status_code == 200
    assert client.get("/api/v1/users/me/roles", headers=c["h"]).json()["data"] == ["admin", "customer"]
    # role read from DB, effective immediately — but admin access needs a two-factor session first
    r = client.get("/api/v1/admin/users", headers=c["h"])
    assert r.status_code == 403 and r.json()["error"]["code"] == "mfa_required"
    from mfa import upgrade_to_aal2
    from .conftest import LOCAL, SUPABASE_URL
    t2, _ = upgrade_to_aal2(SUPABASE_URL, LOCAL["ANON_KEY"], c["token"])
    assert client.get("/api/v1/admin/users", headers={"Authorization": f"Bearer {t2}"}).status_code == 200
    db_exec("delete from user_roles where role='owner'")


def test_admin_list_pagination(client, users):
    adm = users("admin")
    r = client.get("/api/v1/admin/users", headers=adm["h"], params={"limit": 1})
    assert r.status_code == 200 and len(r.json()["data"]) == 1 and r.json()["meta"]["total"] >= 1
    assert client.get("/api/v1/admin/users", headers=adm["h"], params={"limit": 1000}).status_code == 422


# ---------- SUSPENDED = read-only (security correction) ----------
def test_suspended_cannot_patch_profile(client, users):
    a = users()
    db_exec("update profiles set account_status='SUSPENDED' where id=%s", a["id"])
    r = client.patch("/api/v1/profile", headers=a["h"], json={"full_name": "Changed"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "account_restricted"
    assert db_exec("select full_name from profiles where id=%s", a["id"])[0][0] == "Api Tester"


def test_suspended_cannot_delete_broker_account(client, users):
    a = users()
    acc = client.post("/api/v1/broker-accounts", headers=a["h"], json=ACC).json()["data"]
    db_exec("update profiles set account_status='SUSPENDED' where id=%s", a["id"])
    r = client.delete(f"/api/v1/broker-accounts/{acc['id']}", headers=a["h"])
    assert r.status_code == 403 and r.json()["error"]["code"] == "account_restricted"
    assert db_exec("select count(*) from broker_accounts where id=%s", acc["id"])[0][0] == 1


def test_suspended_can_still_read_permitted_data(client, users):
    a = users()
    acc = client.post("/api/v1/broker-accounts", headers=a["h"], json=ACC).json()["data"]
    db_exec("update profiles set account_status='SUSPENDED' where id=%s", a["id"])
    assert client.get("/api/v1/profile", headers=a["h"]).json()["data"]["account_status"] == "SUSPENDED"
    assert client.get("/api/v1/users/me", headers=a["h"]).status_code == 200
    assert client.get("/api/v1/broker-accounts", headers=a["h"]).json()["meta"]["total"] == 1
    assert client.get(f"/api/v1/broker-accounts/{acc['id']}", headers=a["h"]).status_code == 200
    assert client.get("/api/v1/subscriptions/me", headers=a["h"]).status_code == 200
    assert client.get("/api/v1/notifications", headers=a["h"]).status_code == 200


def test_disabled_blocked_from_profile_patch_and_delete(client, users):
    a = users()
    acc = client.post("/api/v1/broker-accounts", headers=a["h"], json=ACC).json()["data"]
    db_exec("update profiles set account_status='DISABLED' where id=%s", a["id"])
    for r in (client.patch("/api/v1/profile", headers=a["h"], json={"full_name": "x"}),
              client.delete(f"/api/v1/broker-accounts/{acc['id']}", headers=a["h"]),
              client.get("/api/v1/broker-accounts", headers=a["h"])):
        assert r.status_code == 403 and r.json()["error"]["code"] == "account_disabled"
    assert db_exec("select count(*) from broker_accounts where id=%s", acc["id"])[0][0] == 1


def test_reactivated_customer_can_modify_again(client, users):
    owner, a = users("owner"), users()
    assert client.post(f"/api/v1/admin/users/{a['id']}/status", headers=owner["h"], json={"status": "SUSPENDED"}).status_code == 200
    assert client.patch("/api/v1/profile", headers=a["h"], json={"full_name": "Nope"}).status_code == 403
    assert client.post(f"/api/v1/admin/users/{a['id']}/status", headers=owner["h"], json={"status": "ACTIVE"}).status_code == 200
    assert client.patch("/api/v1/profile", headers=a["h"], json={"full_name": "Yes"}).status_code == 200
    db_exec("delete from user_roles where role='owner'")
