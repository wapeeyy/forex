-- MANUAL mode: market orders, close and SL/TP changes requested from the web and executed by the customer's own
-- APEX Bridge (ApexBridgeControl). Uses the Phase 6 command queue: unique id, per-account seq, idempotency, expiry.
--
-- Three independent locks, ALL off by default — any one off = no order is ever queued:
--   1. platform flag `manual_trading` (owner, owner_set_flag)                       — whole platform
--   2. manual_trading_settings.enabled for the account (customer, typed confirmation) — per account
--   3. the bridge input InpEnableTrading=true in the customer's terminal               — per terminal
-- Every order needs a stop loss and is capped by the account's max lot (and the risk profile's max_lot).
-- Orders are refused while the risk engine says BLOCK_NEW_ENTRIES or the terminal has not reported for 60 s.
-- CONFIRMED requires the terminal's own result (order=<ticket>), never just an HTTP success.
-- No explicit BEGIN: `alter type … add value` must commit before the new values are used.
-- Rollback: drop function request_trade_command, manual_trading_configure; drop table manual_trading_settings;
--           delete the flag row. (Enum values cannot be dropped; unused values are harmless.)

alter type public.ea_command_type add value if not exists 'OPEN_MARKET';
alter type public.ea_command_type add value if not exists 'CLOSE_POSITION';
alter type public.ea_command_type add value if not exists 'MODIFY_SLTP';

insert into public.platform_flags (key, enabled) values ('manual_trading', false) on conflict (key) do nothing;

create table if not exists public.manual_trading_settings (
  broker_account_id uuid primary key references public.broker_accounts (id) on delete cascade,
  user_id           uuid not null references auth.users (id) on delete cascade,
  enabled           boolean not null default false,
  max_lot           numeric(10, 2) not null default 0.01 check (max_lot > 0 and max_lot <= 100),
  accepted_at       timestamptz,
  updated_at        timestamptz not null default now()
);
alter table public.manual_trading_settings enable row level security;
revoke all on public.manual_trading_settings from anon, authenticated;
grant all on public.manual_trading_settings to service_role;
grant select on public.manual_trading_settings to authenticated;
drop policy if exists manual_trading_settings_own on public.manual_trading_settings;
create policy manual_trading_settings_own on public.manual_trading_settings for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

-- Customer turns MANUAL on/off for one of their accounts. Turning it ON needs the typed phrase "ENABLE MANUAL <login>".
create or replace function public.manual_trading_configure(_account uuid, _enabled boolean, _max_lot numeric, _confirm text default null)
returns public.manual_trading_settings language plpgsql security definer set search_path = '' as $$
declare _acc public.broker_accounts%rowtype; _row public.manual_trading_settings%rowtype;
begin
  select * into _acc from public.broker_accounts where id = _account;
  if not found or _acc.user_id <> auth.uid() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not public.is_active_account() then raise exception 'account restricted' using errcode = '42501'; end if;
  if _max_lot is null or _max_lot <= 0 or _max_lot > 100 then raise exception 'max lot must be between 0.01 and 100' using errcode = '22023'; end if;
  if _enabled and _confirm is distinct from ('ENABLE MANUAL ' || _acc.account_number_reference) then
    raise exception 'typed confirmation does not match' using errcode = '22023';
  end if;
  insert into public.manual_trading_settings as m (broker_account_id, user_id, enabled, max_lot, accepted_at, updated_at)
  values (_account, auth.uid(), _enabled, round(_max_lot, 2), case when _enabled then now() end, now())
  on conflict (broker_account_id) do update
    set enabled = excluded.enabled, max_lot = excluded.max_lot,
        accepted_at = case when excluded.enabled then now() else m.accepted_at end, updated_at = now()
  returning * into _row;
  perform public.write_audit(auth.uid(), case when _enabled then 'manual_trading.enabled' else 'manual_trading.disabled' end,
                             'broker_account', _account::text, jsonb_build_object('max_lot', _row.max_lot));
  return _row;
end $$;

-- Customer requests an order / close / SL-TP change on their own account.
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
    _p := jsonb_build_object('symbol', upper(_params ->> 'symbol'), 'side', _params ->> 'side', 'volume', _vol, 'sl', _sl, 'tp', _tp);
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

-- Trade commands are confirmed by the terminal's own trade result (order=<ticket>), EA commands by the EA ack.
create or replace function public.bridge_ack_command(_token_hash text, _id uuid, _status public.ea_command_status,
                                                    _message text default null, _confirmed_state text default null, _error_code text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _acc uuid := public._token_account(_token_hash); _c public.ea_commands%rowtype; _ok boolean; _trade boolean;
begin
  if _acc is null then return jsonb_build_object('ok', false, 'code', 'invalid_token'); end if;
  select * into _c from public.ea_commands where id = _id for update;
  if not found or _c.broker_account_id <> _acc then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if _c.status = _status then return jsonb_build_object('ok', true, 'status', _c.status, 'idempotent', true); end if;
  if _c.status in ('CONFIRMED', 'FAILED', 'EXPIRED') then
    return jsonb_build_object('ok', false, 'code', 'already_final', 'status', _c.status);
  end if;
  if _c.expires_at <= now() and _status in ('ACKNOWLEDGED', 'EXECUTING') then
    perform public._expire_due(_acc);
    return jsonb_build_object('ok', false, 'code', 'expired', 'status', 'EXPIRED');
  end if;
  _ok := case _c.status
           when 'PENDING' then _status in ('ACKNOWLEDGED', 'FAILED')
           when 'ACKNOWLEDGED' then _status in ('EXECUTING', 'CONFIRMED', 'FAILED')
           when 'EXECUTING' then _status in ('CONFIRMED', 'FAILED')
           else false end;
  if not _ok then return jsonb_build_object('ok', false, 'code', 'invalid_transition', 'status', _c.status); end if;
  if _status = 'CONFIRMED' and (_confirmed_state is null or btrim(_confirmed_state) = '') then
    return jsonb_build_object('ok', false, 'code', 'confirmation_requires_state');
  end if;
  _trade := _c.type::text in ('OPEN_MARKET', 'CLOSE_POSITION', 'MODIFY_SLTP');
  if _status = 'CONFIRMED' and _trade and _confirmed_state !~ '(^|;)order=[0-9]+(;|$)' then
    return jsonb_build_object('ok', false, 'code', 'trade_result_required');
  end if;
  if _status = 'CONFIRMED' and not _trade and _confirmed_state !~ ('(^|;)ea_ack=' || _c.seq::text || '(;|$)') then
    return jsonb_build_object('ok', false, 'code', 'ea_ack_required');
  end if;

  update public.ea_commands set
    status = _status,
    acknowledged_at = case when _status = 'ACKNOWLEDGED' then now() else acknowledged_at end,
    executing_at    = case when _status = 'EXECUTING' then now() else executing_at end,
    completed_at    = case when _status in ('CONFIRMED', 'FAILED') then now() else completed_at end,
    confirmed_state = coalesce(left(_confirmed_state, 120), confirmed_state),
    result_message  = coalesce(left(_message, 500), result_message),
    error_code      = case when _status = 'FAILED' then left(coalesce(_error_code, 'failed'), 60) else error_code end
  where id = _id;
  perform public.write_audit(null, 'ea_command.' || lower(_status::text), 'ea_command', _id::text,
    jsonb_build_object('from', _c.status, 'to', _status, 'seq', _c.seq, 'type', _c.type, 'state', _confirmed_state, 'error', _error_code));
  if _trade and _status in ('CONFIRMED', 'FAILED') then
    insert into public.notifications (user_id, title, message, notification_type)
    values (_c.user_id, left(replace(_c.type::text, '_', ' ') || case when _status = 'CONFIRMED' then ' done' else ' failed' end, 120),
            left(coalesce(_message, _confirmed_state, _error_code, _status::text), 2000), 'TRADE');
  end if;
  return jsonb_build_object('ok', true, 'status', _status);
end $$;

revoke execute on function public.manual_trading_configure(uuid, boolean, numeric, text), public.request_trade_command(uuid, text, text, jsonb) from public, anon;
grant execute on function public.manual_trading_configure(uuid, boolean, numeric, text), public.request_trade_command(uuid, text, text, jsonb) to authenticated;
revoke execute on function public.bridge_ack_command(text, uuid, public.ea_command_status, text, text, text) from public, anon, authenticated;
grant execute on function public.bridge_ack_command(text, uuid, public.ea_command_status, text, text, text) to service_role;
