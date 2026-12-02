from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app).__enter__()


def test_health_ok():
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_meta_reports_live_trading_disabled_by_default():
    r = client.get("/v1/meta")
    assert r.status_code == 200
    body = r.json()
    assert body["phase"] == 10
    assert body["live_trading_enabled"] is False


def test_security_headers_present():
    r = client.get("/health")
    assert r.headers["x-frame-options"] == "DENY"
    assert r.headers["x-content-type-options"] == "nosniff"


def test_cors_rejects_unknown_origin():
    r = client.options(
        "/health",
        headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"},
    )
    assert r.headers.get("access-control-allow-origin") is None


def test_unknown_route_404():
    assert client.get("/v1/does-not-exist").status_code == 404
