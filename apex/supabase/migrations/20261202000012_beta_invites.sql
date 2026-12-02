-- Private beta: invite-only sign-up enforced IN THE DATABASE (cannot be bypassed by calling the Supabase Auth API directly).
--
-- * Flag `beta_invite_only` (platform_flags, default OFF). Owner turns it on with owner_set_flag('beta_invite_only', true).
-- * While ON, a BEFORE INSERT trigger on auth.users rejects every new user unless raw_user_meta_data.invite_code
--   matches an active invite (hash compare; one use is consumed). This applies to the public sign-up endpoint AND to
--   users created from the dashboard / Auth admin API (create an invite and pass it as user_metadata.invite_code) —
--   GoTrue sets app_metadata only after the insert, so there is no safe "admin bypass" field.
--   The invite code is removed from the stored metadata. Rejection = GoTrue "Database error saving new user" → no account.
-- * Invites are stored as SHA-256 hashes only. Admin (aal2) creates/revokes them via RPC.
-- Rollback: drop trigger apex_beta_invite_gate on auth.users; drop the functions and table below; delete the flag row.

insert into public.platform_flags (key, enabled) values ('beta_invite_only', false) on conflict (key) do nothing;

create table if not exists public.beta_invites (
  id          uuid primary key default gen_random_uuid(),
  code_hash   text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  label       text check (char_length(label) <= 80),
  max_uses    int  not null default 1 check (max_uses between 1 and 1000),
  uses        int  not null default 0 check (uses >= 0),
  expires_at  timestamptz,
  revoked_at  timestamptz,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);
alter table public.beta_invites enable row level security;
revoke all on public.beta_invites from anon, authenticated;
grant all on public.beta_invites to service_role;
drop policy if exists beta_invites_admin_read on public.beta_invites;
create policy beta_invites_admin_read on public.beta_invites for select to authenticated using ((select public.is_admin()));
grant select (id, label, max_uses, uses, expires_at, revoked_at, created_at) on public.beta_invites to authenticated;

create or replace function public._invite_hash(_code text)
returns text language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(upper(btrim(_code)), 'UTF8')), 'hex');
$$;

create or replace function public.apex_beta_invite_gate()
returns trigger language plpgsql security definer set search_path = '' as $$
declare _code text; _inv uuid;
begin
  _code := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'invite_code', '')), '');
  new.raw_user_meta_data := coalesce(new.raw_user_meta_data, '{}'::jsonb) - 'invite_code';   -- never store the code
  if not public.flag_enabled('beta_invite_only') then return new; end if;
  if _code is null then raise exception 'invite_required' using errcode = '42501'; end if;
  update public.beta_invites set uses = uses + 1
   where code_hash = public._invite_hash(_code) and revoked_at is null and uses < max_uses
     and (expires_at is null or expires_at > now())
  returning id into _inv;
  if _inv is null then raise exception 'invite_invalid' using errcode = '42501'; end if;
  new.raw_app_meta_data := coalesce(new.raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('beta_invite', _inv::text);
  return new;
end $$;

drop trigger if exists apex_beta_invite_gate on auth.users;
create trigger apex_beta_invite_gate before insert on auth.users
  for each row execute function public.apex_beta_invite_gate();

-- GoTrue rewrites user_metadata right after the insert (adds sub/email): strip the code on every update too.
create or replace function public.apex_strip_invite_code()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.raw_user_meta_data ? 'invite_code' then new.raw_user_meta_data := new.raw_user_meta_data - 'invite_code'; end if;
  return new;
end $$;
drop trigger if exists apex_strip_invite_code on auth.users;
create trigger apex_strip_invite_code before update of raw_user_meta_data on auth.users
  for each row execute function public.apex_strip_invite_code();

-- Admin (aal2) creates an invite. The plain code is returned ONCE by the caller who chose it; only the hash is stored.
create or replace function public.admin_create_invite(_code text, _label text default null, _max_uses int default 1, _expires_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare _id uuid;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(_code, ''))) < 10 then raise exception 'invite code must be at least 10 characters' using errcode = '22023'; end if;
  insert into public.beta_invites (code_hash, label, max_uses, expires_at, created_by)
  values (public._invite_hash(_code), _label, _max_uses, _expires_at, auth.uid()) returning id into _id;
  perform public.write_audit(auth.uid(), 'beta_invite.created', 'beta_invite', _id::text, jsonb_build_object('max_uses', _max_uses));
  return _id;
end $$;

create or replace function public.admin_revoke_invite(_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.beta_invites set revoked_at = now() where id = _id and revoked_at is null;
  perform public.write_audit(auth.uid(), 'beta_invite.revoked', 'beta_invite', _id::text, '{}'::jsonb);
end $$;

revoke execute on function public._invite_hash(text), public.apex_beta_invite_gate(), public.apex_strip_invite_code() from public, anon, authenticated;
revoke execute on function public.admin_create_invite(text, text, int, timestamptz), public.admin_revoke_invite(uuid) from public, anon;
grant execute on function public.admin_create_invite(text, text, int, timestamptz), public.admin_revoke_invite(uuid) to authenticated;
