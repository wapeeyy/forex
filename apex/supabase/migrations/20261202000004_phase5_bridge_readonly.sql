-- =====================================================================
-- APEX Phase 5 — Read-only MT5 bridge (heartbeat + account snapshot)
--
-- * bridge_tokens  : one active token per broker account. Only a SHA-256 hash is stored.
-- * account_state  : latest snapshot per broker account (no tick/history storage).
-- * bridge_errors  : communication errors (admin-readable), no secrets.
-- * Ingestion runs ONLY through bridge_ingest(), executable by service_role (the API),
--   after the API has authenticated the token and validated the payload.
-- * Nothing here can send commands or touch positions.
-- =====================================================================
begin;

create table if not exists public.bridge_tokens (
  id                uuid primary key default gen_random_uuid(),
  broker_account_id uuid not null references public.broker_accounts (id) on delete cascade,
  user_id           uuid not null references auth.users (id) on delete cascade,
  token_hash        text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  token_prefix      text not null check (char_length(token_prefix) between 6 and 16),
  created_at        timestamptz not null default now(),
  last_used_at      timestamptz,
  revoked_at        timestamptz
);
create unique index if not exists bridge_tokens_one_active_idx on public.bridge_tokens (broker_account_id) where revoked_at is null;
create index if not exists bridge_tokens_user_idx on public.bridge_tokens (user_id);

create table if not exists public.account_state (
  broker_account_id  uuid primary key references public.broker_accounts (id) on delete cascade,
  source             text not null check (source in ('bridge', 'simulator')),
  seq                bigint not null check (seq > 0),
  received_at        timestamptz not null default now(),
  terminal_time      timestamptz,
  terminal_connected boolean,
  broker_connected   boolean,
  trade_allowed      boolean,
  ea_state           text check (ea_state in ('RUNNING', 'PAUSED', 'STOPPED', 'ERROR')),
  currency           text not null check (currency ~ '^[A-Z]{3}$'),
  leverage           integer check (leverage is null or leverage between 1 and 10000),
  balance            numeric(18, 2) not null,
  equity             numeric(18, 2) not null,
  margin             numeric(18, 2) not null check (margin >= 0),
  free_margin        numeric(18, 2) not null,
  margin_level       numeric(12, 2),
  day_pl             numeric(18, 2),
  peak_equity        numeric(18, 2),
  positions          jsonb not null default '[]'::jsonb check (jsonb_typeof(positions) = 'array' and jsonb_array_length(positions) <= 500),
  bridge_version     text check (bridge_version is null or char_length(bridge_version) <= 20)
);

create table if not exists public.bridge_errors (
  id                bigint generated always as identity primary key,
  broker_account_id uuid references public.broker_accounts (id) on delete set null,
  token_prefix      text,
  code              text not null check (char_length(code) <= 60),
  message           text not null check (char_length(message) <= 500),
  remote_ip         text,
  created_at        timestamptz not null default now()
);
create index if not exists bridge_errors_created_idx on public.bridge_errors (created_at desc);
create index if not exists bridge_errors_account_idx on public.bridge_errors (broker_account_id, created_at desc);

-- ---------------------------------------------------------------------
-- Token management (customer, own ACTIVE account). Plain token returned ONCE.
-- ---------------------------------------------------------------------
create or replace function public.create_bridge_token(_account uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare _uid uuid := auth.uid(); _token text; _owner uuid;
begin
  select user_id into _owner from public.broker_accounts where id = _account;
  if _owner is null or _owner <> _uid then raise exception 'forbidden' using errcode = '42501'; end if;
  if not public.is_active_account() then raise exception 'account restricted' using errcode = '42501'; end if;
  update public.bridge_tokens set revoked_at = now() where broker_account_id = _account and revoked_at is null;
  _token := 'apxb_' || encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.bridge_tokens (broker_account_id, user_id, token_hash, token_prefix)
  values (_account, _uid, encode(extensions.digest(_token, 'sha256'), 'hex'), left(_token, 12));
  perform public.write_audit(_uid, 'bridge_token.created', 'broker_account', _account::text, jsonb_build_object('prefix', left(_token, 12)));
  return _token;
end $$;

create or replace function public.revoke_bridge_token(_account uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare _uid uuid := auth.uid();
begin
  if not exists (select 1 from public.broker_accounts where id = _account and user_id = _uid) and not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.bridge_tokens set revoked_at = now() where broker_account_id = _account and revoked_at is null;
  perform public.write_audit(_uid, 'bridge_token.revoked', 'broker_account', _account::text, '{}'::jsonb);
end $$;

-- ---------------------------------------------------------------------
-- Ingestion (service_role only). The API hashes the token; the plain token never reaches the DB.
-- Returns {ok, account_id} or {ok:false, code}. Never raises for expected rejections (so they can be logged).
-- ---------------------------------------------------------------------
create or replace function public.bridge_ingest(_token_hash text, _p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _tok public.bridge_tokens%rowtype; _acc public.broker_accounts%rowtype; _status public.account_status;
  _prev_seq bigint; _seq bigint := (_p ->> 'seq')::bigint; _eq numeric := (_p #>> '{account,equity}')::numeric;
begin
  select * into _tok from public.bridge_tokens where token_hash = _token_hash and revoked_at is null;
  if not found then return jsonb_build_object('ok', false, 'code', 'invalid_token'); end if;
  select * into _acc from public.broker_accounts where id = _tok.broker_account_id;
  select account_status into _status from public.profiles where id = _acc.user_id;
  if _status = 'DISABLED' or _status is null then
    return jsonb_build_object('ok', false, 'code', 'account_disabled', 'account_id', _acc.id);
  end if;
  if (_p #>> '{account,login}') is distinct from _acc.account_number_reference
     or lower(_p #>> '{account,server}') is distinct from lower(_acc.server_name) then
    return jsonb_build_object('ok', false, 'code', 'account_mismatch', 'account_id', _acc.id);
  end if;
  select seq into _prev_seq from public.account_state where broker_account_id = _acc.id for update;
  if _prev_seq is not null and _seq <= _prev_seq then
    return jsonb_build_object('ok', false, 'code', 'stale_sequence', 'account_id', _acc.id, 'last_seq', _prev_seq);
  end if;

  insert into public.account_state as s (broker_account_id, source, seq, received_at, terminal_time, terminal_connected, broker_connected,
      trade_allowed, ea_state, currency, leverage, balance, equity, margin, free_margin, margin_level, day_pl, peak_equity, positions, bridge_version)
  values (_acc.id, _p ->> 'source', _seq, now(), (_p ->> 'terminal_time')::timestamptz,
      (_p #>> '{terminal,connected}')::boolean, (_p #>> '{terminal,broker_connected}')::boolean, (_p #>> '{terminal,trade_allowed}')::boolean,
      _p #>> '{ea,state}', _p #>> '{account,currency}', (_p #>> '{account,leverage}')::int,
      (_p #>> '{account,balance}')::numeric, _eq, (_p #>> '{account,margin}')::numeric, (_p #>> '{account,free_margin}')::numeric,
      (_p #>> '{account,margin_level}')::numeric, (_p #>> '{account,day_pl}')::numeric, _eq,
      coalesce(_p -> 'positions', '[]'::jsonb), _p ->> 'bridge_version')
  on conflict (broker_account_id) do update set
      source = excluded.source, seq = excluded.seq, received_at = excluded.received_at, terminal_time = excluded.terminal_time,
      terminal_connected = excluded.terminal_connected, broker_connected = excluded.broker_connected, trade_allowed = excluded.trade_allowed,
      ea_state = excluded.ea_state, currency = excluded.currency, leverage = excluded.leverage, balance = excluded.balance,
      equity = excluded.equity, margin = excluded.margin, free_margin = excluded.free_margin, margin_level = excluded.margin_level,
      day_pl = excluded.day_pl, peak_equity = greatest(coalesce(s.peak_equity, excluded.equity), excluded.equity),
      positions = excluded.positions, bridge_version = excluded.bridge_version;

  update public.broker_accounts
     set connection_status = case when (_p #>> '{terminal,broker_connected}')::boolean then 'CONNECTED'::public.broker_connection_status
                                  else 'DISCONNECTED'::public.broker_connection_status end,
         last_connection_at = now()
   where id = _acc.id;
  update public.bridge_tokens set last_used_at = now() where id = _tok.id;
  return jsonb_build_object('ok', true, 'account_id', _acc.id);
end $$;

create or replace function public.bridge_log_error(_account uuid, _prefix text, _code text, _message text, _ip text)
returns void language sql security definer set search_path = '' as $$
  insert into public.bridge_errors (broker_account_id, token_prefix, code, message, remote_ip)
  values (_account, left(_prefix, 16), left(_code, 60), left(_message, 500), left(_ip, 64));
$$;

-- ---------------------------------------------------------------------
-- Privileges + RLS
-- ---------------------------------------------------------------------
revoke all on public.bridge_tokens, public.account_state, public.bridge_errors from anon, authenticated;
grant select (id, broker_account_id, token_prefix, created_at, last_used_at, revoked_at) on public.bridge_tokens to authenticated;
grant select on public.account_state to authenticated;
grant select on public.bridge_errors to authenticated;
grant all on public.bridge_tokens, public.account_state to service_role;
grant select, insert on public.bridge_errors to service_role;

revoke execute on function public.create_bridge_token(uuid), public.revoke_bridge_token(uuid) from public, anon;
grant execute on function public.create_bridge_token(uuid), public.revoke_bridge_token(uuid) to authenticated;
revoke execute on function public.bridge_ingest(text, jsonb), public.bridge_log_error(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.bridge_ingest(text, jsonb), public.bridge_log_error(uuid, text, text, text, text) to service_role;

alter table public.bridge_tokens enable row level security;
alter table public.account_state enable row level security;
alter table public.bridge_errors enable row level security;

drop policy if exists bridge_tokens_select_own on public.bridge_tokens;
create policy bridge_tokens_select_own on public.bridge_tokens for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists account_state_select_own on public.account_state;
create policy account_state_select_own on public.account_state for select to authenticated
  using (exists (select 1 from public.broker_accounts b where b.id = broker_account_id and b.user_id = (select auth.uid()))
         or (select public.is_admin()));

drop policy if exists bridge_errors_select_admin on public.bridge_errors;
create policy bridge_errors_select_admin on public.bridge_errors for select to authenticated
  using ((select public.is_admin()));

commit;
