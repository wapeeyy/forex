# Rolling back Phase 2 (DESTRUCTIVE)

Only on a development database, or after a full backup. This deletes all profiles, roles, broker account metadata,
notifications, risk profiles, subscriptions and audit logs. Auth users themselves are kept.

```sql
begin;
drop trigger if exists on_auth_user_created on auth.users;
drop trigger if exists on_auth_user_email_confirmed on auth.users;
drop function if exists public.admin_list_users(text, int, int), public.admin_get_user(uuid);
drop table if exists public.risk_profiles, public.notifications, public.audit_logs,
  public.broker_accounts, public.subscriptions, public.user_roles, public.profiles cascade;
drop function if exists public.handle_new_user(), public.handle_user_email_confirmed(), public.tg_set_updated_at(),
  public.tg_audit_logs_immutable(), public.tg_risk_profiles_guard(), public.tg_notifications_read_at(),
  public.tg_broker_accounts_audit(), public.has_role(uuid, public.app_role), public.is_owner(), public.is_admin(),
  public.current_account_status(), public.is_active_account(), public.write_audit(uuid, text, text, text, jsonb),
  public.admin_set_account_status(uuid, public.account_status, text), public.owner_set_admin(uuid, boolean),
  public.bootstrap_owner(text);
drop type if exists public.app_role, public.account_status, public.subscription_status, public.broker_connection_status;
update auth.users set banned_until = null where banned_until > now() + interval '100 years';
commit;
```
