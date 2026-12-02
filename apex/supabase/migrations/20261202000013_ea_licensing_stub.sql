-- EA licensing — server-side entitlement check (STUB, flag `ea_licensing` default OFF).
-- Design: docs/EA-LICENSING-DESIGN.md. No prices, no payments, no slot UI yet.
--
-- bridge_ea_license(token_hash, ea_id) is the ONLY decision point (service role, called by the API for the bridge).
--   flag OFF → {allowed: true, enforced: false}   (today: nothing changes for any EA)
--   flag ON  → allowed only if: bridge token valid AND account owner's subscription ACTIVE/TRIALING (not expired) AND
--              (BASE EA: included, max 3 distinct BASE EAs per user via account_ea_slots)
--              (ADDON EA: an unrevoked ea_entitlements row — written only by the payment webhook / owner)
--   The licence is tied to the broker account through its bridge token, so copying the .ex5 to another account gives nothing.
-- Rollback: drop function bridge_ea_license; drop tables account_ea_slots, ea_entitlements, ea_products; delete the flag row.

insert into public.platform_flags (key, enabled) values ('ea_licensing', false) on conflict (key) do nothing;

create table if not exists public.ea_products (
  id          text primary key check (id ~ '^[A-Z0-9_]{3,40}$'),          -- = APEX_EA_ID in the .mq5
  name        text not null check (char_length(name) between 1 and 80),
  tier        text not null check (tier in ('BASE', 'ADDON')),
  price_minor integer check (price_minor is null or price_minor >= 0),     -- NULL until the owner decides
  currency    text check (currency is null or currency ~ '^[A-Z]{3}$'),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.ea_entitlements (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  ea_id       text not null references public.ea_products (id),
  source      text not null check (source in ('PURCHASE', 'GRANT')),
  granted_at  timestamptz not null default now(),
  revoked_at  timestamptz,
  unique (user_id, ea_id)
);

create table if not exists public.account_ea_slots (
  broker_account_id uuid not null references public.broker_accounts (id) on delete cascade,
  ea_id             text not null references public.ea_products (id),
  assigned_at       timestamptz not null default now(),
  primary key (broker_account_id, ea_id)
);

-- The two EAs that exist today (BASE). Owner adjusts the catalogue later.
insert into public.ea_products (id, name, tier) values
  ('PAATIK_APEX_SCALP_16', 'Paatik Apex EA v1.6 (Super Scalp)', 'BASE'),
  ('PAATIK_APEX_TEMPLATE', 'APEX EA template (testing only)', 'BASE')
on conflict (id) do nothing;

alter table public.ea_products enable row level security;
alter table public.ea_entitlements enable row level security;
alter table public.account_ea_slots enable row level security;
revoke all on public.ea_products, public.ea_entitlements, public.account_ea_slots from anon, authenticated;
grant all on public.ea_products, public.ea_entitlements, public.account_ea_slots to service_role;
grant select on public.ea_products, public.ea_entitlements, public.account_ea_slots to authenticated;

drop policy if exists ea_products_read on public.ea_products;
create policy ea_products_read on public.ea_products for select to authenticated using (active or (select public.is_admin()));
drop policy if exists ea_entitlements_own on public.ea_entitlements;
create policy ea_entitlements_own on public.ea_entitlements for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists account_ea_slots_own on public.account_ea_slots;
create policy account_ea_slots_own on public.account_ea_slots for select to authenticated
  using (exists (select 1 from public.broker_accounts b where b.id = broker_account_id and b.user_id = (select auth.uid()))
         or (select public.is_admin()));

create or replace function public.bridge_ea_license(_token_hash text, _ea_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _acc uuid := public._token_account(_token_hash); _uid uuid; _p public.ea_products%rowtype;
        _sub_until timestamptz; _ok boolean := false; _base int;
begin
  if _acc is null then return jsonb_build_object('ok', false, 'code', 'invalid_token'); end if;
  if not public.flag_enabled('ea_licensing') then
    return jsonb_build_object('ok', true, 'allowed', true, 'enforced', false, 'valid_until', now() + interval '24 hours');
  end if;
  select user_id into _uid from public.broker_accounts where id = _acc;
  select * into _p from public.ea_products where id = _ea_id and active;
  if not found then return jsonb_build_object('ok', true, 'allowed', false, 'enforced', true, 'reason', 'unknown_ea'); end if;
  select min(coalesce(expires_at, 'infinity')) into _sub_until from public.subscriptions
   where user_id = _uid and status in ('ACTIVE', 'TRIALING') and (expires_at is null or expires_at > now());
  if _sub_until is null then
    return jsonb_build_object('ok', true, 'allowed', false, 'enforced', true, 'reason', 'no_active_subscription');
  end if;
  if _p.tier = 'BASE' then
    select count(distinct s.ea_id) into _base from public.account_ea_slots s
      join public.broker_accounts b on b.id = s.broker_account_id join public.ea_products e on e.id = s.ea_id
     where b.user_id = _uid and e.tier = 'BASE';
    _ok := _base <= 3 and exists (select 1 from public.account_ea_slots where broker_account_id = _acc and ea_id = _p.id);
  else
    _ok := exists (select 1 from public.ea_entitlements where user_id = _uid and ea_id = _p.id and revoked_at is null);
  end if;
  return jsonb_build_object('ok', true, 'allowed', _ok, 'enforced', true,
                            'reason', case when _ok then null when _p.tier = 'BASE' then 'no_base_slot' else 'not_entitled' end,
                            'valid_until', least(_sub_until, now() + interval '24 hours'));
end $$;

revoke execute on function public.bridge_ea_license(text, text) from public, anon, authenticated;
grant execute on function public.bridge_ea_license(text, text) to service_role;
