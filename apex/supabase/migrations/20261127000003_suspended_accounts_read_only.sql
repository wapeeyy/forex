-- =====================================================================
-- APEX Phase 2 — Security correction: SUSPENDED accounts are read-only.
--
-- 20261127000001 allowed two writes for non-ACTIVE accounts:
--   * profiles_update_own        : blocked only DISABLED  → SUSPENDED could edit their profile
--   * broker_accounts_delete_own : allowed SUSPENDED      → SUSPENDED could delete broker accounts
-- Both now require an ACTIVE account (same helper the INSERT/UPDATE policies already use).
--
-- Only these two policies change. SELECT policies are untouched, so SUSPENDED users keep
-- read access to their own data. Admin/owner paths are unaffected: they use SECURITY DEFINER
-- functions (admin_set_account_status, owner_set_admin), not these policies.
-- Idempotent: safe to re-run.
-- =====================================================================
begin;

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid()) and (select public.is_active_account()))
  with check (id = (select auth.uid()) and (select public.is_active_account()));

drop policy if exists broker_accounts_delete_own on public.broker_accounts;
create policy broker_accounts_delete_own on public.broker_accounts for delete to authenticated
  using (user_id = (select auth.uid()) and (select public.is_active_account()));

commit;
