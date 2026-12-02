"""Invite-only beta enforced by the database (migration 20261202000012): direct Auth API sign-ups without a valid
invite get NO account, even though they bypass the web app."""
import uuid

import pytest

from conftest import ANON, PASSWORD, admin_headers, as_user, grant_role, unique_email


@pytest.fixture()
def invite_only(db):
    db.execute("update platform_flags set enabled = true where key = 'beta_invite_only'")
    try:
        yield
    finally:
        db.execute("update platform_flags set enabled = false where key = 'beta_invite_only'")


def signup(http, email, code=None):
    data = {"full_name": "Beta Tester"} | ({"invite_code": code} if code else {})
    return http.post("/auth/v1/signup", headers={"apikey": ANON}, json={"email": email, "password": PASSWORD, "data": data})


def user_exists(db, email):
    return db.execute("select count(*) from auth.users where email = %s", (email,)).fetchone()[0] == 1


def cleanup(http, db, email):
    row = db.execute("select id from auth.users where email = %s", (email,)).fetchone()
    if row:
        http.delete(f"/auth/v1/admin/users/{row[0]}", headers=admin_headers())


def make_invite(db, make_user, code, max_uses=1):
    a = make_user()
    grant_role(db, a["id"], "admin")
    with as_user(db, a["id"]) as cur:
        cur.execute("select public.admin_create_invite(%s, 'test', %s)", (code, max_uses))
        return cur.fetchone()[0]


def test_flag_off_by_default_and_signup_open(db, http):
    assert db.execute("select enabled from platform_flags where key='beta_invite_only'").fetchone()[0] is False
    e = unique_email("open")
    try:
        assert signup(http, e).status_code == 200 and user_exists(db, e)
    finally:
        cleanup(http, db, e)


def test_direct_signup_without_invite_is_rejected(db, http, invite_only):
    e = unique_email("noinv")
    r = signup(http, e)
    assert r.status_code >= 400 and not user_exists(db, e)


def test_wrong_invite_rejected(db, http, invite_only):
    e = unique_email("badinv")
    assert signup(http, e, "NOT-A-REAL-CODE-123").status_code >= 400 and not user_exists(db, e)


def test_valid_invite_single_use_and_not_stored(db, http, make_user):
    code = f"BETA-{uuid.uuid4().hex[:10]}"
    inv = make_invite(db, make_user, code)
    db.execute("update platform_flags set enabled = true where key = 'beta_invite_only'")
    e1, e2 = unique_email("inv1"), unique_email("inv2")
    try:
        assert signup(http, e1, code.lower()).status_code == 200 and user_exists(db, e1)   # case-insensitive
        meta = db.execute("select raw_user_meta_data, raw_app_meta_data from auth.users where email=%s", (e1,)).fetchone()
        assert "invite_code" not in meta[0] and meta[1]["beta_invite"] == str(inv)
        assert db.execute("select uses from beta_invites where id=%s", (inv,)).fetchone()[0] == 1
        assert signup(http, e2, code).status_code >= 400 and not user_exists(db, e2)      # used up
    finally:
        db.execute("update platform_flags set enabled = false where key = 'beta_invite_only'")
        cleanup(http, db, e1)


def test_revoked_invite_rejected(db, http, make_user):
    code = f"BETA-{uuid.uuid4().hex[:10]}"
    inv = make_invite(db, make_user, code, max_uses=5)
    db.execute("update platform_flags set enabled = true where key = 'beta_invite_only'")
    db.execute("update beta_invites set revoked_at = now() where id = %s", (inv,))
    e = unique_email("rev")
    try:
        assert signup(http, e, code).status_code >= 400 and not user_exists(db, e)
    finally:
        db.execute("update platform_flags set enabled = false where key = 'beta_invite_only'")


def test_admin_api_also_needs_an_invite(db, http, make_user):
    code = f"BETA-{uuid.uuid4().hex[:10]}"
    make_invite(db, make_user, code)
    db.execute("update platform_flags set enabled = true where key = 'beta_invite_only'")
    e1, e2 = unique_email("adm1"), unique_email("adm2")
    try:
        r = http.post("/auth/v1/admin/users", headers=admin_headers(),
                      json={"email": e1, "password": PASSWORD, "email_confirm": True, "app_metadata": {"apex_invited": True}})
        assert r.status_code >= 400 and not user_exists(db, e1)
        r = http.post("/auth/v1/admin/users", headers=admin_headers(),
                      json={"email": e2, "password": PASSWORD, "email_confirm": True, "user_metadata": {"invite_code": code}})
        assert r.status_code == 200 and user_exists(db, e2)
    finally:
        db.execute("update platform_flags set enabled = false where key = 'beta_invite_only'")
        cleanup(http, db, e2)


def test_public_signup_cannot_self_set_apex_invited(db, http, invite_only):
    e = unique_email("self")
    r = http.post("/auth/v1/signup", headers={"apikey": ANON},
                  json={"email": e, "password": PASSWORD, "data": {"apex_invited": True}, "app_metadata": {"apex_invited": True}})
    assert r.status_code >= 400 and not user_exists(db, e)


def test_invites_admin_only_and_hash_only(db, make_user):
    c = make_user()
    with as_user(db, c["id"]) as cur:
        with pytest.raises(Exception):
            cur.execute("select public.admin_create_invite('CUSTOMER-TRY-123')")
    with as_user(db, c["id"]) as cur:
        cur.execute("select count(*) from beta_invites")
        assert cur.fetchone()[0] == 0
    a = make_user()
    grant_role(db, a["id"], "admin")
    with as_user(db, a["id"], aal="aal1") as cur:          # admin without MFA → refused
        with pytest.raises(Exception):
            cur.execute("select public.admin_create_invite('ADMIN-AAL1-1234')")
    with as_user(db, a["id"]) as cur:
        with pytest.raises(Exception):
            cur.execute("select code_hash from beta_invites limit 1")   # hash column not readable by users
