# Rollback notes per migration (DEVELOPMENT ONLY — destructive; take a backup first)

Roll back in reverse order. Phase 2: see `ROLLBACK-phase2.md`.

| Migration | Rollback |
|---|---|
| 000009 phase10 hardening | `drop function bridge_account_for_token(text);` (re-granting EXECUTE to anon is **not** recommended) |
| 000008 phase9 subscriptions | `drop table billing_transactions, payment_events, ib_verifications cascade; alter table subscriptions drop constraint subscriptions_plan_fk; drop table subscription_plans; drop function apply_payment_event, expire_subscriptions, live_subscription, has_feature, require_feature, owner_set_plan, submit_ib_verification, admin_review_ib, is_ib_verified;` then re-apply 000004/000005 to restore the previous `create_bridge_token`/`request_ea_command`. |
| 000007 phase8 workers | `drop table worker_assignments, execution_workers cascade; drop function admin_create_worker, admin_set_worker_status, admin_assign_account, admin_unassign_account, worker_heartbeat;` |
| 000006 phase7 risk | `drop table risk_evaluations; alter table risk_profiles drop column broker_account_id; drop function customer_set_risk_settings, admin_set_risk_limits, record_risk_evaluation, effective_risk_limits, validate_risk_settings, risk_bounds; drop trigger risk_profiles_audit on risk_profiles;` then re-apply 000001 guard. |
| 000005 phase6 commands | `drop table ea_commands, account_command_counters, platform_flags cascade; drop type ea_command_type, ea_command_status; alter table account_state drop column hook_active, drop column entries_allowed;` + drop its functions; re-apply 000004 `bridge_ingest`. |
| 000004 phase5 bridge | see `docs/PHASE-5-MT5-BRIDGE.md §5`. |
