-- INDICATOR mode: real candles from the customer's own MT5 terminal (sent by the APEX Bridge) + price alerts.
-- Market data only — nothing here can place, change or close an order.
-- Rollback: drop function bridge_ingest_candles, price_alerts_create; drop tables price_alerts, market_candles.

create table if not exists public.market_candles (
  broker_account_id uuid not null references public.broker_accounts (id) on delete cascade,
  symbol            text not null check (symbol ~ '^[A-Za-z0-9._#+-]{1,32}$'),
  timeframe         text not null check (timeframe in ('M5', 'M15', 'H1', 'H4')),
  t                 timestamptz not null,
  o double precision not null, h double precision not null, l double precision not null, c double precision not null,
  v bigint not null default 0,
  received_at       timestamptz not null default now(),
  primary key (broker_account_id, symbol, timeframe, t),
  check (h >= l and o between l and h and c between l and h)
);

create table if not exists public.price_alerts (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  broker_account_id uuid not null references public.broker_accounts (id) on delete cascade,
  symbol            text not null check (symbol ~ '^[A-Za-z0-9._#+-]{1,32}$'),
  direction         text not null check (direction in ('ABOVE', 'BELOW')),
  price             double precision not null check (price > 0),
  note              text check (char_length(note) <= 80),
  active            boolean not null default true,
  triggered_at      timestamptz,
  triggered_price   double precision,
  created_at        timestamptz not null default now()
);
create index if not exists price_alerts_active_idx on public.price_alerts (broker_account_id, symbol) where active;

alter table public.market_candles enable row level security;
alter table public.price_alerts enable row level security;
revoke all on public.market_candles, public.price_alerts from anon, authenticated;
grant all on public.market_candles, public.price_alerts to service_role;
grant select on public.market_candles to authenticated;
grant select, delete on public.price_alerts to authenticated;
grant update (active) on public.price_alerts to authenticated;

drop policy if exists market_candles_own on public.market_candles;
create policy market_candles_own on public.market_candles for select to authenticated
  using (exists (select 1 from public.broker_accounts b where b.id = broker_account_id and b.user_id = (select auth.uid())));
drop policy if exists price_alerts_own_select on public.price_alerts;
create policy price_alerts_own_select on public.price_alerts for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists price_alerts_own_delete on public.price_alerts;
create policy price_alerts_own_delete on public.price_alerts for delete to authenticated using (user_id = (select auth.uid()));
drop policy if exists price_alerts_own_update on public.price_alerts;
create policy price_alerts_own_update on public.price_alerts for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and active = false);

-- Customer creates an alert on their own account (max 20 active).
create or replace function public.price_alerts_create(_account uuid, _symbol text, _direction text, _price double precision, _note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare _id uuid;
begin
  if not exists (select 1 from public.broker_accounts where id = _account and user_id = auth.uid()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not public.is_active_account() then raise exception 'account restricted' using errcode = '42501'; end if;
  if (select count(*) from public.price_alerts where user_id = auth.uid() and active) >= 20 then
    raise exception 'too many active alerts (max 20)' using errcode = '54000';
  end if;
  insert into public.price_alerts (user_id, broker_account_id, symbol, direction, price, note)
  values (auth.uid(), _account, upper(btrim(_symbol)), upper(_direction), _price, nullif(btrim(coalesce(_note, '')), ''))
  returning id into _id;
  return _id;
end $$;

-- Bridge ingest (service role; the API authenticates the agent token first). Upserts bars, keeps the newest 500 per
-- series, then fires any price alert crossed by the newest bar's high/low.
create or replace function public.bridge_ingest_candles(_token_hash text, _symbol text, _timeframe text, _bars jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _acc uuid := public._token_account(_token_hash); _n int; _last record; _a record; _uid uuid;
begin
  if _acc is null then return jsonb_build_object('ok', false, 'code', 'invalid_token'); end if;
  if jsonb_typeof(_bars) <> 'array' or jsonb_array_length(_bars) > 500 then
    return jsonb_build_object('ok', false, 'code', 'bad_payload');
  end if;
  _symbol := upper(btrim(_symbol));
  insert into public.market_candles (broker_account_id, symbol, timeframe, t, o, h, l, c, v)
  select _acc, _symbol, _timeframe, to_timestamp((b ->> 't')::bigint), (b ->> 'o')::float8, (b ->> 'h')::float8,
         (b ->> 'l')::float8, (b ->> 'c')::float8, coalesce((b ->> 'v')::bigint, 0)
    from jsonb_array_elements(_bars) b
  on conflict (broker_account_id, symbol, timeframe, t) do update
    set o = excluded.o, h = excluded.h, l = excluded.l, c = excluded.c, v = excluded.v, received_at = now();
  get diagnostics _n = row_count;

  delete from public.market_candles m
   where m.broker_account_id = _acc and m.symbol = _symbol and m.timeframe = _timeframe
     and m.t < (select t from public.market_candles where broker_account_id = _acc and symbol = _symbol and timeframe = _timeframe
                 order by t desc offset 499 limit 1);

  select * into _last from public.market_candles where broker_account_id = _acc and symbol = _symbol and timeframe = _timeframe
   order by t desc limit 1;
  if found then
    select user_id into _uid from public.broker_accounts where id = _acc;
    for _a in update public.price_alerts set active = false, triggered_at = now(),
                     triggered_price = case when direction = 'ABOVE' then _last.h else _last.l end
               where broker_account_id = _acc and symbol = _symbol and active
                 and ((direction = 'ABOVE' and _last.h >= price) or (direction = 'BELOW' and _last.l <= price))
               returning * loop
      insert into public.notifications (user_id, title, message, notification_type)
      values (_a.user_id, left(_symbol || ' price alert', 120),
              left(_symbol || ' reached ' || _a.price::text || ' (' || lower(_a.direction) || ')' ||
                   coalesce(' — ' || _a.note, '') || '. Source: your MT5 terminal.', 2000), 'TRADE');
    end loop;
  end if;
  return jsonb_build_object('ok', true, 'account_id', _acc, 'stored', _n);
end $$;

revoke execute on function public.bridge_ingest_candles(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.bridge_ingest_candles(text, text, text, jsonb) to service_role;
revoke execute on function public.price_alerts_create(uuid, text, text, double precision, text) from public, anon;
grant execute on function public.price_alerts_create(uuid, text, text, double precision, text) to authenticated;
