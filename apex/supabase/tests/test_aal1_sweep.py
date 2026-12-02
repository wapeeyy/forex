"""No admin data or action is reachable with a password-only (aal1) session — swept across the whole schema."""
import re

from conftest import as_user, grant_role

ALLOWED_ROLE_READERS = {"has_role", "is_admin", "is_owner", "bootstrap_owner", "admin_list_users", "admin_get_user",
                        "set_admin_role", "handle_new_user"}


def test_no_function_checks_admin_roles_without_is_admin(db):
    """Admin power must flow only through is_admin()/is_owner() (which require aal2)."""
    rows = db.execute("""select p.proname, p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                         where n.nspname = 'public'""").fetchall()
    bad = []
    for name, src in rows:
        if name in ALLOWED_ROLE_READERS or "public.is_admin()" in src or "public.is_owner()" in src:
            continue   # gated by is_admin()/is_owner() (aal2)
        if re.search(r"role\s*(=|in)\s*\(?\s*'(admin|owner)'", src) and "user_roles" in src:
            bad.append(name)
        if re.search(r"has_role\(\s*auth\.uid\(\)", src):
            bad.append(name)
    assert bad == [], f"functions grant admin power without is_admin(): {bad}"


def test_no_policy_reads_user_roles_directly(db):
    rows = db.execute("""select tablename, policyname, coalesce(qual,'') || ' ' || coalesce(with_check,'')
                         from pg_policies where schemaname = 'public'""").fetchall()
    bad = [(t, p) for t, p, expr in rows if "user_roles" in expr or re.search(r"has_role\(\s*auth\.uid", expr)]
    assert bad == [], f"policies bypass is_admin(): {bad}"


def test_aal1_admin_sees_exactly_what_a_non_admin_sees(db, make_user):
    """For every RLS table: rows visible to an aal1 admin == rows visible to the same user without the admin role."""
    a, other = make_user(), make_user()
    grant_role(db, a["id"], "admin")
    tables = [r[0] for r in db.execute("""select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
                                          where n.nspname='public' and c.relkind='r' and c.relrowsecurity""").fetchall()]

    def counts(aal):
        out = {}
        for t in tables:
            with as_user(db, a["id"], aal=aal) as cur:
                try:
                    cur.execute(f'select count(*) from public."{t}"')
                    out[t] = cur.fetchone()[0]
                except Exception:
                    out[t] = "denied"
        return out

    as_admin_aal1 = counts("aal1")
    as_admin_aal2 = counts("aal2")
    db.execute("delete from public.user_roles where user_id = %s and role = 'admin'", (a["id"],))
    as_plain = counts("aal1")
    for t in tables:
        expected = as_plain[t]
        got = as_admin_aal1[t]
        if t == "user_roles" and isinstance(got, int):
            assert got - expected in (0, 1), t        # own extra 'admin' row only
        else:
            assert got == expected, f"{t}: aal1 admin sees {got}, non-admin sees {expected}"
    assert as_admin_aal2["profiles"] > as_admin_aal1["profiles"]   # sanity: aal2 admin really is admin


def test_admin_rpcs_refuse_aal1(db, make_user):
    a, c = make_user(), make_user()
    grant_role(db, a["id"], "admin")
    calls = [
        ("select public.admin_list_users(null, 10, 0)", None),
        ("select public.admin_get_user(%s)", (c["id"],)),
        ("select public.admin_create_invite('AAL1-INVITE-0001')", None),
        ("select public.owner_set_flag('position_commands', true)", None),
        ("select public.admin_set_account_status(%s, 'SUSPENDED', 'x')", (c["id"],)),
        ("select public.owner_set_admin(%s, true)", (c["id"],)),
    ]
    for sql, args in calls:
        with as_user(db, a["id"], aal="aal1") as cur:
            try:
                cur.execute(sql, args)
                res = cur.fetchone()
                assert False, f"{sql} returned {res} at aal1"
            except AssertionError:
                raise
            except Exception:
                pass
    assert db.execute("select account_status::text from profiles where id=%s", (c["id"],)).fetchone()[0] == "ACTIVE"
