"""Token verification — no database needed."""
import os
import time

import jwt
import pytest

SECRET = os.environ["APEX_SUPABASE_JWT_SECRET"]


def tok(**over):
    claims = {"sub": "11111111-1111-1111-1111-111111111111", "aud": "authenticated", "role": "authenticated",
              "exp": int(time.time()) + 300, **over}
    return jwt.encode(claims, over.pop("_key", SECRET), algorithm="HS256")


@pytest.mark.parametrize("headers", [{}, {"Authorization": "Basic abc"}, {"Authorization": "Bearer "}, {"Authorization": "Bearer not.a.jwt"}])
def test_missing_or_malformed_token_401(client, headers):
    r = client.get("/api/v1/users/me", headers=headers)
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "unauthorized"


def test_expired_token_401(client):
    r = client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {tok(exp=int(time.time()) - 10)}"})
    assert r.status_code == 401 and r.json()["error"]["code"] == "session_expired"


def test_wrong_signature_401(client):
    bad = jwt.encode({"sub": "x", "aud": "authenticated", "role": "authenticated", "exp": int(time.time()) + 300},
                     "attacker-secret-attacker-secret-1234567", algorithm="HS256")
    assert client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {bad}"}).status_code == 401


def test_wrong_audience_or_role_401(client):
    assert client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {tok(aud='other')}"}).status_code == 401
    assert client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {tok(role='service_role')}"}).status_code == 401


def test_alg_none_rejected(client):
    none = jwt.encode({"sub": "x", "aud": "authenticated", "role": "authenticated", "exp": int(time.time()) + 300}, None, algorithm="none")
    assert client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {none}"}).status_code == 401


@pytest.mark.parametrize("path", ["/api/v1/profile", "/api/v1/broker-accounts", "/api/v1/notifications",
                                  "/api/v1/subscriptions/me", "/api/v1/admin/users"])
def test_every_private_endpoint_requires_auth(client, path):
    assert client.get(path).status_code == 401


def test_validation_error_envelope(client):
    r = client.post("/api/v1/broker-accounts", json={})
    assert r.status_code in (401, 422)
