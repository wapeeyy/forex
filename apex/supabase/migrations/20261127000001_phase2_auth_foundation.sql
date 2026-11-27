-- =====================================================================
-- APEX Phase 2 — Authentication & Database foundation
-- Target: Supabase Postgres 15+. Apply with `supabase db push` or psql.
-- Idempotent where practical (IF NOT EXISTS / CREATE OR REPLACE / DROP POLICY IF EXISTS).
-- Rollback guidance: supabase/ROLLBACK-phase2.md (destructive — never run on prod without backup).
--
-- Security model
--   * Every table has RLS enabled. No `USING (true)` policies.
--   * Customers reach only their own rows (auth.uid()).
--   * Privileged columns are protected by COLUMN-LEVEL GRANTS (not just policies):
--     customers physically cannot UPDATE role/status/subscription columns.
--   * Role and status changes go through SECURITY DEFINER functions that
--     re-check the caller's role server-side and write an audit log.
--   * audit_logs is append-only for everyone, including service_role.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------
do $$ begin
  create type public.app_role as enum ('owner', 'admin', 'customer');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.account_status as enum ('PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'DISABLED');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.subscription_status as enum ('TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELED', 'EXPIRED');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.broker_connection_status as enum ('NOT_CONNECTED', 'PENDING', 'CONNECTED', 'DISCONNECTED', 'ERROR');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- Shared trigger: updated_at
-- ---------------------------------------------------------------------
create or replace function public.tg_set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id               uuid primary key references auth.users (id) on delete cascade,
  full_name        text not null default '' check (char_length(full_name) <= 120),
  display_name     text check (display_name is null or char_length(display_name) between 1 and 40),
  avatar_url       text check (avatar_url is null or (avatar_url ~ '^https://' and char_length(avatar_url) <= 500)),
  phone_number     text check (phone_number is null or phone_number ~ '^\+[1-9][0-9]{6,14}$'),
  country          text check (country is null or country ~ '^[A-Z]{2}$'),
  timezone         text not null default 'Asia/Kuala_Lumpur' check (char_length(timezone) between 1 and 64),
  account_status   public.account_status not null default 'PENDING_VERIFICATION',
  email_verified_at timestamptz,
  status_reason    text check (status_reason is null or char_length(status_reason) <= 500),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists profiles_account_status_idx on public.profiles (account_status);

create table if not exists public.user_roles (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        public.app_role not null,
  granted_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint user_roles_user_role_key unique (user_id, role)
);
create index if not exists user_roles_user_id_idx on public.user_roles (user_id);
-- Exactly one platform owner may exist.
create unique index if not exists user_roles_single_owner_idx on public.user_roles (role) where role = 'owner';

create table if not exists public.subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  plan_name   text not null check (plan_name in ('standard', 'ib_partner')),
  status      public.subscription_status not null,
  starts_at   timestamptz not null default now(),
  expires_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint subscriptions_period_check check (expires_at is null or expires_at > starts_at)
);
create index if not exists subscriptions_user_id_idx on public.subscriptions (user_id);
create index if not exists subscriptions_expires_at_idx on public.subscriptions (expires_at) where status in ('ACTIVE', 'TRIALING');
-- At most one live subscription per user.
create unique index if not exists subscriptions_one_live_idx on public.subscriptions (user_id) where status in ('ACTIVE', 'TRIALING', 'PAST_DUE');

-- Broker account METADATA only. There is deliberately no password / credential column.
create table if not exists public.broker_accounts (
  id                        uuid primary key default gen_random_uuid(),
  user_id                   uuid not null references auth.users (id) on delete cascade,
  broker_name               text not null check (char_length(broker_name) between 2 and 60),
  account_label             text not null check (char_length(account_label) between 1 and 40),
  account_number_reference  text not null check (account_number_reference ~ '^[0-9]{4,16}$'),
  account_type              text not null check (account_type in ('DEMO', 'LIVE')),
  server_name               text not null check (char_length(server_name) between 2 and 80 and server_name ~ '^[A-Za-z0-9 ._()-]+$'),
  platform                  text not null default 'MT5' check (platform in ('MT5')),
  connection_status         public.broker_connection_status not null default 'NOT_CONNECTED',
  last_connection_at        timestamptz,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  constraint broker_accounts_unique_login unique (user_id, platform, server_name, account_number_reference)
);
create index if not exists broker_accounts_user_id_idx on public.broker_accounts (user_id);

create table if not exists public.audit_logs (
  id             bigint generated always as identity primary key,
  actor_user_id  uuid references auth.users (id) on delete set null,
  action         text not null check (action ~ '^[a-z_]+\.[a-z_]+$'),
  resource_type  text not null check (char_length(resource_type) between 1 and 60),
  resource_id    text,
  metadata       jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now()
);
create index if not exists audit_logs_actor_idx on public.audit_logs (actor_user_id, created_at desc);
create index if not exists audit_logs_resource_idx on public.audit_logs (resource_type, resource_id);
create index if not exists audit_logs_created_idx on public.audit_logs (created_at desc);

create table if not exists public.notifications (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users (id) on delete cascade,
  title              text not null check (char_length(title) between 1 and 120),
  message            text not null check (char_length(message) between 1 and 2000),
  notification_type  text not null check (notification_type in ('SYSTEM', 'SECURITY', 'ACCOUNT', 'SUBSCRIPTION', 'EA', 'TRADE', 'RISK')),
  is_read            boolean not null default false,
  read_at            timestamptz,
  created_at         timestamptz not null default now()
);
create index if not exists notifications_user_unread_idx on public.notifications (user_id, is_read, created_at desc);

create table if not exists public.risk_profiles (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  profile_name   text not null check (char_length(profile_name) between 1 and 40),
  risk_settings  jsonb not null default '{}'::jsonb check (jsonb_typeof(risk_settings) = 'object'),
  admin_limits   jsonb not null default '{}'::jsonb check (jsonb_typeof(admin_limits) = 'object'),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint risk_profiles_user_name_key unique (user_id, profile_name)
);
create index if not exists risk_profiles_user_id_idx on public.risk_profiles (user_id);

-- updated_at triggers
do $$ declare t text; begin
  foreach t in array array['profiles','user_roles','subscriptions','broker_accounts','risk_profiles'] loop
    execute format('drop trigger if exists set_updated_at on public.%I', t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.tg_set_updated_at()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Authorization helpers (SECURITY DEFINER, fixed search_path).
-- They read user_roles/profiles bypassing RLS so policies don't recurse.
-- ---------------------------------------------------------------------
create or replace function public.has_role(_user uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_roles r where r.user_id = _user and r.role = _role);
$$;

create or replace function public.is_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_role(auth.uid(), 'owner');
$$;

create or replace function public.is_admin()   -- admin OR owner
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role in ('admin', 'owner'));
$$;

create or replace function public.current_account_status()
returns public.account_status language sql stable security definer set search_path = '' as $$
  select p.account_status from public.profiles p where p.id = auth.uid();
$$;

create or replace function public.is_active_account()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.current_account_status() = 'ACTIVE', false);
$$;

-- Internal audit writer (not executable by API roles).
create or replace function public.write_audit(_actor uuid, _action text, _type text, _id text, _meta jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_logs (actor_user_id, action, resource_type, resource_id, metadata)
  values (_actor, _action, _type, _id, coalesce(_meta, '{}'::jsonb));
$$;

-- ---------------------------------------------------------------------
-- New-user bootstrap: profile + customer role, atomically with auth.users.
-- If this fails the signup itself fails (no orphan users without profiles).
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  _name text := left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 120);
begin
  insert into public.profiles (id, full_name, account_status, email_verified_at)
  values (
    new.id, _name,
    case when new.email_confirmed_at is not null then 'ACTIVE'::public.account_status else 'PENDING_VERIFICATION'::public.account_status end,
    new.email_confirmed_at
  )
  on conflict (id) do nothing;

  insert into public.user_roles (user_id, role) values (new.id, 'customer')
  on conflict (user_id, role) do nothing;

  perform public.write_audit(new.id, 'user.registered', 'user', new.id::text, '{}'::jsonb);
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Email confirmed -> PENDING_VERIFICATION becomes ACTIVE (never un-suspends).
create or replace function public.handle_user_email_confirmed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email_confirmed_at is not null and old.email_confirmed_at is null then
    update public.profiles
       set email_verified_at = new.email_confirmed_at,
           account_status = case when account_status = 'PENDING_VERIFICATION' then 'ACTIVE' else account_status end
     where id = new.id;
    perform public.write_audit(new.id, 'user.email_verified', 'user', new.id::text, '{}'::jsonb);
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_email_confirmed on auth.users;
create trigger on_auth_user_email_confirmed after update of email_confirmed_at on auth.users
  for each row execute function public.handle_user_email_confirmed();

-- ---------------------------------------------------------------------
-- Guards
-- ---------------------------------------------------------------------
-- audit_logs: append-only for everyone.
create or replace function public.tg_audit_logs_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- Single permitted change: the FK `on delete set null` when an actor's auth user is deleted.
  if tg_op = 'UPDATE' and old.actor_user_id is not null and new.actor_user_id is null
     and new.action = old.action and new.resource_type = old.resource_type
     and new.resource_id is not distinct from old.resource_id
     and new.metadata = old.metadata and new.created_at = old.created_at
     and not exists (select 1 from auth.users u where u.id = old.actor_user_id) then
    return new;
  end if;
  raise exception 'audit_logs is append-only' using errcode = '42501';
end $$;
drop trigger if exists audit_logs_no_update on public.audit_logs;
create trigger audit_logs_no_update before update or delete on public.audit_logs
  for each row execute function public.tg_audit_logs_immutable();
drop trigger if exists audit_logs_no_truncate on public.audit_logs;
create trigger audit_logs_no_truncate before truncate on public.audit_logs
  for each statement execute function public.tg_audit_logs_immutable();

-- risk_profiles: customers may not touch admin_limits and may not exceed them.
-- SECURITY INVOKER on purpose: current_user must be the caller's role (anon/authenticated/service_role).
create or replace function public.tg_risk_profiles_guard()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare k text; lim jsonb; val jsonb; is_priv boolean;
begin
  is_priv := current_user not in ('authenticated', 'anon') or public.is_admin();
  if not is_priv then
    if tg_op = 'INSERT' and new.admin_limits <> '{}'::jsonb then
      raise exception 'admin_limits can only be set by an administrator' using errcode = '42501';
    elsif tg_op = 'UPDATE' and new.admin_limits is distinct from old.admin_limits then
      raise exception 'admin_limits can only be changed by an administrator' using errcode = '42501';
    end if;
  end if;
  -- Numeric limits are ceilings: risk_settings.<k> must be <= admin_limits.<k>.
  for k, lim in select * from jsonb_each(new.admin_limits) loop
    val := new.risk_settings -> k;
    if jsonb_typeof(lim) = 'number' and val is not null then
      if jsonb_typeof(val) <> 'number' or (val::text)::numeric > (lim::text)::numeric then
        raise exception 'risk setting % exceeds administrator limit %', k, lim using errcode = '23514';
      end if;
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists risk_profiles_guard on public.risk_profiles;
create trigger risk_profiles_guard before insert or update on public.risk_profiles
  for each row execute function public.tg_risk_profiles_guard();

-- notifications: keep read_at consistent with is_read.
create or replace function public.tg_notifications_read_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.is_read and not old.is_read then new.read_at := now(); end if;
  if not new.is_read then new.read_at := null; end if;
  return new;
end $$;
drop trigger if exists notifications_read_at on public.notifications;
create trigger notifications_read_at before update on public.notifications
  for each row execute function public.tg_notifications_read_at();

-- broker_accounts: audit create / delete.
create or replace function public.tg_broker_accounts_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform public.write_audit(auth.uid(), 'broker_account.created', 'broker_account', new.id::text,
      jsonb_build_object('broker', new.broker_name, 'server', new.server_name, 'type', new.account_type));
    return new;
  else
    perform public.write_audit(auth.uid(), 'broker_account.deleted', 'broker_account', old.id::text,
      jsonb_build_object('owner', old.user_id));
    return old;
  end if;
end $$;
drop trigger if exists broker_accounts_audit on public.broker_accounts;
create trigger broker_accounts_audit after insert or delete on public.broker_accounts
  for each row execute function public.tg_broker_accounts_audit();

-- ---------------------------------------------------------------------
-- Privileged operations (role re-checked inside, audited)
-- ---------------------------------------------------------------------
-- Admin/owner sets a user's account status. DISABLED also bans the auth user.
create or replace function public.admin_set_account_status(_user uuid, _status public.account_status, _reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare _old public.account_status;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if _user = auth.uid() then
    raise exception 'cannot change your own account status' using errcode = '42501';
  end if;
  if public.has_role(_user, 'owner') then
    raise exception 'the owner account status cannot be changed' using errcode = '42501';
  end if;
  if public.has_role(_user, 'admin') and not public.is_owner() then
    raise exception 'only the owner can change an administrator''s status' using errcode = '42501';
  end if;
  if _status = 'PENDING_VERIFICATION' then
    raise exception 'PENDING_VERIFICATION is set by the verification flow only' using errcode = '22023';
  end if;

  select account_status into _old from public.profiles where id = _user for update;
  if not found then raise exception 'user not found' using errcode = 'P0002'; end if;

  update public.profiles set account_status = _status, status_reason = left(_reason, 500) where id = _user;
  update auth.users set banned_until = case when _status = 'DISABLED' then '2999-12-31 00:00:00+00'::timestamptz else null end where id = _user;
  if _status = 'DISABLED' then
    delete from auth.refresh_tokens where user_id = _user::text;
    delete from auth.sessions where user_id = _user;
  end if;

  perform public.write_audit(auth.uid(), 'user.status_changed', 'user', _user::text,
    jsonb_build_object('from', _old, 'to', _status, 'reason', _reason));
end $$;

-- Owner grants/revokes the ADMIN role. The OWNER role is never grantable through the API.
create or replace function public.owner_set_admin(_user uuid, _grant boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then
    raise exception 'only the owner can manage administrators' using errcode = '42501';
  end if;
  if _user = auth.uid() then
    raise exception 'cannot change your own roles' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = _user) then
    raise exception 'user not found' using errcode = 'P0002';
  end if;
  if _grant then
    insert into public.user_roles (user_id, role, granted_by) values (_user, 'admin', auth.uid())
    on conflict (user_id, role) do nothing;
    perform public.write_audit(auth.uid(), 'role.granted', 'user', _user::text, '{"role":"admin"}');
  else
    delete from public.user_roles where user_id = _user and role = 'admin';
    perform public.write_audit(auth.uid(), 'role.revoked', 'user', _user::text, '{"role":"admin"}');
  end if;
end $$;

-- One-time owner bootstrap. Only callable by the database operator (SQL editor / psql), never by API roles.
create or replace function public.bootstrap_owner(_email text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare _uid uuid;
begin
  if exists (select 1 from public.user_roles where role = 'owner') then
    raise exception 'an owner already exists';
  end if;
  select id into _uid from auth.users where lower(email) = lower(_email);
  if _uid is null then raise exception 'no auth user with that email — register first'; end if;
  insert into public.user_roles (user_id, role) values (_uid, 'owner');
  perform public.write_audit(null, 'role.owner_bootstrapped', 'user', _uid::text, '{}'::jsonb);
  return _uid;
end $$;

-- ---------------------------------------------------------------------
-- Privileges: start from nothing, grant the minimum.
-- ---------------------------------------------------------------------
revoke all on public.profiles, public.user_roles, public.subscriptions, public.broker_accounts,
              public.audit_logs, public.notifications, public.risk_profiles from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (full_name, display_name, avatar_url, phone_number, country, timezone) on public.profiles to authenticated;

grant select on public.user_roles to authenticated;
grant select on public.subscriptions to authenticated;

grant select, delete on public.broker_accounts to authenticated;
grant insert (user_id, broker_name, account_label, account_number_reference, account_type, server_name, platform)
  on public.broker_accounts to authenticated;
grant update (broker_name, account_label, account_type, server_name) on public.broker_accounts to authenticated;

grant select on public.audit_logs to authenticated;

grant select on public.notifications to authenticated;
grant update (is_read) on public.notifications to authenticated;

grant select, delete on public.risk_profiles to authenticated;
grant insert (user_id, profile_name, risk_settings, admin_limits) on public.risk_profiles to authenticated;
grant update (profile_name, risk_settings, admin_limits) on public.risk_profiles to authenticated;

grant all on public.profiles, public.user_roles, public.subscriptions, public.broker_accounts,
             public.notifications, public.risk_profiles to service_role;
grant select, insert on public.audit_logs to service_role;

-- Functions: lock down, then expose only what API roles need.
revoke execute on function public.write_audit(uuid, text, text, text, jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.bootstrap_owner(text) from public, anon, authenticated, service_role;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.handle_user_email_confirmed() from public, anon, authenticated;
revoke execute on function public.admin_set_account_status(uuid, public.account_status, text) from public, anon;
revoke execute on function public.owner_set_admin(uuid, boolean) from public, anon;
grant execute on function public.admin_set_account_status(uuid, public.account_status, text) to authenticated;
grant execute on function public.owner_set_admin(uuid, boolean) to authenticated;
revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
grant execute on function public.has_role(uuid, public.app_role), public.is_admin(), public.is_owner(),
                         public.current_account_status(), public.is_active_account() to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.profiles        enable row level security;
alter table public.user_roles      enable row level security;
alter table public.subscriptions   enable row level security;
alter table public.broker_accounts enable row level security;
alter table public.audit_logs      enable row level security;
alter table public.notifications   enable row level security;
alter table public.risk_profiles   enable row level security;

-- profiles
drop policy if exists profiles_select_own_or_admin on public.profiles;
create policy profiles_select_own_or_admin on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid()) and (select public.current_account_status()) <> 'DISABLED')
  with check (id = (select auth.uid()));

-- user_roles (read-only to API users; writes via owner_set_admin / bootstrap_owner)
drop policy if exists user_roles_select_own_or_admin on public.user_roles;
create policy user_roles_select_own_or_admin on public.user_roles for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

-- subscriptions (read-only to API users; written by billing backend with service_role)
drop policy if exists subscriptions_select_own_or_admin on public.subscriptions;
create policy subscriptions_select_own_or_admin on public.subscriptions for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

-- broker_accounts
drop policy if exists broker_accounts_select_own_or_admin on public.broker_accounts;
create policy broker_accounts_select_own_or_admin on public.broker_accounts for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists broker_accounts_insert_own_active on public.broker_accounts;
create policy broker_accounts_insert_own_active on public.broker_accounts for insert to authenticated
  with check (user_id = (select auth.uid()) and (select public.is_active_account()));
drop policy if exists broker_accounts_update_own_active on public.broker_accounts;
create policy broker_accounts_update_own_active on public.broker_accounts for update to authenticated
  using (user_id = (select auth.uid()) and (select public.is_active_account()))
  with check (user_id = (select auth.uid()));
drop policy if exists broker_accounts_delete_own on public.broker_accounts;
create policy broker_accounts_delete_own on public.broker_accounts for delete to authenticated
  using (user_id = (select auth.uid()) and (select public.current_account_status()) in ('ACTIVE', 'SUSPENDED'));

-- audit_logs (admins read; nobody writes through the API)
drop policy if exists audit_logs_select_admin on public.audit_logs;
create policy audit_logs_select_admin on public.audit_logs for select to authenticated
  using ((select public.is_admin()));

-- notifications
drop policy if exists notifications_select_own on public.notifications;
create policy notifications_select_own on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists notifications_update_own on public.notifications;
create policy notifications_update_own on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- risk_profiles
drop policy if exists risk_profiles_select_own_or_admin on public.risk_profiles;
create policy risk_profiles_select_own_or_admin on public.risk_profiles for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists risk_profiles_insert_own on public.risk_profiles;
create policy risk_profiles_insert_own on public.risk_profiles for insert to authenticated
  with check (user_id = (select auth.uid()) and (select public.is_active_account()));
drop policy if exists risk_profiles_update_own_or_admin on public.risk_profiles;
create policy risk_profiles_update_own_or_admin on public.risk_profiles for update to authenticated
  using ((user_id = (select auth.uid()) and (select public.is_active_account())) or (select public.is_admin()))
  with check (user_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists risk_profiles_delete_own on public.risk_profiles;
create policy risk_profiles_delete_own on public.risk_profiles for delete to authenticated
  using (user_id = (select auth.uid()) and (select public.is_active_account()));

commit;
