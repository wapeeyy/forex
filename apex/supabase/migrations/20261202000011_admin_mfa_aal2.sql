-- Admin / owner privileges require a two-factor (TOTP) session.
--
-- Supabase Auth puts "aal" in every access token: aal1 = password only, aal2 = password + verified TOTP.
-- is_admin()/is_owner() are the single source of admin power for every RLS policy and admin RPC, so
-- gating them here closes the direct-PostgREST path too (the web app and API also check, for good UX).
-- An admin with an aal1 session is treated like a normal customer (fail closed). No table changes.
--
-- Rollback: re-run the two function bodies from 20261127000001_phase2_auth_foundation.sql.

create or replace function public.session_is_mfa()
returns boolean language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal', 'aal1') = 'aal2';
$$;

create or replace function public.is_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.session_is_mfa() and public.has_role(auth.uid(), 'owner');
$$;

create or replace function public.is_admin()   -- admin OR owner, MFA (aal2) session only
returns boolean language sql stable security definer set search_path = '' as $$
  select public.session_is_mfa()
     and exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role in ('admin', 'owner'));
$$;

revoke execute on function public.session_is_mfa() from public, anon;
grant execute on function public.session_is_mfa() to authenticated, service_role;
