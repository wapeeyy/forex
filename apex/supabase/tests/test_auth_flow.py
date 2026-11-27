"""Supabase Auth (GoTrue) flows against the local stack — real HTTP, real emails (captured by Mailpit)."""
import time

import pytest

from conftest import ANON, PASSWORD, admin_headers, unique_email
from mail import count, latest_link, token_hash

H = {"apikey": ANON, "Content-Type": "application/json"}


def signup(http, email, password=PASSWORD, name="Test User"):
    return http.post("/auth/v1/signup", headers=H, json={"email": email, "password": password, "data": {"full_name": name}})


def login(http, email, password=PASSWORD):
    return http.post("/auth/v1/token?grant_type=password", headers=H, json={"email": email, "password": password})


def verify(http, th, typ):
    return http.post("/auth/v1/verify", headers=H, json={"token_hash": th, "type": typ})


def cleanup(http, email):
    r = http.get("/auth/v1/admin/users", headers=admin_headers(), params={"per_page": 1000})
    for u in r.json()["users"]:
        if u["email"] == email:
            http.delete(f"/auth/v1/admin/users/{u['id']}", headers=admin_headers())


@pytest.fixture()
def email(http):
    e = unique_email("flow")
    yield e
    cleanup(http, e)


def test_registration_sends_verification_and_blocks_login_until_confirmed(http, email, db):
    r = signup(http, email)
    assert r.status_code == 200
    assert login(http, email).json().get("error_code") == "email_not_confirmed"
    link = latest_link(email, "Confirm")
    assert "/auth/confirm?token_hash=" in link and "type=email" in link
    th, typ = token_hash(link)
    assert verify(http, th, typ).status_code == 200
    s = login(http, email)
    assert s.status_code == 200 and s.json()["access_token"]
    with db.cursor() as cur:
        cur.execute("select account_status::text from profiles p join auth.users u on u.id=p.id where u.email=%s", (email,))
        assert cur.fetchone()[0] == "ACTIVE"


@pytest.mark.parametrize("bad", ["not-an-email", "a@", "@apex.test"])
def test_invalid_email_rejected(http, bad):
    r = signup(http, bad)
    assert r.status_code in (400, 422)


@pytest.mark.parametrize("pw", ["short1A", "alllowercase123", "NoDigitsHereAtAll", "ALLUPPER12345"])
def test_weak_password_rejected(http, email, pw):
    r = signup(http, email, password=pw)
    assert r.status_code in (400, 422)
    assert r.json().get("error_code") == "weak_password"


def test_duplicate_signup_does_not_reveal_existing_account(http, email, db):
    first = signup(http, email)
    verify(http, *token_hash(latest_link(email, "Confirm")))
    time.sleep(1.1)  # GoTrue per-address email frequency limit (local: 1s, hosted: 60s)
    second = signup(http, email, password="Different-Pass-77")
    fresh = signup(http, unique_email("fresh"))
    # Duplicate looks exactly like a fresh signup to the caller: 200 + same response keys.
    assert first.status_code == second.status_code == fresh.status_code == 200
    assert set(second.json().keys()) == set(fresh.json().keys())
    # ...but no second account was created and the original password still works.
    assert second.json().get("identities") == []
    with db.cursor() as cur:
        cur.execute("select count(*) from auth.users where email=%s", (email,))
        assert cur.fetchone()[0] == 1
    assert login(http, email).status_code == 200
    cleanup(http, fresh.json()["email"])


def test_wrong_password_rejected_generically(http, email):
    signup(http, email); verify(http, *token_hash(latest_link(email, "Confirm")))
    r1 = login(http, email, "Wrong-Password-123")
    r2 = login(http, unique_email("nobody"), "Wrong-Password-123")
    assert r1.status_code == r2.status_code == 400
    assert r1.json()["error_code"] == r2.json()["error_code"] == "invalid_credentials"


def test_logout_revokes_refresh_token(http, email):
    signup(http, email); verify(http, *token_hash(latest_link(email, "Confirm")))
    s = login(http, email).json()
    auth = {**H, "Authorization": f"Bearer {s['access_token']}"}
    assert http.post("/auth/v1/logout?scope=global", headers=auth).status_code == 204
    r = http.post("/auth/v1/token?grant_type=refresh_token", headers=H, json={"refresh_token": s["refresh_token"]})
    assert r.status_code == 400


def test_password_reset_flow(http, email):
    signup(http, email); verify(http, *token_hash(latest_link(email, "Confirm")))
    assert http.post("/auth/v1/recover", headers=H, json={"email": email}).status_code == 200
    link = latest_link(email, "Reset")
    assert "type=recovery" in link and "next=/reset-password" in link
    v = verify(http, *token_hash(link))
    assert v.status_code == 200
    tok = v.json()["access_token"]
    new_pw = "Another-Strong-Pass-42"
    r = http.put("/auth/v1/user", headers={**H, "Authorization": f"Bearer {tok}"}, json={"password": new_pw})
    assert r.status_code == 200
    assert login(http, email).status_code == 400
    assert login(http, email, new_pw).status_code == 200
    # link is single-use
    assert verify(http, *token_hash(link)).status_code in (400, 403)


def test_recover_does_not_reveal_unknown_email(http):
    r = http.post("/auth/v1/recover", headers=H, json={"email": unique_email("ghost")})
    assert r.status_code == 200


def test_invalid_or_tampered_tokens_rejected(http):
    assert verify(http, "0" * 56, "recovery").status_code in (400, 403)
    assert verify(http, "deadbeef", "email").status_code in (400, 403)


def test_resend_verification_email(http, email):
    signup(http, email)
    before = count(email)
    time.sleep(1.1)  # local SMTP_MAX_FREQUENCY=1s
    r = http.post("/auth/v1/resend", headers=H, json={"type": "signup", "email": email})
    assert r.status_code == 200
    for _ in range(20):
        if count(email) > before: break
        time.sleep(0.3)
    assert count(email) == before + 1


def test_disabled_account_cannot_login(http, email, db):
    signup(http, email); verify(http, *token_hash(latest_link(email, "Confirm")))
    with db.cursor() as cur:
        cur.execute("select id from auth.users where email=%s", (email,))
        uid = cur.fetchone()[0]
        cur.execute("update auth.users set banned_until='2999-12-31' where id=%s", (uid,))
    r = login(http, email)
    assert r.status_code == 400 and r.json()["error_code"] == "user_banned"


def test_expired_access_token_rejected_by_data_api(http):
    import base64, hashlib, hmac, json
    from conftest import ENV
    def b64(b): return base64.urlsafe_b64encode(b).rstrip(b"=").decode()
    h = b64(b'{"alg":"HS256","typ":"JWT"}')
    p = b64(json.dumps({"sub": "00000000-0000-0000-0000-000000000000", "role": "authenticated", "exp": int(time.time()) - 60}).encode())
    sig = b64(hmac.new(ENV["JWT_SECRET"].encode(), f"{h}.{p}".encode(), hashlib.sha256).digest())
    r = http.get("/rest/v1/profiles", headers={"apikey": ANON, "Authorization": f"Bearer {h}.{p}.{sig}"})
    assert r.status_code == 401


def test_forged_token_rejected_by_data_api(http):
    r = http.get("/rest/v1/profiles", headers={"apikey": ANON, "Authorization": "Bearer eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.forged"})
    assert r.status_code == 401
