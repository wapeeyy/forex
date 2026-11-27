"""Database + RLS tests, executed as real Postgres roles (anon / authenticated / service_role)."""
import psycopg
import pytest
from psycopg import errors

from conftest import as_user, clear_owner, grant_role


def scalar(cur, sql, *args):
    cur.execute(sql, args)
    row = cur.fetchone()
    return row[0] if row else None


# ---------- profile creation ----------
def test_profile_and_customer_role_created_on_signup(db, make_user):
    u = make_user(confirmed=True, name="Aisyah")
    with db.cursor() as cur:
        cur.execute("select full_name, account_status from profiles where id = %s", (u["id"],))
        assert cur.fetchone() == ("Aisyah", "ACTIVE")
        cur.execute("select array_agg(role::text) from user_roles where user_id = %s", (u["id"],))
        assert cur.fetchone()[0] == ["customer"]
        assert scalar(cur, "select count(*) from audit_logs where action='user.registered' and resource_id=%s", u["id"]) == 1


def test_unconfirmed_user_is_pending_then_active_after_confirmation(db, make_user, http):
    from conftest import admin_headers
    u = make_user(confirmed=False)
    with db.cursor() as cur:
        assert scalar(cur, "select account_status::text from profiles where id=%s", u["id"]) == "PENDING_VERIFICATION"
    http.put(f"/auth/v1/admin/users/{u['id']}", headers=admin_headers(), json={"email_confirm": True}).raise_for_status()
    with db.cursor() as cur:
        assert scalar(cur, "select account_status::text from profiles where id=%s", u["id"]) == "ACTIVE"
        assert scalar(cur, "select email_verified_at is not null from profiles where id=%s", u["id"]) is True


# ---------- profiles ----------
def test_customer_reads_only_own_profile(db, make_user):
    a, b = make_user(), make_user()
    with as_user(db, a["id"]) as cur:
        cur.execute("select id::text from profiles")
        assert [r[0] for r in cur.fetchall()] == [a["id"]]
        assert scalar(cur, "select count(*) from profiles where id=%s", b["id"]) == 0


def test_customer_can_update_permitted_profile_fields(db, make_user):
    a = make_user()
    with as_user(db, a["id"]) as cur:
        cur.execute("update profiles set full_name='New Name', timezone='Asia/Singapore' where id=%s", (a["id"],))
        assert cur.rowcount == 1


@pytest.mark.parametrize("col,val", [("account_status", "ACTIVE"), ("email_verified_at", "now()"), ("status_reason", "'x'")])
def test_customer_cannot_update_privileged_profile_columns(db, make_user, col, val):
    a = make_user()
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, a["id"]) as cur:
            cur.execute(f"update profiles set {col} = {val if col != 'account_status' else repr(val)} where id=%s", (a["id"],))


def test_customer_cannot_update_another_profile(db, make_user):
    a, b = make_user(), make_user()
    with as_user(db, a["id"]) as cur:
        cur.execute("update profiles set full_name='hacked' where id=%s", (b["id"],))
        assert cur.rowcount == 0


def test_anon_has_no_access(db, make_user):
    make_user()
    for table in ["profiles", "user_roles", "subscriptions", "broker_accounts", "audit_logs", "notifications", "risk_profiles"]:
        with pytest.raises(errors.InsufficientPrivilege):
            with as_user(db, None, role="anon") as cur:
                cur.execute(f"select * from {table}")


# ---------- roles ----------
def test_customer_cannot_modify_roles(db, make_user):
    a = make_user()
    for sql in [
        "insert into user_roles (user_id, role) values (%s, 'admin')",
        "update user_roles set role='owner' where user_id=%s",
        "delete from user_roles where user_id=%s",
    ]:
        with pytest.raises(errors.InsufficientPrivilege):
            with as_user(db, a["id"]) as cur:
                cur.execute(sql, (a["id"],))


def test_customer_cannot_call_privileged_functions(db, make_user):
    a, b = make_user(), make_user()
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, a["id"]) as cur:
            cur.execute("select owner_set_admin(%s, true)", (a["id"],))
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, a["id"]) as cur:
            cur.execute("select admin_set_account_status(%s, 'SUSPENDED')", (b["id"],))
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, a["id"]) as cur:
            cur.execute("select bootstrap_owner(%s)", (a["email"],))
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, a["id"]) as cur:
            cur.execute("select write_audit(%s, 'x.y', 'x', null, '{}')", (a["id"],))


def test_admin_cannot_become_owner_or_grant_admin(db, make_user):
    adm, c = make_user(), make_user()
    grant_role(db, adm["id"], "admin")
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, adm["id"]) as cur:
            cur.execute("insert into user_roles (user_id, role) values (%s, 'owner')", (adm["id"],))
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, adm["id"]) as cur:
            cur.execute("select owner_set_admin(%s, true)", (c["id"],))


def test_owner_grants_and_revokes_admin_and_single_owner(db, make_user):
    clear_owner(db)
    owner, c, other = make_user(), make_user(), make_user()
    with db.cursor() as cur:
        cur.execute("select bootstrap_owner(%s)", (owner["email"],))
        with pytest.raises(psycopg.Error):
            cur.execute("select bootstrap_owner(%s)", (other["email"],))
        with pytest.raises(errors.UniqueViolation):
            cur.execute("insert into user_roles (user_id, role) values (%s, 'owner')", (other["id"],))
    with as_user(db, owner["id"]) as cur:
        cur.execute("select owner_set_admin(%s, true)", (c["id"],))
    with db.cursor() as cur:
        assert scalar(cur, "select count(*) from user_roles where user_id=%s and role='admin'", c["id"]) == 1
        assert scalar(cur, "select count(*) from audit_logs where action='role.granted' and resource_id=%s", c["id"]) == 1
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, owner["id"]) as cur:
            cur.execute("select owner_set_admin(%s, false)", (owner["id"],))
    with as_user(db, owner["id"]) as cur:
        cur.execute("select owner_set_admin(%s, false)", (c["id"],))
    with db.cursor() as cur:
        assert scalar(cur, "select count(*) from user_roles where user_id=%s and role='admin'", c["id"]) == 0
    clear_owner(db)


# ---------- account status ----------
def test_admin_status_changes_are_authorized_and_audited(db, make_user):
    clear_owner(db)
    adm, adm2, c, owner = make_user(), make_user(), make_user(), make_user()
    grant_role(db, adm["id"], "admin"); grant_role(db, adm2["id"], "admin"); grant_role(db, owner["id"], "owner")
    with as_user(db, adm["id"]) as cur:
        cur.execute("select admin_set_account_status(%s, 'SUSPENDED', 'chargeback')", (c["id"],))
    with db.cursor() as cur:
        assert scalar(cur, "select account_status::text from profiles where id=%s", c["id"]) == "SUSPENDED"
        assert scalar(cur, "select metadata->>'to' from audit_logs where action='user.status_changed' and resource_id=%s", c["id"]) == "SUSPENDED"
    for target in (owner, adm2, adm):   # owner, another admin, self
        with pytest.raises(errors.InsufficientPrivilege):
            with as_user(db, adm["id"]) as cur:
                cur.execute("select admin_set_account_status(%s, 'SUSPENDED')", (target["id"],))
    with as_user(db, adm["id"]) as cur:
        cur.execute("select admin_set_account_status(%s, 'DISABLED', 'fraud')", (c["id"],))
    with db.cursor() as cur:
        assert scalar(cur, "select banned_until > now() + interval '100 years' from auth.users where id=%s", c["id"]) is True
    clear_owner(db)


# ---------- subscriptions ----------
def test_subscriptions_read_own_only_and_no_writes(db, make_user):
    a, b = make_user(), make_user()
    with db.cursor() as cur:
        cur.execute("insert into subscriptions (user_id, plan_name, status, expires_at) values (%s,'standard','ACTIVE', now() + interval '30 days')", (b["id"],))
    with as_user(db, a["id"]) as cur:
        assert scalar(cur, "select count(*) from subscriptions") == 0
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, a["id"]) as cur:
            cur.execute("insert into subscriptions (user_id, plan_name, status) values (%s,'standard','ACTIVE')", (a["id"],))
    with as_user(db, b["id"]) as cur:
        assert scalar(cur, "select status::text from subscriptions") == "ACTIVE"
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, b["id"]) as cur:
            cur.execute("update subscriptions set expires_at = now() + interval '10 years'")


def test_one_live_subscription_per_user(db, make_user):
    a = make_user()
    with db.cursor() as cur:
        cur.execute("insert into subscriptions (user_id, plan_name, status) values (%s,'standard','ACTIVE')", (a["id"],))
        with pytest.raises(errors.UniqueViolation):
            cur.execute("insert into subscriptions (user_id, plan_name, status) values (%s,'ib_partner','ACTIVE')", (a["id"],))


# ---------- broker accounts ----------
BA = "insert into broker_accounts (user_id, broker_name, account_label, account_number_reference, account_type, server_name) values (%s, 'Vantage', 'Main', %s, 'DEMO', 'VantageInternational-Demo') returning id::text"


def test_customer_creates_and_updates_own_broker_account(db, make_user):
    a = make_user()
    with as_user(db, a["id"]) as cur:
        acc = scalar(cur, BA, a["id"], "12345678")
        cur.execute("update broker_accounts set account_label='Gold scalper' where id=%s", (acc,))
        assert cur.rowcount == 1
        assert scalar(cur, "select connection_status::text from broker_accounts where id=%s", acc) == "NOT_CONNECTED"
    with db.cursor() as cur:
        assert scalar(cur, "select count(*) from audit_logs where action='broker_account.created' and resource_id=%s", acc) == 1


def test_customer_cannot_insert_for_another_user(db, make_user):
    a, b = make_user(), make_user()
    with pytest.raises(errors.InsufficientPrivilege):   # RLS WITH CHECK violation
        with as_user(db, a["id"]) as cur:
            cur.execute(BA, (b["id"], "11112222"))


def test_customer_cannot_see_update_or_delete_another_users_account(db, make_user):
    a, b = make_user(), make_user()
    with as_user(db, b["id"]) as cur:
        acc = scalar(cur, BA, b["id"], "55556666")
    with as_user(db, a["id"]) as cur:
        assert scalar(cur, "select count(*) from broker_accounts where id=%s", acc) == 0
        cur.execute("update broker_accounts set account_label='x' where id=%s", (acc,)); assert cur.rowcount == 0
        cur.execute("delete from broker_accounts where id=%s", (acc,)); assert cur.rowcount == 0


def test_customer_cannot_set_connection_status_or_move_ownership(db, make_user):
    a, b = make_user(), make_user()
    with as_user(db, a["id"]) as cur:
        acc = scalar(cur, BA, a["id"], "77778888")
    for sql in ["update broker_accounts set connection_status='CONNECTED' where id=%s",
                f"update broker_accounts set user_id='{b['id']}' where id=%s"]:
        with pytest.raises(errors.InsufficientPrivilege):
            with as_user(db, a["id"]) as cur:
                cur.execute(sql, (acc,))


def test_duplicate_broker_login_rejected(db, make_user):
    a = make_user()
    with pytest.raises(errors.UniqueViolation):
        with as_user(db, a["id"]) as cur:
            cur.execute(BA, (a["id"], "99990000"))
            cur.execute(BA, (a["id"], "99990000"))


def test_suspended_customer_cannot_add_accounts(db, make_user):
    a = make_user()
    with db.cursor() as cur:
        cur.execute("update profiles set account_status='SUSPENDED' where id=%s", (a["id"],))
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, a["id"]) as cur:
            cur.execute(BA, (a["id"], "12121212"))


def test_unverified_customer_cannot_add_accounts(db, make_user):
    a = make_user(confirmed=False)
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, a["id"]) as cur:
            cur.execute(BA, (a["id"], "34343434"))


def test_no_credential_columns_exist(db):
    with db.cursor() as cur:
        cur.execute("""select column_name from information_schema.columns
                       where table_schema='public' and table_name='broker_accounts'
                         and column_name ~* '(pass|secret|pwd|token|credential|key)'""")
        assert cur.fetchall() == []


def test_invalid_account_number_rejected(db, make_user):
    a = make_user()
    with pytest.raises(errors.CheckViolation):
        with as_user(db, a["id"]) as cur:
            cur.execute(BA, (a["id"], "12ab; drop"))


def test_foreign_key_enforced(db):
    import uuid
    with pytest.raises(errors.ForeignKeyViolation):
        with db.cursor() as cur:
            cur.execute(BA, (str(uuid.uuid4()), "10101010"))


# ---------- notifications ----------
def test_notifications_own_only_and_read_flag_only(db, make_user):
    a, b = make_user(), make_user()
    with db.cursor() as cur:
        nid = scalar(cur, "insert into notifications (user_id,title,message,notification_type) values (%s,'Hi','Welcome','SYSTEM') returning id::text", a["id"])
    with as_user(db, b["id"]) as cur:
        assert scalar(cur, "select count(*) from notifications") == 0
        cur.execute("update notifications set is_read=true where id=%s", (nid,)); assert cur.rowcount == 0
    with as_user(db, a["id"]) as cur:
        cur.execute("update notifications set is_read=true where id=%s", (nid,)); assert cur.rowcount == 1
        assert scalar(cur, "select read_at is not null from notifications where id=%s", nid) is True
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, a["id"]) as cur:
            cur.execute("update notifications set title='x' where id=%s", (nid,))


# ---------- audit logs ----------
def test_audit_logs_hidden_from_customers_and_append_only(db, make_user):
    a = make_user()
    with as_user(db, a["id"]) as cur:
        assert scalar(cur, "select count(*) from audit_logs") == 0
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, a["id"]) as cur:
            cur.execute("insert into audit_logs (action, resource_type) values ('x.y','x')")
    for sql in ["update audit_logs set action='x.y'", "delete from audit_logs"]:
        with pytest.raises(errors.InsufficientPrivilege):
            with as_user(db, None, role="service_role") as cur:
                cur.execute(sql)
        with pytest.raises(errors.InsufficientPrivilege):   # even the postgres role (trigger)
            with db.cursor() as cur:
                cur.execute(sql + " where id = (select min(id) from audit_logs)")


def test_admin_can_read_audit_logs(db, make_user):
    adm = make_user()
    grant_role(db, adm["id"], "admin")
    with as_user(db, adm["id"]) as cur:
        assert scalar(cur, "select count(*) from audit_logs") > 0


# ---------- risk profiles ----------
def test_risk_admin_limits_cannot_be_overridden(db, make_user):
    a, adm = make_user(), make_user()
    grant_role(db, adm["id"], "admin")
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, a["id"]) as cur:
            cur.execute("""insert into risk_profiles (user_id, profile_name, admin_limits) values (%s,'p','{"max_lot":100}')""", (a["id"],))
    with as_user(db, a["id"]) as cur:
        rid = scalar(cur, """insert into risk_profiles (user_id, profile_name, risk_settings) values (%s,'Default','{"max_lot":0.5}') returning id::text""", a["id"])
    with as_user(db, adm["id"]) as cur:
        cur.execute("""update risk_profiles set admin_limits='{"max_lot":1.0,"max_daily_loss_pct":5}' where id=%s""", (rid,))
        assert cur.rowcount == 1
    with pytest.raises(errors.CheckViolation):
        with as_user(db, a["id"]) as cur:
            cur.execute("""update risk_profiles set risk_settings='{"max_lot":2.0}' where id=%s""", (rid,))
    with pytest.raises(errors.InsufficientPrivilege):
        with as_user(db, a["id"]) as cur:
            cur.execute("""update risk_profiles set admin_limits='{}' where id=%s""", (rid,))
    with as_user(db, a["id"]) as cur:
        cur.execute("""update risk_profiles set risk_settings='{"max_lot":0.8}' where id=%s""", (rid,))
        assert cur.rowcount == 1


# ---------- deletion behaviour ----------
def test_deleting_user_cascades_private_data_and_keeps_audit(db, make_user, http):
    from conftest import admin_headers
    a = make_user()
    with as_user(db, a["id"]) as cur:
        scalar(cur, BA, a["id"], "24242424")
    http.delete(f"/auth/v1/admin/users/{a['id']}", headers=admin_headers()).raise_for_status()
    with db.cursor() as cur:
        assert scalar(cur, "select count(*) from profiles where id=%s", a["id"]) == 0
        assert scalar(cur, "select count(*) from broker_accounts where user_id=%s", a["id"]) == 0
        assert scalar(cur, "select count(*) from audit_logs where resource_id=%s", a["id"]) >= 1


# ---------- SUSPENDED accounts are read-only (migration 20261127000003) ----------
def _set_status(db, uid, status):
    with db.cursor() as cur:
        cur.execute("update profiles set account_status=%s where id=%s", (status, uid))


def test_suspended_cannot_update_own_profile(db, make_user):
    a = make_user()
    _set_status(db, a["id"], "SUSPENDED")
    with as_user(db, a["id"]) as cur:
        cur.execute("update profiles set full_name='changed while suspended' where id=%s", (a["id"],))
        assert cur.rowcount == 0
    with db.cursor() as cur:
        assert scalar(cur, "select full_name from profiles where id=%s", a["id"]) == "Test User"


def test_suspended_cannot_delete_own_broker_account(db, make_user):
    a = make_user()
    with as_user(db, a["id"]) as cur:
        acc = scalar(cur, BA, a["id"], "60606060")
    _set_status(db, a["id"], "SUSPENDED")
    with as_user(db, a["id"]) as cur:
        cur.execute("delete from broker_accounts where id=%s", (acc,))
        assert cur.rowcount == 0
    with db.cursor() as cur:
        assert scalar(cur, "select count(*) from broker_accounts where id=%s", acc) == 1


def test_suspended_can_still_read_own_data(db, make_user):
    a = make_user()
    with as_user(db, a["id"]) as cur:
        scalar(cur, BA, a["id"], "61616161")
    with db.cursor() as cur:
        cur.execute("insert into notifications (user_id,title,message,notification_type) values (%s,'T','M','ACCOUNT')", (a["id"],))
        cur.execute("insert into subscriptions (user_id, plan_name, status) values (%s,'standard','ACTIVE')", (a["id"],))
    _set_status(db, a["id"], "SUSPENDED")
    with as_user(db, a["id"]) as cur:
        assert scalar(cur, "select account_status::text from profiles where id=%s", a["id"]) == "SUSPENDED"
        assert scalar(cur, "select count(*) from broker_accounts") == 1
        assert scalar(cur, "select count(*) from notifications") == 1
        assert scalar(cur, "select count(*) from subscriptions") == 1
        assert scalar(cur, "select count(*) from user_roles") == 1


def test_disabled_cannot_update_profile_or_delete_accounts(db, make_user):
    a = make_user()
    with as_user(db, a["id"]) as cur:
        acc = scalar(cur, BA, a["id"], "62626262")
    _set_status(db, a["id"], "DISABLED")
    with as_user(db, a["id"]) as cur:
        cur.execute("update profiles set full_name='x' where id=%s", (a["id"],)); assert cur.rowcount == 0
        cur.execute("delete from broker_accounts where id=%s", (acc,)); assert cur.rowcount == 0


def test_active_customer_can_still_update_profile_and_delete_account(db, make_user):
    a = make_user()
    with as_user(db, a["id"]) as cur:
        acc = scalar(cur, BA, a["id"], "63636363")
        cur.execute("update profiles set full_name='Still Works' where id=%s", (a["id"],)); assert cur.rowcount == 1
        cur.execute("delete from broker_accounts where id=%s", (acc,)); assert cur.rowcount == 1


def test_admin_path_intact_and_reactivation_restores_writes(db, make_user):
    adm, c = make_user(), make_user()
    grant_role(db, adm["id"], "admin")
    with as_user(db, adm["id"]) as cur:
        cur.execute("select admin_set_account_status(%s, 'SUSPENDED', 'review')", (c["id"],))
    with as_user(db, c["id"]) as cur:
        cur.execute("update profiles set full_name='blocked' where id=%s", (c["id"],)); assert cur.rowcount == 0
    with as_user(db, adm["id"]) as cur:
        cur.execute("select admin_set_account_status(%s, 'ACTIVE', 'cleared')", (c["id"],))
    with as_user(db, c["id"]) as cur:
        cur.execute("update profiles set full_name='allowed again' where id=%s", (c["id"],)); assert cur.rowcount == 1
    # admin still cannot edit a customer's profile fields directly (no admin UPDATE policy exists)
    with as_user(db, adm["id"]) as cur:
        cur.execute("update profiles set full_name='admin edit' where id=%s", (c["id"],)); assert cur.rowcount == 0


def test_suspended_policy_definitions(db):
    """Guards against a future migration silently reverting the correction."""
    with db.cursor() as cur:
        cur.execute("select policyname, coalesce(qual,'') || ' ' || coalesce(with_check,'') from pg_policies "
                    "where schemaname='public' and policyname in ('profiles_update_own','broker_accounts_delete_own')")
        rows = dict(cur.fetchall())
    assert set(rows) == {"profiles_update_own", "broker_accounts_delete_own"}
    for name, expr in rows.items():
        assert "is_active_account" in expr, name
        assert "SUSPENDED" not in expr, name
