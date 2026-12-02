-- =====================================================================
-- APEX Phase 9 — Subscriptions, entitlements, IB verification, payment events (MOCK provider only)
--
-- Owner decisions are NOT invented: plan prices/currency are NULL and plans are unavailable until the
-- owner sets them (owner_set_plan). No IB discount rate is stored — the IB plan has its own owner-set price.
-- * All subscription writes happen server-side (service_role functions). Customers can only read their own.
-- * Webhook events are idempotent (unique provider + event_id) and validated against the plan price.
-- * Entitlement enforcement is behind the owner flag `enforce_subscriptions` (default OFF).
-- =====================================================================
begin;

insert into public.platform_flags (key, enabled) values ('enforce_subscriptions', false) on conflict (key) do nothing;

create table if not exists public.subscription_plans (
  code          text primary key check (code in ('standard', 'ib_partner')),
  name          text not null,
  price_minor   bigint check (price_minor is null or price_minor between 0 and 100000000),
  currency      text check (currency is null or currency ~ '^[A-Z]{3}$'),
  interval      text not null default 'month' check (interval in ('month')),
  period_days   integer not null default 30 check (period_days between 1 and 366),
  requires_ib   boolean not null default false,
  features      jsonb not null default '{}'::jsonb check (jsonb_typeof(features) = 'object'),
  is_available  boolean not null default false,
  updated_by    uuid references auth.users (id) on delete set null,
  updated_at    timestamptz not null default now(),
  constraint plans_available_needs_price check (not is_available or (price_minor is not null and currency is not null))
);
-- Features follow the Phase 1 pricing copy (AUTO/INDICATOR/MANUAL, 1 MT5 account, EA control) — owner to confirm.
insert into public.subscription_plans (code, name, requires_ib, features) values
  ('standard', 'Standard', false, '{"bridge": true, "ea_commands": true, "max_broker_accounts": 1}'),
  ('ib_partner', 'IB Partner', true, '{"bridge": true, "ea_commands": true, "max_broker_accounts": 1}')
on conflict (code) do nothing;

do $$ begin
  alter table public.subscriptions add constraint subscriptions_plan_fk foreign key (plan_name) references public.subscription_plans (code);
exception when duplicate_object then null; end $$;

create table if not exists public.ib_verifications (
  id                       uuid primary key default gen_random_uuid(),
  user_id                  uuid not null references auth.users (id) on delete cascade,
  broker_name              text not null check (char_length(broker_name) between 2 and 60),
  account_number_reference text not null check (account_number_reference ~ '^[0-9]{4,16}$'),
  status                   text not null default 'PENDING' check (status in ('PENDING', 'VERIFIED', 'REJECTED')),
  submitted_at             timestamptz not null default now(),
  reviewed_by              uuid references auth.users (id) on delete set null,
  reviewed_at              timestamptz,
  review_note              text check (review_note is null or char_length(review_note) <= 300)
);
create unique index if not exists ib_one_pending_idx on public.ib_verifications (user_id) where status = 'PENDING';

create table if not exists public.payment_events (
  id              bigint generated always as identity primary key,
  provider        text not null check (provider in ('mock')),
  event_id        text not null check (char_length(event_id) between 6 and 120),
  event_type      text not null check (char_length(event_type) <= 60),
  payload_sha256  text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  received_at     timestamptz not null default now(),
  result          text not null check (result in ('PROCESSED', 'IGNORED', 'REJECTED')),
  detail          text check (detail is null or char_length(detail) <= 300),
  constraint payment_events_idem unique (provider, event_id)
);

create table if not exists public.billing_transactions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  subscription_id uuid references public.subscriptions (id) on delete set null,
  provider        text not null,
  provider_ref    text not null check (char_length(provider_ref) <= 120),
  plan_code       text not null references public.subscription_plans (code),
  amount_minor    bigint not null check (amount_minor >= 0),
  currency        text not null check (currency ~ '^[A-Z]{3}$'),
  status          text not null check (status in ('SUCCEEDED', 'FAILED')),
  occurred_at     timestamptz not null default now(),
  constraint billing_tx_unique unique (provider, provider_ref, status)
);
create index if not exists billing_tx_user_idx on public.billing_transactions (user_id, occurred_at desc);

-- Status-change audit for every subscription write.
create or replace function public.tg_subscriptions_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.status = old.status and new.expires_at is not distinct from old.expires_at and new.plan_name = old.plan_name then return new; end if;
  perform public.write_audit(auth.uid(), 'subscription.' || lower(tg_op), 'subscription', new.id::text, jsonb_build_object(
    'user', new.user_id, 'plan', new.plan_name, 'from', case when tg_op = 'UPDATE' then old.status end, 'to', new.status,
    'expires_at', new.expires_at));
  return new;
end $$;
drop trigger if exists subscriptions_audit on public.subscriptions;
create trigger subscriptions_audit after insert or update on public.subscriptions
  for each row execute function public.tg_subscriptions_audit();

-- ---------------------------------------------------------------------
-- Entitlements
-- ---------------------------------------------------------------------
create or replace function public.live_subscription(_user uuid)
returns public.subscriptions language sql stable security definer set search_path = '' as $$
  select * from public.subscriptions
   where user_id = _user and status in ('ACTIVE', 'TRIALING', 'PAST_DUE')
     and starts_at <= now() and (expires_at is null or expires_at > now())
   order by expires_at desc nulls first limit 1;
$$;

create or replace function public.has_feature(_user uuid, _feature text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select (p.features -> _feature) = 'true'::jsonb or jsonb_typeof(p.features -> _feature) = 'number'
                     from public.subscription_plans p
                    where p.code = (public.live_subscription(_user)).plan_name), false);
$$;

-- Enforcement point used by user-facing privileged functions.
create or replace function public.require_feature(_feature text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if public.flag_enabled('enforce_subscriptions') and not public.has_feature(auth.uid(), _feature) then
    raise exception 'an active subscription with % is required', _feature using errcode = '42501';
  end if;
end $$;

-- Re-define request_ea_command and create_bridge_token with the entitlement check (otherwise identical).
create or replace function public.request_ea_command(_account uuid, _type public.ea_command_type, _idempotency_key text,
                                                    _confirm text default null, _ttl_sec int default 60)
returns public.ea_commands language plpgsql security definer set search_path = '' as $$
declare _acc public.broker_accounts%rowtype; _params jsonb := '{}'::jsonb;
begin
  select * into _acc from public.broker_accounts where id = _account;
  if not found or _acc.user_id <> auth.uid() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not public.is_active_account() then raise exception 'account restricted' using errcode = '42501'; end if;
  perform public.require_feature('ea_commands');
  if _type = 'CLOSE_ALL' then
    if not public.flag_enabled('position_commands') then
      raise exception 'position commands are not enabled by the platform owner' using errcode = '42501';
    end if;
    if _confirm is distinct from ('CLOSE ALL ' || _acc.account_number_reference) then
      raise exception 'typed confirmation does not match' using errcode = '22023';
    end if;
    _params := jsonb_build_object('scope', 'account', 'login', _acc.account_number_reference, 'magic', 888444);
  end if;
  return public._enqueue_command(_account, auth.uid(), 'user', _type, _idempotency_key, _params, _ttl_sec);
end $$;

create or replace function public.create_bridge_token(_account uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare _uid uuid := auth.uid(); _token text; _owner uuid;
begin
  select user_id into _owner from public.broker_accounts where id = _account;
  if _owner is null or _owner <> _uid then raise exception 'forbidden' using errcode = '42501'; end if;
  if not public.is_active_account() then raise exception 'account restricted' using errcode = '42501'; end if;
  perform public.require_feature('bridge');
  update public.bridge_tokens set revoked_at = now() where broker_account_id = _account and revoked_at is null;
  _token := 'apxb_' || encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.bridge_tokens (broker_account_id, user_id, token_hash, token_prefix)
  values (_account, _uid, encode(extensions.digest(_token, 'sha256'), 'hex'), left(_token, 12));
  perform public.write_audit(_uid, 'bridge_token.created', 'broker_account', _account::text, jsonb_build_object('prefix', left(_token, 12)));
  return _token;
end $$;

-- ---------------------------------------------------------------------
-- Owner / admin
-- ---------------------------------------------------------------------
create or replace function public.owner_set_plan(_code text, _price_minor bigint, _currency text, _available boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'only the owner can change plans' using errcode = '42501'; end if;
  update public.subscription_plans set price_minor = _price_minor, currency = upper(_currency), is_available = _available,
         updated_by = auth.uid(), updated_at = now() where code = _code;
  if not found then raise exception 'unknown plan' using errcode = '22023'; end if;
  perform public.write_audit(auth.uid(), 'plan.updated', 'subscription_plan', _code,
    jsonb_build_object('price_minor', _price_minor, 'currency', _currency, 'available', _available));
end $$;

create or replace function public.submit_ib_verification(_broker text, _account text)
returns public.ib_verifications language plpgsql security definer set search_path = '' as $$
declare _row public.ib_verifications;
begin
  if not public.is_active_account() then raise exception 'account restricted' using errcode = '42501'; end if;
  insert into public.ib_verifications (user_id, broker_name, account_number_reference) values (auth.uid(), _broker, _account) returning * into _row;
  perform public.write_audit(auth.uid(), 'ib.submitted', 'ib_verification', _row.id::text, jsonb_build_object('broker', _broker));
  return _row;
end $$;

create or replace function public.admin_review_ib(_id uuid, _approve boolean, _note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare _row public.ib_verifications;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into _row from public.ib_verifications where id = _id for update;
  if not found or _row.status <> 'PENDING' then raise exception 'not pending' using errcode = '22023'; end if;
  if _row.user_id = auth.uid() then raise exception 'cannot review your own IB request' using errcode = '42501'; end if;
  update public.ib_verifications set status = case when _approve then 'VERIFIED' else 'REJECTED' end,
         reviewed_by = auth.uid(), reviewed_at = now(), review_note = left(_note, 300) where id = _id;
  perform public.write_audit(auth.uid(), case when _approve then 'ib.verified' else 'ib.rejected' end, 'ib_verification', _id::text,
    jsonb_build_object('user', _row.user_id, 'note', _note));
end $$;

create or replace function public.is_ib_verified(_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ib_verifications where user_id = _user and status = 'VERIFIED');
$$;

-- ---------------------------------------------------------------------
-- Payment events (service_role, after the API verified the webhook signature)
-- ---------------------------------------------------------------------
create or replace function public.apply_payment_event(_provider text, _event_id text, _type text, _data jsonb, _sha text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _plan public.subscription_plans%rowtype; _user uuid := (_data ->> 'user_id')::uuid; _sub public.subscriptions%rowtype;
        _result text := 'PROCESSED'; _detail text; _amount bigint := (_data ->> 'amount_minor')::bigint; _ref text := _data ->> 'provider_ref';
begin
  begin
    insert into public.payment_events (provider, event_id, event_type, payload_sha256, result) values (_provider, _event_id, _type, _sha, 'PROCESSED');
  exception when unique_violation then
    return jsonb_build_object('ok', true, 'duplicate', true);          -- retry/replay of the same event: no effect
  end;

  if _type in ('payment.succeeded', 'payment.failed') then
    select * into _plan from public.subscription_plans where code = _data ->> 'plan_code';
    if not found or _user is null or not exists (select 1 from auth.users where id = _user) then
      _result := 'REJECTED'; _detail := 'unknown plan or user';
    elsif not _plan.is_available then
      _result := 'REJECTED'; _detail := 'plan not available (owner has not activated it)';
    elsif _amount is distinct from _plan.price_minor or (_data ->> 'currency') is distinct from _plan.currency then
      _result := 'REJECTED'; _detail := 'amount/currency does not match the plan';
    elsif _plan.requires_ib and not public.is_ib_verified(_user) then
      _result := 'REJECTED'; _detail := 'IB status not verified';
    end if;
  end if;

  if _result = 'PROCESSED' then
    select * into _sub from public.subscriptions where id = (public.live_subscription(_user)).id for update;
    if _type = 'payment.succeeded' then
      if _sub.id is null then
        insert into public.subscriptions (user_id, plan_name, status, starts_at, expires_at)
        values (_user, _plan.code, 'ACTIVE', now(), now() + make_interval(days => _plan.period_days)) returning * into _sub;
      else   -- renewal or recovery from PAST_DUE: extend from the later of now / current expiry
        update public.subscriptions set status = 'ACTIVE', plan_name = _plan.code,
               expires_at = greatest(coalesce(expires_at, now()), now()) + make_interval(days => _plan.period_days)
         where id = _sub.id returning * into _sub;
      end if;
      insert into public.billing_transactions (user_id, subscription_id, provider, provider_ref, plan_code, amount_minor, currency, status)
      values (_user, _sub.id, _provider, _ref, _plan.code, _amount, _plan.currency, 'SUCCEEDED') on conflict do nothing;
    elsif _type = 'payment.failed' then
      if _sub.id is not null and _sub.status = 'ACTIVE' then update public.subscriptions set status = 'PAST_DUE' where id = _sub.id; end if;
      insert into public.billing_transactions (user_id, subscription_id, provider, provider_ref, plan_code, amount_minor, currency, status)
      values (_user, _sub.id, _provider, _ref, _plan.code, _amount, _plan.currency, 'FAILED') on conflict do nothing;
    elsif _type = 'subscription.canceled' then
      if _sub.id is not null then update public.subscriptions set status = 'CANCELED', expires_at = coalesce(expires_at, now()) where id = _sub.id; end if;
    else
      _result := 'IGNORED'; _detail := 'unhandled event type';
    end if;
  end if;

  update public.payment_events set result = _result, detail = _detail where provider = _provider and event_id = _event_id;
  return jsonb_build_object('ok', _result <> 'REJECTED', 'result', _result, 'detail', _detail);
end $$;

-- Housekeeping: mark lapsed subscriptions EXPIRED (entitlements already ignore them by date).
create or replace function public.expire_subscriptions()
returns integer language sql security definer set search_path = '' as $$
  with x as (update public.subscriptions set status = 'EXPIRED'
              where status in ('ACTIVE', 'TRIALING', 'PAST_DUE', 'CANCELED') and expires_at is not null and expires_at <= now() returning 1)
  select count(*)::int from x;
$$;

-- ---------------------------------------------------------------------
-- Privileges + RLS
-- ---------------------------------------------------------------------
revoke all on public.subscription_plans, public.ib_verifications, public.payment_events, public.billing_transactions from anon, authenticated;
grant select on public.subscription_plans to authenticated, anon;
grant select on public.ib_verifications, public.billing_transactions to authenticated;
grant select on public.payment_events to authenticated;
grant all on public.subscription_plans, public.ib_verifications, public.payment_events, public.billing_transactions to service_role;

revoke execute on function public.owner_set_plan(text, bigint, text, boolean), public.submit_ib_verification(text, text),
  public.admin_review_ib(uuid, boolean, text), public.has_feature(uuid, text), public.is_ib_verified(uuid) from public, anon;
grant execute on function public.owner_set_plan(text, bigint, text, boolean), public.submit_ib_verification(text, text),
  public.admin_review_ib(uuid, boolean, text), public.has_feature(uuid, text), public.is_ib_verified(uuid) to authenticated;
revoke execute on function public.apply_payment_event(text, text, text, jsonb, text), public.expire_subscriptions(),
  public.live_subscription(uuid) from public, anon, authenticated;
grant execute on function public.apply_payment_event(text, text, text, jsonb, text), public.expire_subscriptions(),
  public.live_subscription(uuid) to service_role;

alter table public.subscription_plans enable row level security;
alter table public.ib_verifications enable row level security;
alter table public.payment_events enable row level security;
alter table public.billing_transactions enable row level security;
drop policy if exists plans_read on public.subscription_plans;
create policy plans_read on public.subscription_plans for select to anon, authenticated using (code is not null);
drop policy if exists ib_select_own on public.ib_verifications;
create policy ib_select_own on public.ib_verifications for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists billing_tx_select_own on public.billing_transactions;
create policy billing_tx_select_own on public.billing_transactions for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists payment_events_admin on public.payment_events;
create policy payment_events_admin on public.payment_events for select to authenticated using ((select public.is_admin()));

commit;
