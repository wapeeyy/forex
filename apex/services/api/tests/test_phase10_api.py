"""Phase 10 API guards."""
import pytest

from app.config import Settings, UnsafeConfiguration, check_startup_safety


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
    from app.ratelimit import Window
    monkeypatch.setattr(main, "_api_limit", Window(3, 60))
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
