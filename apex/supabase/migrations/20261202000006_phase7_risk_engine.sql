-- =====================================================================
-- APEX Phase 7 — Risk profiles per broker account + risk engine records
--
-- * risk_profiles gains broker_account_id (one profile per account).
-- * Standard keys with units and hard bounds (validate_risk_settings). Unknown keys, non-numbers,
--   negatives and out-of-range values are rejected — for customers AND admins.
-- * Customer values may never exceed admin ceilings (existing guard, now SECURITY INVOKER + validation).
-- * risk_evaluations: latest engine decision per account (ALLOW / BLOCK_NEW_ENTRIES / UNKNOWN).
--   UNKNOWN is used whenever data is missing or stale — never "zero risk".
-- * On a BLOCK decision the engine may enqueue ONE SAFE_STOP per account/day/reason (flag risk_auto_safe_stop).
--   SAFE_STOP only blocks new entries; it never closes positions. CLOSE_ALL is never issued automatically.
-- =====================================================================
begin;

alter table public.risk_profiles add column if not exists broker_account_id uuid references public.broker_accounts (id) on delete cascade;
create unique index if not exists risk_profiles_account_idx on public.risk_profiles (broker_account_id) where broker_account_id is not null;

insert into public.platform_flags (key, enabled) values ('risk_auto_safe_stop', true) on conflict (key) do nothing;

-- key → (min, max, integer?) ; units documented in docs/PHASE-7-RISK.md
create or replace function public.risk_bounds()
returns table (key text, min_value numeric, max_value numeric, is_int boolean)
language sql immutable set search_path = '' as $$
  values ('risk_per_trade_pct', 0.01, 10, false),
         ('max_daily_loss_pct', 0.1, 50, false),
         ('max_drawdown_pct', 0.5, 90, false),
         ('max_positions', 1, 500, true),
         ('max_lot', 0.01, 100, false),
         ('max_exposure_lots', 0.01, 1000, false);
$$;

create or replace function public.validate_risk_settings(_s jsonb)
returns void language plpgsql stable set search_path = '' as $$
declare k text; v jsonb; b record; n numeric;
begin
  if _s is null or jsonb_typeof(_s) <> 'object' then raise exception 'risk settings must be an object' using errcode = '22023'; end if;
  for k, v in select * from jsonb_each(_s) loop
    select * into b from public.risk_bounds() rb where rb.key = k;
    if not found then raise exception 'unknown risk setting %', k using errcode = '22023'; end if;
    if jsonb_typeof(v) <> 'number' then raise exception 'risk setting % must be a number', k using errcode = '22023'; end if;
    n := (v::text)::numeric;
    if n < b.min_value or n > b.max_value then
      raise exception 'risk setting % must be between % and %', k, b.min_value, b.max_value using errcode = '23514';
    end if;
    if b.is_int and n <> trunc(n) then raise exception 'risk setting % must be a whole number', k using errcode = '22023'; end if;
  end loop;
end $$;

-- Replace the Phase 2 guard: invoker rights, validation, ownership, audit of every change.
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
  if new.broker_account_id is not null and not exists
     (select 1 from public.broker_accounts b where b.id = new.broker_account_id and b.user_id = new.user_id) then
    raise exception 'broker account does not belong to this user' using errcode = '42501';
  end if;
  -- Phase 2 profiles may hold legacy free-form keys; only validate known-key profiles strictly.
  if new.broker_account_id is not null then
    perform public.validate_risk_settings(new.risk_settings);
    perform public.validate_risk_settings(new.admin_limits);
  end if;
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

create or replace function public.tg_risk_profiles_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.risk_settings = old.risk_settings and new.admin_limits = old.admin_limits then return new; end if;
  perform public.write_audit(auth.uid(), 'risk_profile.' || lower(tg_op), 'risk_profile', new.id::text,
    jsonb_build_object('account', new.broker_account_id,
      'before', case when tg_op = 'UPDATE' then jsonb_build_object('settings', old.risk_settings, 'limits', old.admin_limits) end,
      'after', jsonb_build_object('settings', new.risk_settings, 'limits', new.admin_limits)));
  return new;
end $$;
drop trigger if exists risk_profiles_audit on public.risk_profiles;
create trigger risk_profiles_audit after insert or update on public.risk_profiles
  for each row execute function public.tg_risk_profiles_audit();

-- Customer: set own settings for own ACTIVE account (upsert). Ceilings enforced by the guard.
create or replace function public.customer_set_risk_settings(_account uuid, _settings jsonb)
returns public.risk_profiles language plpgsql security invoker set search_path = '' as $$
declare _row public.risk_profiles;
begin
  if not exists (select 1 from public.broker_accounts where id = _account and user_id = auth.uid()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.risk_profiles set risk_settings = _settings where broker_account_id = _account returning * into _row;
  if not found then
    insert into public.risk_profiles (user_id, broker_account_id, profile_name, risk_settings)
    values (auth.uid(), _account, 'account:' || left(_account::text, 8), _settings) returning * into _row;
  end if;
  return _row;
end $$;

-- Admin/owner: set ceilings for any account (creates the profile if needed).
create or replace function public.admin_set_risk_limits(_account uuid, _limits jsonb)
returns public.risk_profiles language plpgsql security definer set search_path = '' as $$
declare _owner uuid; _row public.risk_profiles;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select user_id into _owner from public.broker_accounts where id = _account;
  if _owner is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform public.validate_risk_settings(_limits);
  update public.risk_profiles set admin_limits = _limits where broker_account_id = _account returning * into _row;
  if not found then
    insert into public.risk_profiles (user_id, broker_account_id, profile_name, admin_limits)
    values (_owner, _account, 'account:' || left(_account::text, 8), _limits) returning * into _row;
  end if;
  return _row;
end $$;

-- ---------------------------------------------------------------------
-- Engine records (written by the API with service_role)
-- ---------------------------------------------------------------------
create table if not exists public.risk_evaluations (
  broker_account_id uuid primary key references public.broker_accounts (id) on delete cascade,
  evaluated_at      timestamptz not null default now(),
  decision          text not null check (decision in ('ALLOW', 'BLOCK_NEW_ENTRIES', 'UNKNOWN')),
  reasons           jsonb not null default '[]'::jsonb check (jsonb_typeof(reasons) = 'array'),
  checks            jsonb not null default '[]'::jsonb check (jsonb_typeof(checks) = 'array'),
  data_received_at  timestamptz,
  safe_stop_command uuid references public.ea_commands (id) on delete set null
);

create or replace function public.record_risk_evaluation(_account uuid, _decision text, _reasons jsonb, _checks jsonb, _data_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _prev text; _cmd public.ea_commands; _key text; _cmd_id uuid;
begin
  select decision into _prev from public.risk_evaluations where broker_account_id = _account for update;
  if _decision = 'BLOCK_NEW_ENTRIES' and public.flag_enabled('risk_auto_safe_stop') then
    _key := 'risk:' || to_char(now() at time zone 'utc', 'YYYYMMDD') || ':' || left(md5(_reasons::text), 12);
    _cmd := public._enqueue_command(_account, null, 'risk_engine', 'SAFE_STOP', _key, jsonb_build_object('reasons', _reasons), 120);
    _cmd_id := _cmd.id;
  end if;
  insert into public.risk_evaluations (broker_account_id, evaluated_at, decision, reasons, checks, data_received_at, safe_stop_command)
  values (_account, now(), _decision, _reasons, _checks, _data_at, _cmd_id)
  on conflict (broker_account_id) do update set evaluated_at = now(), decision = excluded.decision, reasons = excluded.reasons,
    checks = excluded.checks, data_received_at = excluded.data_received_at,
    safe_stop_command = coalesce(excluded.safe_stop_command, public.risk_evaluations.safe_stop_command);
  if _prev is distinct from _decision then
    perform public.write_audit(null, 'risk_engine.decision', 'broker_account', _account::text,
      jsonb_build_object('from', _prev, 'to', _decision, 'reasons', _reasons, 'safe_stop_command', _cmd_id));
  end if;
  return jsonb_build_object('ok', true, 'safe_stop_command', _cmd_id);
end $$;

-- Effective limits for the bridge (lowest of customer setting and admin ceiling).
create or replace function public.effective_risk_limits(_account uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(b.key, v.val), '{}'::jsonb)
    from public.risk_bounds() b
    cross join lateral (
      select nullif(least(coalesce((rp.risk_settings ->> b.key)::numeric, 1e18), coalesce((rp.admin_limits ->> b.key)::numeric, 1e18)), 1e18) as val
        from public.risk_profiles rp where rp.broker_account_id = _account
    ) v
   where v.val is not null;
$$;

revoke all on public.risk_evaluations from anon, authenticated;
grant select on public.risk_evaluations to authenticated;
grant all on public.risk_evaluations to service_role;
grant insert (broker_account_id) on public.risk_profiles to authenticated;   -- ownership checked by the guard trigger

revoke execute on function public.customer_set_risk_settings(uuid, jsonb), public.admin_set_risk_limits(uuid, jsonb) from public, anon;
grant execute on function public.customer_set_risk_settings(uuid, jsonb), public.admin_set_risk_limits(uuid, jsonb) to authenticated;
revoke execute on function public.record_risk_evaluation(uuid, text, jsonb, jsonb, timestamptz), public.effective_risk_limits(uuid) from public, anon, authenticated;
grant execute on function public.record_risk_evaluation(uuid, text, jsonb, jsonb, timestamptz), public.effective_risk_limits(uuid) to service_role;
grant execute on function public.validate_risk_settings(jsonb), public.risk_bounds() to authenticated, service_role;

alter table public.risk_evaluations enable row level security;
drop policy if exists risk_evaluations_select_own on public.risk_evaluations;
create policy risk_evaluations_select_own on public.risk_evaluations for select to authenticated
  using (exists (select 1 from public.broker_accounts b where b.id = broker_account_id and b.user_id = (select auth.uid()))
         or (select public.is_admin()));

commit;
