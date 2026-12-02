-- =====================================================================
-- PROPOSAL ONLY — NOT A MIGRATION. Do not copy into supabase/migrations without owner approval.
-- EA licensing: 3 base EAs included in an active subscription; extra EAs = one-time add-on purchase,
-- usable only while the subscription is active. Prices are owner decisions (RM40 is the owner's example).
-- =====================================================================

-- 1. Catalogue of EAs (code = small integer the MQL hook can store in a GlobalVariable)
create table public.ea_products (
  id          text primary key check (id ~ '^[A-Z0-9_]{3,40}$'),        -- = APEX_EA_ID in the .mq5
  code        integer not null unique check (code between 1 and 9999),
  name        text not null,
  tier        text not null check (tier in ('BASE', 'ADDON')),
  price_minor integer check (price_minor is null or price_minor >= 0),   -- NULL until the owner sets it
  currency    text check (currency is null or currency ~ '^[A-Z]{3}$'),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- 2. One-time add-on purchases (written only by the payment webhook / owner, never by the client)
create table public.ea_entitlements (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  ea_id         text not null references public.ea_products (id),
  source        text not null check (source in ('PURCHASE', 'GRANT')),
  payment_event uuid references public.payment_events (id),
  granted_at    timestamptz not null default now(),
  revoked_at    timestamptz,
  unique (user_id, ea_id)
);

-- 3. Which EA runs on which broker account (base EAs count toward the limit of 3 per user)
create table public.account_ea_slots (
  broker_account_id uuid not null references public.broker_accounts (id) on delete cascade,
  ea_id             text not null references public.ea_products (id),
  assigned_at       timestamptz not null default now(),
  primary key (broker_account_id, ea_id)
);

-- 4. Server-side decision. Called by the API for the bridge token's account (service role only).
--    allowed = account active AND subscription active AND (
--              (tier BASE and this EA is one of the user's <= 3 base slots) OR (tier ADDON and an unrevoked entitlement) )
create or replace function public.bridge_ea_license(_token_hash text, _ea_code int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _acc uuid := public._token_account(_token_hash); _uid uuid; _p public.ea_products%rowtype; _sub_until timestamptz; _ok boolean := false;
begin
  if _acc is null then return jsonb_build_object('ok', false, 'code', 'invalid_token'); end if;
  select user_id into _uid from public.broker_accounts where id = _acc;
  select * into _p from public.ea_products where code = _ea_code and active;
  if not found then return jsonb_build_object('ok', true, 'allowed', false, 'reason', 'unknown_ea'); end if;
  select coalesce(max(expires_at), 'infinity') into _sub_until from public.subscriptions
   where user_id = _uid and status in ('ACTIVE', 'TRIALING') and (expires_at is null or expires_at > now())
  having count(*) > 0;
  if _sub_until is null then return jsonb_build_object('ok', true, 'allowed', false, 'reason', 'no_active_subscription'); end if;
  if _p.tier = 'BASE' then
    _ok := (select count(distinct s.ea_id) from public.account_ea_slots s join public.broker_accounts b on b.id = s.broker_account_id
             join public.ea_products e on e.id = s.ea_id where b.user_id = _uid and e.tier = 'BASE') <= 3
           and exists (select 1 from public.account_ea_slots where broker_account_id = _acc and ea_id = _p.id);
  else
    _ok := exists (select 1 from public.ea_entitlements where user_id = _uid and ea_id = _p.id and revoked_at is null);
  end if;
  return jsonb_build_object('ok', true, 'allowed', _ok, 'reason', case when _ok then null else 'not_entitled' end,
                            'valid_until', least(_sub_until, now() + interval '24 hours'));
end $$;

revoke execute on function public.bridge_ea_license(text, int) from public, anon, authenticated;
grant execute on function public.bridge_ea_license(text, int) to service_role;
-- + RLS: users select their own ea_entitlements / account_ea_slots; only service role writes ea_entitlements.
