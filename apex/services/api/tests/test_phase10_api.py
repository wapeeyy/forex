"""Phase 10 API guards."""
import pytest

from app.config import Settings, UnsafeConfiguration, check_startup_safety
from .conftest import LOCAL, SUPABASE_URL, integration


def test_live_trading_flag_refuses_to_start():
    with pytest.raises(UnsafeConfiguration):
        check_startup_safety(Settings(live_trading_enabled=True))
    check_startup_safety(Settings())     # default is safe


def test_production_refuses_mock_payments_and_http_cors():
    with pytest.raises(UnsafeConfiguration):
        check_startup_safety(Settings(env="production", payments_mode="mock", cors_origins="https://apex.example"))
    with pytest.raises(UnsafeConfiguration):
        check_startup_safety(Settings(env="production", cors_origins="http://apex.example"))
    check_startup_safety(Settings(env="production", cors_origins="https://apex.example"))


def test_default_live_trading_is_false():
    assert Settings().live_trading_enabled is False
    from app.main import app, settings
    assert settings.live_trading_enabled is False


def test_body_size_limit(client):
    r = client.post("/api/v1/broker-accounts", content=b"x" * 300_000, headers={"Content-Type": "application/json", "Content-Length": "300000"})
    assert r.status_code == 413


def test_per_ip_rate_limit(client, monkeypatch):
    from app import main
    from app.ratelimit import SharedWindow
    monkeypatch.setattr(main, "_api_limit", SharedWindow("api", 3, 60))
    codes = [client.get("/api/v1/users/me").status_code for _ in range(5)]
    assert codes[:3] == [401, 401, 401] and codes[3:] == [429, 429]


def test_security_headers_on_api(client):
    r = client.get("/health")
    assert r.headers["content-security-policy"].startswith("default-src 'none'")
    assert r.headers["referrer-policy"] == "no-referrer" and r.headers["x-frame-options"] == "DENY"


def test_no_service_key_or_secret_in_responses(client):
    import os
    r = client.get("/v1/meta").text
    for k in ("APEX_SUPABASE_SERVICE_ROLE_KEY", "APEX_SUPABASE_JWT_SECRET"):
        v = os.environ.get(k, "")
        assert not v or v not in r


# ---------------- admin MFA (aal2) ----------------
@integration
def test_admin_without_mfa_gets_mfa_required(client, users):
    a = users("admin", mfa=False)
    r = client.get("/api/v1/admin/users", headers=a["h"])
    assert r.status_code == 403 and r.json()["error"]["code"] == "mfa_required"


@integration
def test_admin_with_mfa_allowed(client, users):
    a = users("admin")
    assert client.get("/api/v1/admin/users", headers=a["h"]).status_code == 200


@integration
def test_admin_without_mfa_cannot_bypass_api_via_postgrest(users):
    """Direct PostgREST with an aal1 admin token sees only own profile (DB is_admin() needs aal2)."""
    import httpx as _h
    a, c = users("admin", mfa=False), users()
    r = _h.get(f"{SUPABASE_URL}/rest/v1/profiles", params={"select": "id", "id": f"eq.{c['id']}"},
               headers={"apikey": LOCAL["ANON_KEY"], "Authorization": f"Bearer {a['token']}"})
    assert r.status_code == 200 and r.json() == []
