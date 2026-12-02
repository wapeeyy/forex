-- =====================================================================
-- APEX Phase 10 — security hardening found by the audit
-- 1. Functions in public were executable by anon/PUBLIC through default privileges (harmless today, risky
--    for future functions). Revoke, and change the default for functions created later.
-- 2. Dedicated token→account lookup for agent endpoints that must not have side effects.
-- =====================================================================
begin;

revoke execute on all functions in schema public from public, anon;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon;

create or replace function public.bridge_account_for_token(_token_hash text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case
    when t.id is null then jsonb_build_object('ok', false, 'code', 'invalid_token')
    when p.account_status = 'DISABLED' then jsonb_build_object('ok', false, 'code', 'account_disabled')
    else jsonb_build_object('ok', true, 'account_id', t.broker_account_id) end
  from (select 1) x
  left join public.bridge_tokens t on t.token_hash = _token_hash and t.revoked_at is null
  left join public.broker_accounts b on b.id = t.broker_account_id
  left join public.profiles p on p.id = b.user_id;
$$;
revoke execute on function public.bridge_account_for_token(text) from public, anon, authenticated;
grant execute on function public.bridge_account_for_token(text) to service_role;

commit;
