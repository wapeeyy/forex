"""Admin power requires an MFA (aal2) session — migration 20261202000011."""
from conftest import ANON, PASSWORD, as_user, grant_role
from mfa import totp, upgrade_to_aal2


def one(cur, sql, *a):
    cur.execute(sql, a)
    return cur.fetchone()[0]


def test_admin_with_password_only_session_is_not_admin(db, make_user):
    a, c = make_user(), make_user()
    grant_role(db, a["id"], "admin")
    db.commit()
    with as_user(db, a["id"], aal="aal1") as cur:
        assert one(cur, "select public.is_admin()") is False
        assert one(cur, "select count(*) from profiles where id = %s", c["id"]) == 0      # no cross-user read
    with as_user(db, a["id"], aal="aal2") as cur:
        assert one(cur, "select public.is_admin()") is True
        assert one(cur, "select count(*) from profiles where id = %s", c["id"]) == 1


def test_owner_needs_aal2(db, make_user):
    from conftest import clear_owner
    o = make_user()
    clear_owner(db)
    grant_role(db, o["id"], "owner")
    db.commit()
    with as_user(db, o["id"], aal="aal1") as cur:
        assert one(cur, "select public.is_owner()") is False
    with as_user(db, o["id"], aal="aal2") as cur:
        assert one(cur, "select public.is_owner()") is True


def test_missing_aal_claim_fails_closed(db, make_user):
    a = make_user()
    grant_role(db, a["id"], "admin")
    db.commit()
    with db.transaction(), db.cursor() as cur:
        cur.execute("""select set_config('request.jwt.claims', %s, true)""", ('{"sub":"%s","role":"authenticated"}' % a["id"],))
        cur.execute("set local role authenticated")
        assert one(cur, "select public.is_admin()") is False


def test_real_gotrue_totp_flow_gives_aal2(make_user, http):
    u = make_user()
    t = http.post("/auth/v1/token?grant_type=password", headers={"apikey": ANON},
                  json={"email": u["email"], "password": PASSWORD}).json()["access_token"]
    t2, secret = upgrade_to_aal2(str(http.base_url).rstrip("/"), ANON, t)
    import jwt
    assert jwt.decode(t, options={"verify_signature": False})["aal"] == "aal1"
    assert jwt.decode(t2, options={"verify_signature": False})["aal"] == "aal2"
    assert len(totp(secret)) == 6
