-- Fix: broker symbol names are case-sensitive (e.g. Vantage cent "XAUUSD.sc"). Keep symbols exactly as the terminal
-- reports them — never upper-case. Recreates the three functions from migrations 014/015 with only that change, and
-- clears cached candles stored under the upper-cased names (the bridge re-sends history after it restarts).
-- Rollback: re-run the function bodies from 20261203000014 / 20261203000015.

begin;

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
  values (auth.uid(), _account, btrim(_symbol), upper(_direction), _price, nullif(btrim(coalesce(_note, '')), ''))
  returning id into _id;
  return _id;
end $$;

create or replace function public.bridge_ingest_candles(_token_hash text, _symbol text, _timeframe text, _bars jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _acc uuid := public._token_account(_token_hash); _n int; _last record; _a record; _uid uuid;
begin
  if _acc is null then return jsonb_build_object('ok', false, 'code', 'invalid_token'); end if;
  if jsonb_typeof(_bars) <> 'array' or jsonb_array_length(_bars) > 500 then
    return jsonb_build_object('ok', false, 'code', 'bad_payload');
  end if;
  _symbol := btrim(_symbol);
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

create or replace function public.request_trade_command(_account uuid, _type text, _idempotency_key text, _params jsonb)
returns public.ea_commands language plpgsql security definer set search_path = '' as $$
declare _acc public.broker_accounts%rowtype; _set public.manual_trading_settings%rowtype; _p jsonb := '{}'::jsonb;
        _vol numeric; _sl numeric; _tp numeric; _risk_lot numeric; _decision text; _seen timestamptz;
begin
  select * into _acc from public.broker_accounts where id = _account;
  if not found or _acc.user_id <> auth.uid() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not public.is_active_account() then raise exception 'account restricted' using errcode = '42501'; end if;
  if not public.flag_enabled('manual_trading') then
    raise exception 'manual trading is not enabled by the platform owner' using errcode = '42501';
  end if;
  select * into _set from public.manual_trading_settings where broker_account_id = _account;
  if not found or not _set.enabled then raise exception 'manual trading is not enabled for this account' using errcode = '42501'; end if;
  select received_at into _seen from public.account_state where broker_account_id = _account;
  if _seen is null or _seen < now() - interval '60 seconds' then
    raise exception 'terminal offline: no report from the bridge in the last 60 seconds' using errcode = '55000';
  end if;

  if _type = 'OPEN_MARKET' then
    if coalesce(_params ->> 'symbol', '') !~ '^[A-Za-z0-9._#+-]{1,32}$' then raise exception 'invalid symbol' using errcode = '22023'; end if;
    if coalesce(_params ->> 'side', '') not in ('BUY', 'SELL') then raise exception 'side must be BUY or SELL' using errcode = '22023'; end if;
    _vol := (_params ->> 'volume')::numeric; _sl := (_params ->> 'sl')::numeric; _tp := coalesce((_params ->> 'tp')::numeric, 0);
    if _vol is null or _vol <= 0 then raise exception 'volume must be greater than 0' using errcode = '22023'; end if;
    if _vol > _set.max_lot then raise exception 'volume % exceeds your max lot %', _vol, _set.max_lot using errcode = '22023'; end if;
    _risk_lot := (public.effective_risk_limits(_account) ->> 'max_lot')::numeric;
    if _risk_lot is not null and _vol > _risk_lot then raise exception 'volume exceeds the risk profile max lot %', _risk_lot using errcode = '22023'; end if;
    if _sl is null or _sl <= 0 then raise exception 'a stop loss is required' using errcode = '22023'; end if;
    if _tp < 0 then raise exception 'take profit must be 0 (none) or positive' using errcode = '22023'; end if;
    select decision into _decision from public.risk_evaluations where broker_account_id = _account;
    if _decision = 'BLOCK_NEW_ENTRIES' then raise exception 'risk engine is blocking new entries' using errcode = '42501'; end if;
    _p := jsonb_build_object('symbol', btrim(_params ->> 'symbol'), 'side', _params ->> 'side', 'volume', _vol, 'sl', _sl, 'tp', _tp);
  elsif _type = 'CLOSE_POSITION' then
    if coalesce(_params ->> 'ticket', '') !~ '^[0-9]{1,20}$' then raise exception 'invalid ticket' using errcode = '22023'; end if;
    _vol := coalesce((_params ->> 'volume')::numeric, 0);
    if _vol < 0 then raise exception 'volume must be 0 (whole position) or positive' using errcode = '22023'; end if;
    _p := jsonb_build_object('ticket', _params ->> 'ticket', 'volume', _vol);
  elsif _type = 'MODIFY_SLTP' then
    if coalesce(_params ->> 'ticket', '') !~ '^[0-9]{1,20}$' then raise exception 'invalid ticket' using errcode = '22023'; end if;
    _sl := (_params ->> 'sl')::numeric; _tp := coalesce((_params ->> 'tp')::numeric, 0);
    if _sl is null or _sl <= 0 then raise exception 'a stop loss is required' using errcode = '22023'; end if;
    if _tp < 0 then raise exception 'take profit must be 0 (none) or positive' using errcode = '22023'; end if;
    _p := jsonb_build_object('ticket', _params ->> 'ticket', 'sl', _sl, 'tp', _tp);
  else
    raise exception 'unknown trade command type' using errcode = '22023';
  end if;
  return public._enqueue_command(_account, auth.uid(), 'user', _type::public.ea_command_type, _idempotency_key, _p, 30);
end $$;

delete from public.market_candles;   -- cache only; the bridge re-sends 300 bars per series after a restart
update public.price_alerts set active = false where active and symbol ~ '\.[A-Z]+$';

commit;
