"""Phase 10 regression guards over the whole schema (fail if a future migration weakens security)."""
SERVICE_ONLY = ["bridge_ingest", "bridge_log_error", "bridge_poll_commands", "bridge_ack_command", "bridge_account_for_token",
                "apply_payment_event", "expire_subscriptions", "live_subscription", "worker_heartbeat", "record_risk_evaluation",
                "effective_risk_limits", "write_audit", "bootstrap_owner", "_enqueue_command", "_token_account", "_expire_due"]
OPEN_POLICIES = {("subscription_plans", "plans_read"), ("platform_flags", "platform_flags_select")}   # catalog / switches, not customer data


def rows(db, sql, *a):
    with db.cursor() as cur:
        cur.execute(sql, a); return cur.fetchall()


def test_every_public_table_has_rls(db):
    assert rows(db, "select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and relkind='r' and not relrowsecurity") == []


def test_security_definer_functions_pin_search_path(db):
    assert rows(db, """select proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and prosecdef
                       and (proconfig is null or not exists (select 1 from unnest(proconfig) x where x like 'search_path=%%'))""") == []


def test_anon_cannot_execute_any_public_function(db):
    assert rows(db, "select proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and has_function_privilege('anon', p.oid, 'execute')") == []


def test_service_only_functions_not_callable_by_users(db):
    for fn in SERVICE_ONLY:
        r = rows(db, "select bool_or(has_function_privilege('authenticated', p.oid, 'execute')) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and proname=%s", fn)
        assert r[0][0] is False, fn


def test_no_unreviewed_open_policies(db):
    r = rows(db, "select tablename, policyname from pg_policies where schemaname='public' and (qual='true' or qual like '%%IS NOT NULL%%' or with_check='true')")
    assert set(r) <= OPEN_POLICIES, r


def test_no_plaintext_secret_columns(db):
    r = rows(db, """select table_name, column_name from information_schema.columns where table_schema='public'
                    and column_name ~* '(password|passwd|secret|api_key|private_key|^token$)'""")
    assert r == []


def test_anon_reads_only_the_plan_catalog(db):
    r = rows(db, "select distinct table_name from information_schema.role_table_grants where grantee='anon' and table_schema='public'")
    assert [x[0] for x in r] == ["subscription_plans"]


def test_live_trading_never_flagged_on_in_db(db):
    assert rows(db, "select key from platform_flags where key ilike '%%live%%' and enabled") == []
