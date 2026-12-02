-- =====================================================================
-- APEX Phase 6 — EA command system with confirmations
--
-- Lifecycle: PENDING → ACKNOWLEDGED → EXECUTING → CONFIRMED | FAILED ; PENDING/ACKNOWLEDGED → EXPIRED
-- * Unique id, per-account monotonic seq, per-account idempotency key (retries return the same command).
-- * Commands expire (TTL 15–300 s). Expired commands are never delivered or executed.
-- * Only the account owner (ACTIVE) can request; only the account's bridge token can ack.
-- * CONFIRMED requires a terminal-reported state — HTTP success alone is never confirmation.
-- * CLOSE_ALL is a separate type, gated by an owner-controlled flag (default OFF),
--   scoped to the account + magic number, and needs a typed confirmation.
-- * Every request and transition is written to audit_logs.
-- =====================================================================
begin;

do $$ begin create type public.ea_command_type as enum ('START', 'PAUSE', 'RESUME', 'SAFE_STOP', 'CLOSE_ALL');
exception when duplicate_object then null; end $$;
do $$ begin create type public.ea_command_status as enum ('PENDING', 'ACKNOWLEDGED', 'EXECUTING', 'CONFIRMED', 'FAILED', 'EXPIRED');
exception when duplicate_object then null; end $$;

-- Owner-controlled platform switches. Readable by signed-in users, writable only via owner_set_flag().
create table if not exists public.platform_flags (
  key         text primary key check (key ~ '^[a-z_]{3,40}$'),
  enabled     boolean not null default false,
  updated_by  uuid references auth.users (id) on delete set null,
  updated_at  timestamptz not null default now()
);
insert into public.platform_flags (key, enabled) values ('position_commands', false) on conflict (key) do nothing;

create table if not exists public.account_command_counters (
  broker_account_id uuid primary key references public.broker_accounts (id) on delete cascade,
  last_seq          bigint not null default 0
);

create table if not exists public.ea_commands (
  id                 uuid primary key default gen_random_uuid(),
  broker_account_id  uuid not null references public.broker_accounts (id) on delete cascade,
  user_id            uuid references auth.users (id) on delete set null,
  requested_by       text not null default 'user' check (requested_by in ('user', 'risk_engine', 'admin')),
  seq                bigint not null check (seq > 0),
  idempotency_key    text not null check (idempotency_key ~ '^[A-Za-z0-9:_-]{8,80}$'),
  type               public.ea_command_type not null,
  params             jsonb not null default '{}'::jsonb check (jsonb_typeof(params) = 'object'),
  status             public.ea_command_status not null default 'PENDING',
  requested_at       timestamptz not null default now(),
  expires_at         timestamptz not null,
  delivered_count    integer not null default 0,
  acknowledged_at    timestamptz,
  executing_at       timestamptz,
  completed_at       timestamptz,
  confirmed_state    text check (confirmed_state is null or char_length(confirmed_state) <= 120),
  result_message     text check (result_message is null or char_length(result_message) <= 500),
  error_code         text check (error_code is null or char_length(error_code) <= 60),
  constraint ea_commands_ttl check (expires_at > requested_at and expires_at <= requested_at + interval '5 minutes'),
  constraint ea_commands_seq_key unique (broker_account_id, seq),
  constraint ea_commands_idem_key unique (broker_account_id, idempotency_key),
  constraint ea_commands_confirmed_has_state check (status <> 'CONFIRMED' or confirmed_state is not null)
);
create index if not exists ea_commands_account_status_idx on public.ea_commands (broker_account_id, status, seq);
create index if not exists ea_commands_account_time_idx on public.ea_commands (broker_account_id, requested_at desc);

-- EA hook telemetry (reported by the bridge when the optional strategy-EA hook is installed).
alter table public.account_state add column if not exists hook_active boolean;
alter table public.account_state add column if not exists entries_allowed boolean;

-- ---------------------------------------------------------------------
-- Owner flag switch
-- ---------------------------------------------------------------------
create or replace function public.owner_set_flag(_key text, _enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'only the owner can change platform flags' using errcode = '42501'; end if;
  update public.platform_flags set enabled = _enabled, updated_by = auth.uid(), updated_at = now() where key = _key;
  if not found then raise exception 'unknown flag' using errcode = '22023'; end if;
  perform public.write_audit(auth.uid(), 'platform_flag.changed', 'platform_flag', _key, jsonb_build_object('enabled', _enabled));
end $$;

create or replace function public.flag_enabled(_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select enabled from public.platform_flags where key = _key), false);
$$;

-- ---------------------------------------------------------------------
-- Internal: insert a command with the next seq (used by user requests and the risk engine).
-- ---------------------------------------------------------------------
create or replace function public._enqueue_command(_account uuid, _user uuid, _by text, _type public.ea_command_type,
                                                   _idem text, _params jsonb, _ttl int)
returns public.ea_commands language plpgsql security definer set search_path = '' as $$
declare _seq bigint; _row public.ea_commands;
begin
  select * into _row from public.ea_commands where broker_account_id = _account and idempotency_key = _idem;
  if found then
    if _row.type <> _type then raise exception 'idempotency key reused for a different command' using errcode = '23505'; end if;
    return _row;   -- retry: same command, never a second one
  end if;
  if (select count(*) from public.ea_commands where broker_account_id = _account
        and status in ('PENDING', 'ACKNOWLEDGED', 'EXECUTING') and expires_at > now()) >= 10 then
    raise exception 'too many open commands for this account' using errcode = '54000';
  end if;
  insert into public.account_command_counters (broker_account_id, last_seq) values (_account, 1)
  on conflict (broker_account_id) do update set last_seq = public.account_command_counters.last_seq + 1
  returning last_seq into _seq;
  insert into public.ea_commands (broker_account_id, user_id, requested_by, seq, idempotency_key, type, params, expires_at)
  values (_account, _user, _by, _seq, _idem, _type, coalesce(_params, '{}'::jsonb), now() + make_interval(secs => least(greatest(_ttl, 15), 300)))
  returning * into _row;
  perform public.write_audit(_user, 'ea_command.requested', 'ea_command', _row.id::text,
    jsonb_build_object('type', _type, 'seq', _seq, 'account', _account, 'by', _by));
  return _row;
end $$;

-- ---------------------------------------------------------------------
-- Customer request (own ACTIVE account).
-- ---------------------------------------------------------------------
create or replace function public.request_ea_command(_account uuid, _type public.ea_command_type, _idempotency_key text,
                                                    _confirm text default null, _ttl_sec int default 60)
returns public.ea_commands language plpgsql security definer set search_path = '' as $$
declare _acc public.broker_accounts%rowtype; _params jsonb := '{}'::jsonb;
begin
  select * into _acc from public.broker_accounts where id = _account;
  if not found or _acc.user_id <> auth.uid() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not public.is_active_account() then raise exception 'account restricted' using errcode = '42501'; end if;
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

-- ---------------------------------------------------------------------
-- Bridge side (service_role only; the API authenticates the agent token first)
-- ---------------------------------------------------------------------
create or replace function public._token_account(_token_hash text)
returns uuid language sql stable security definer set search_path = '' as $$
  select broker_account_id from public.bridge_tokens where token_hash = _token_hash and revoked_at is null;
$$;

create or replace function public._expire_due(_account uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in update public.ea_commands set status = 'EXPIRED', completed_at = now(), error_code = 'expired'
            where broker_account_id = _account and status in ('PENDING', 'ACKNOWLEDGED') and expires_at <= now()
           returning id, type, seq loop
    perform public.write_audit(null, 'ea_command.expired', 'ea_command', r.id::text, jsonb_build_object('type', r.type, 'seq', r.seq));
  end loop;
end $$;

-- Deliver PENDING, unexpired commands with seq > _after_seq (oldest first). Delivery does not change status.
create or replace function public.bridge_poll_commands(_token_hash text, _after_seq bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _acc uuid := public._token_account(_token_hash); _out jsonb;
begin
  if _acc is null then return jsonb_build_object('ok', false, 'code', 'invalid_token'); end if;
  if exists (select 1 from public.broker_accounts b join public.profiles p on p.id = b.user_id where b.id = _acc and p.account_status = 'DISABLED') then
    return jsonb_build_object('ok', false, 'code', 'account_disabled');
  end if;
  perform public._expire_due(_acc);
  with c as (
    update public.ea_commands set delivered_count = delivered_count + 1
     where broker_account_id = _acc and status = 'PENDING' and seq > coalesce(_after_seq, 0) and expires_at > now()
    returning id, seq, type, params, expires_at
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'seq', seq, 'type', type, 'params', params,
                  'expires_at', expires_at, 'expires_epoch', extract(epoch from expires_at)::bigint) order by seq), '[]'::jsonb)
    into _out from c;
  return jsonb_build_object('ok', true, 'account_id', _acc, 'commands', _out);
end $$;

-- Acknowledge a transition. Same-state repeats are idempotent no-ops.
create or replace function public.bridge_ack_command(_token_hash text, _id uuid, _status public.ea_command_status,
                                                    _message text default null, _confirmed_state text default null, _error_code text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _acc uuid := public._token_account(_token_hash); _c public.ea_commands%rowtype; _ok boolean;
begin
  if _acc is null then return jsonb_build_object('ok', false, 'code', 'invalid_token'); end if;
  select * into _c from public.ea_commands where id = _id for update;
  if not found or _c.broker_account_id <> _acc then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if _c.status = _status then return jsonb_build_object('ok', true, 'status', _c.status, 'idempotent', true); end if;
  if _c.status in ('CONFIRMED', 'FAILED', 'EXPIRED') then
    return jsonb_build_object('ok', false, 'code', 'already_final', 'status', _c.status);
  end if;
  -- A command that has passed its expiry may not START executing.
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
  return jsonb_build_object('ok', true, 'status', _status);
end $$;

-- Re-define ingestion to also store hook telemetry (everything else identical to Phase 5).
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
  if _status = 'DISABLED' or _status is null then return jsonb_build_object('ok', false, 'code', 'account_disabled', 'account_id', _acc.id); end if;
  if (_p #>> '{account,login}') is distinct from _acc.account_number_reference
     or lower(_p #>> '{account,server}') is distinct from lower(_acc.server_name) then
    return jsonb_build_object('ok', false, 'code', 'account_mismatch', 'account_id', _acc.id);
  end if;
  select seq into _prev_seq from public.account_state where broker_account_id = _acc.id for update;
  if _prev_seq is not null and _seq <= _prev_seq then
    return jsonb_build_object('ok', false, 'code', 'stale_sequence', 'account_id', _acc.id, 'last_seq', _prev_seq);
  end if;
  insert into public.account_state as s (broker_account_id, source, seq, received_at, terminal_time, terminal_connected, broker_connected,
      trade_allowed, ea_state, currency, leverage, balance, equity, margin, free_margin, margin_level, day_pl, peak_equity, positions,
      bridge_version, hook_active, entries_allowed)
  values (_acc.id, _p ->> 'source', _seq, now(), (_p ->> 'terminal_time')::timestamptz,
      (_p #>> '{terminal,connected}')::boolean, (_p #>> '{terminal,broker_connected}')::boolean, (_p #>> '{terminal,trade_allowed}')::boolean,
      _p #>> '{ea,state}', _p #>> '{account,currency}', (_p #>> '{account,leverage}')::int,
      (_p #>> '{account,balance}')::numeric, _eq, (_p #>> '{account,margin}')::numeric, (_p #>> '{account,free_margin}')::numeric,
      (_p #>> '{account,margin_level}')::numeric, (_p #>> '{account,day_pl}')::numeric, _eq,
      coalesce(_p -> 'positions', '[]'::jsonb), _p ->> 'bridge_version',
      (_p #>> '{ea,hook_active}')::boolean, (_p #>> '{ea,entries_allowed}')::boolean)
  on conflict (broker_account_id) do update set
      source = excluded.source, seq = excluded.seq, received_at = excluded.received_at, terminal_time = excluded.terminal_time,
      terminal_connected = excluded.terminal_connected, broker_connected = excluded.broker_connected, trade_allowed = excluded.trade_allowed,
      ea_state = excluded.ea_state, currency = excluded.currency, leverage = excluded.leverage, balance = excluded.balance,
      equity = excluded.equity, margin = excluded.margin, free_margin = excluded.free_margin, margin_level = excluded.margin_level,
      day_pl = excluded.day_pl, peak_equity = greatest(coalesce(s.peak_equity, excluded.equity), excluded.equity),
      positions = excluded.positions, bridge_version = excluded.bridge_version,
      hook_active = excluded.hook_active, entries_allowed = excluded.entries_allowed;
  update public.broker_accounts
     set connection_status = case when (_p #>> '{terminal,broker_connected}')::boolean then 'CONNECTED'::public.broker_connection_status
                                  else 'DISCONNECTED'::public.broker_connection_status end,
         last_connection_at = now()
   where id = _acc.id;
  update public.bridge_tokens set last_used_at = now() where id = _tok.id;
  return jsonb_build_object('ok', true, 'account_id', _acc.id);
end $$;

-- ---------------------------------------------------------------------
-- Privileges + RLS
-- ---------------------------------------------------------------------
revoke all on public.ea_commands, public.account_command_counters, public.platform_flags from anon, authenticated;
grant select on public.ea_commands to authenticated;
grant select on public.platform_flags to authenticated;
grant all on public.ea_commands, public.account_command_counters, public.platform_flags to service_role;

revoke execute on function public._enqueue_command(uuid, uuid, text, public.ea_command_type, text, jsonb, int),
  public._token_account(text), public._expire_due(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.request_ea_command(uuid, public.ea_command_type, text, text, int),
  public.owner_set_flag(text, boolean), public.flag_enabled(text) from public, anon;
grant execute on function public.request_ea_command(uuid, public.ea_command_type, text, text, int),
  public.owner_set_flag(text, boolean), public.flag_enabled(text) to authenticated;
revoke execute on function public.bridge_poll_commands(text, bigint),
  public.bridge_ack_command(text, uuid, public.ea_command_status, text, text, text) from public, anon, authenticated;
grant execute on function public.bridge_poll_commands(text, bigint),
  public.bridge_ack_command(text, uuid, public.ea_command_status, text, text, text) to service_role;

alter table public.ea_commands enable row level security;
alter table public.account_command_counters enable row level security;
alter table public.platform_flags enable row level security;

drop policy if exists ea_commands_select_own on public.ea_commands;
create policy ea_commands_select_own on public.ea_commands for select to authenticated
  using (exists (select 1 from public.broker_accounts b where b.id = broker_account_id and b.user_id = (select auth.uid()))
         or (select public.is_admin()));
drop policy if exists platform_flags_select on public.platform_flags;
create policy platform_flags_select on public.platform_flags for select to authenticated
  using ((select auth.uid()) is not null);

commit;
