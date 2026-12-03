-- Hosted EA: APEX runs the customer's MT5 terminal on an APEX worker (Windows VPS). The customer needs no VPS.
--
-- Password handling (the important part):
--   * Each worker has an RSA key pair. The PRIVATE key never leaves the VPS (Windows DPAPI-protected file).
--     The worker publishes only its PUBLIC key here (worker_set_public_key).
--   * The customer's browser encrypts {"account_id","login","password"} with that public key (RSA-OAEP / SHA-256)
--     before sending. Website, API, database and logs only ever hold ciphertext they cannot decrypt.
--   * The worker claims the job, decrypts locally, checks account_id + login match the job, logs MT5 in, and reports
--     back; the ciphertext is erased as soon as the job leaves PROVISIONING (or is cancelled).
--   * Customers, admins and the website can never read `credential_ciphertext` (column-level grants + RLS).
-- One hosted terminal per broker account. A new bridge token is minted for the hosted terminal at claim time and is
-- returned to the worker only (the customer's old token stops working).
-- Rollback: drop the functions below; drop table hosting_requests, broker_templates; alter table execution_workers drop column public_key.

begin;

alter table public.execution_workers add column if not exists public_key text
  check (public_key is null or (char_length(public_key) between 200 and 2000 and public_key ~ '^[A-Za-z0-9+/=]+$'));
alter table public.execution_workers add column if not exists key_updated_at timestamptz;

create table if not exists public.broker_templates (
  id         text primary key check (id ~ '^[A-Z0-9_]{2,30}$'),
  name       text not null check (char_length(name) between 2 and 60),
  servers    text[] not null default '{}',
  note       text check (char_length(note) <= 200),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
insert into public.broker_templates (id, name, servers, note) values
  ('VANTAGE', 'Vantage', array['VantageMarkets-Live', 'VantageMarkets-Live 2', 'VantageMarkets-Live 3', 'VantageMarkets-Live 11', 'VantageMarkets-Demo'], 'MT5 terminal installed from the Vantage website'),
  ('XM', 'XM', array['XMGlobal-MT5', 'XMGlobal-MT5 2', 'XMGlobal-MT5 3', 'XMGlobal-MT5 5', 'XMGlobal-MT5 6', 'XMGlobal-MT5 Demo'], 'MT5 only (XM MT4 accounts are not supported)'),
  ('OTHER', 'Other broker', array[]::text[], 'Generic MetaQuotes MT5; the worker reports BROKER_UNSUPPORTED if it cannot find the server')
on conflict (id) do nothing;
alter table public.broker_templates enable row level security;
revoke all on public.broker_templates from anon, authenticated;
grant select on public.broker_templates to authenticated;
grant all on public.broker_templates to service_role;
drop policy if exists broker_templates_read on public.broker_templates;
create policy broker_templates_read on public.broker_templates for select to authenticated using (active or (select public.is_admin()));

create table if not exists public.hosting_requests (
  id                    uuid primary key default gen_random_uuid(),
  broker_account_id     uuid not null unique references public.broker_accounts (id) on delete cascade,
  user_id               uuid not null references auth.users (id) on delete cascade,
  worker_id             uuid references public.execution_workers (id) on delete set null,
  template_id           text not null references public.broker_templates (id),
  server_name           text not null check (server_name ~ '^[A-Za-z0-9 ._()-]{2,80}$'),
  credential_ciphertext text check (credential_ciphertext is null or (char_length(credential_ciphertext) between 100 and 2000 and credential_ciphertext ~ '^[A-Za-z0-9+/=]+$')),
  status                text not null default 'PENDING' check (status in
                          ('PENDING', 'PROVISIONING', 'RUNNING', 'LOGIN_FAILED', 'BROKER_UNSUPPORTED', 'FAILED', 'STOP_REQUESTED', 'STOPPED')),
  error_code            text check (error_code is null or error_code ~ '^[a-z0-9_]{1,60}$'),
  message               text check (char_length(message) <= 300),
  requested_at          timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  check (credential_ciphertext is null or status in ('PENDING', 'PROVISIONING'))
);
create index if not exists hosting_requests_worker_idx on public.hosting_requests (worker_id, status);
alter table public.hosting_requests enable row level security;
revoke all on public.hosting_requests from anon, authenticated;
grant all on public.hosting_requests to service_role;
grant select (id, broker_account_id, user_id, worker_id, template_id, server_name, status, error_code, message, requested_at, updated_at)
  on public.hosting_requests to authenticated;
drop policy if exists hosting_requests_own on public.hosting_requests;
create policy hosting_requests_own on public.hosting_requests for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

-- Which worker should encrypt for? An ACTIVE worker with a public key, a recent heartbeat and free capacity.
create or replace function public.hosting_public_key()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare _w record;
begin
  if auth.uid() is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select w.id, w.public_key into _w from public.execution_workers w
   where w.status = 'ACTIVE' and w.public_key is not null and w.last_heartbeat_at > now() - interval '2 minutes'
     and (select count(*) from public.hosting_requests h where h.worker_id = w.id and h.status not in ('STOPPED', 'LOGIN_FAILED', 'BROKER_UNSUPPORTED', 'FAILED'))
         < w.capacity_max
   order by (select count(*) from public.hosting_requests h where h.worker_id = w.id), w.created_at
   limit 1;
  if not found then return jsonb_build_object('available', false); end if;
  return jsonb_build_object('available', true, 'worker_id', _w.id, 'public_key', _w.public_key, 'alg', 'RSA-OAEP-256');
end $$;

-- Customer asks APEX to host their account. Ciphertext only; plaintext never reaches this function.
create or replace function public.hosting_request(_account uuid, _worker uuid, _template text, _server text, _ciphertext text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare _acc public.broker_accounts%rowtype; _cur public.hosting_requests%rowtype; _id uuid;
begin
  select * into _acc from public.broker_accounts where id = _account;
  if not found or _acc.user_id <> auth.uid() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not public.is_active_account() then raise exception 'account restricted' using errcode = '42501'; end if;
  if not exists (select 1 from public.execution_workers where id = _worker and status = 'ACTIVE' and public_key is not null) then
    raise exception 'no hosting capacity right now' using errcode = '55000';
  end if;
  if not exists (select 1 from public.broker_templates where id = _template and active) then raise exception 'unknown broker' using errcode = '22023'; end if;
  select * into _cur from public.hosting_requests where broker_account_id = _account for update;
  if found and _cur.status in ('PENDING', 'PROVISIONING', 'RUNNING', 'STOP_REQUESTED') then
    raise exception 'this account is already hosted or being set up' using errcode = '23505';
  end if;
  insert into public.hosting_requests as h (broker_account_id, user_id, worker_id, template_id, server_name, credential_ciphertext, status, error_code, message)
  values (_account, auth.uid(), _worker, _template, btrim(_server), _ciphertext, 'PENDING', null, null)
  on conflict (broker_account_id) do update set worker_id = excluded.worker_id, template_id = excluded.template_id,
    server_name = excluded.server_name, credential_ciphertext = excluded.credential_ciphertext, status = 'PENDING',
    error_code = null, message = null, requested_at = now(), updated_at = now()
  returning id into _id;
  perform public.write_audit(auth.uid(), 'hosting.requested', 'broker_account', _account::text, jsonb_build_object('template', _template, 'worker', _worker));
  return _id;
end $$;

-- Customer (or admin) stops hosting: the worker closes the terminal and wipes its folder.
create or replace function public.hosting_stop(_account uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.broker_accounts where id = _account and user_id = auth.uid()) and not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.hosting_requests set
    status = case when status = 'PENDING' then 'STOPPED' else 'STOP_REQUESTED' end,
    credential_ciphertext = null, updated_at = now()
   where broker_account_id = _account and status in ('PENDING', 'PROVISIONING', 'RUNNING', 'FAILED');
  perform public.write_audit(auth.uid(), 'hosting.stop_requested', 'broker_account', _account::text, '{}'::jsonb);
end $$;

-- ---------------- worker side (service role; the API authenticates the worker token first) ----------------
create or replace function public.worker_set_public_key(_token_hash text, _public_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _w uuid;
begin
  update public.execution_workers set public_key = _public_key, key_updated_at = now()
   where token_hash = _token_hash and status <> 'DISABLED' returning id into _w;
  if _w is null then return jsonb_build_object('ok', false, 'code', 'invalid_token'); end if;
  perform public.write_audit(null, 'worker.key_updated', 'execution_worker', _w::text, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'worker_id', _w);
end $$;

-- Claim work: PENDING → PROVISIONING (with ciphertext + a fresh bridge token), and STOP_REQUESTED jobs.
create or replace function public.worker_claim_jobs(_token_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _w public.execution_workers%rowtype; _r record; _jobs jsonb := '[]'::jsonb; _tok text; _acc public.broker_accounts%rowtype;
begin
  select * into _w from public.execution_workers where token_hash = _token_hash;
  if not found then return jsonb_build_object('ok', false, 'code', 'invalid_token'); end if;
  if _w.status = 'DISABLED' then return jsonb_build_object('ok', false, 'code', 'worker_disabled'); end if;
  for _r in select * from public.hosting_requests where worker_id = _w.id and status in ('PENDING', 'STOP_REQUESTED') order by requested_at for update skip locked loop
    select * into _acc from public.broker_accounts where id = _r.broker_account_id;
    if _r.status = 'STOP_REQUESTED' then
      _jobs := _jobs || jsonb_build_object('id', _r.id, 'kind', 'STOP', 'broker_account_id', _r.broker_account_id);
      continue;
    end if;
    update public.bridge_tokens set revoked_at = now() where broker_account_id = _r.broker_account_id and revoked_at is null;
    _tok := 'apxb_' || encode(extensions.gen_random_bytes(32), 'hex');
    insert into public.bridge_tokens (broker_account_id, user_id, token_hash, token_prefix)
    values (_r.broker_account_id, _r.user_id, encode(extensions.digest(_tok, 'sha256'), 'hex'), left(_tok, 12));
    update public.hosting_requests set status = 'PROVISIONING', updated_at = now() where id = _r.id;
    insert into public.worker_assignments (worker_id, broker_account_id, terminal_ref, status)
    values (_w.id, _r.broker_account_id, 'acc-' || replace(_r.broker_account_id::text, '-', ''), 'STARTING')
    on conflict (broker_account_id) do update set worker_id = excluded.worker_id, status = 'STARTING', restarts = 0, last_error = null;
    _jobs := _jobs || jsonb_build_object('id', _r.id, 'kind', 'START', 'broker_account_id', _r.broker_account_id,
      'terminal_ref', 'acc-' || replace(_r.broker_account_id::text, '-', ''), 'template', _r.template_id, 'server', _r.server_name,
      'login', _acc.account_number_reference, 'ciphertext', _r.credential_ciphertext, 'bridge_token', _tok);
    perform public.write_audit(null, 'hosting.claimed', 'broker_account', _r.broker_account_id::text, jsonb_build_object('worker', _w.id));
  end loop;
  return jsonb_build_object('ok', true, 'worker_id', _w.id, 'jobs', _jobs);
end $$;

-- Report the outcome. Any state other than PROVISIONING erases the ciphertext.
create or replace function public.worker_report_job(_token_hash text, _id uuid, _status text, _error_code text default null, _message text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _w uuid; _r public.hosting_requests%rowtype; _title text;
begin
  select id into _w from public.execution_workers where token_hash = _token_hash and status <> 'DISABLED';
  if _w is null then return jsonb_build_object('ok', false, 'code', 'invalid_token'); end if;
  select * into _r from public.hosting_requests where id = _id and worker_id = _w for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if _status not in ('RUNNING', 'LOGIN_FAILED', 'BROKER_UNSUPPORTED', 'FAILED', 'STOPPED') then
    return jsonb_build_object('ok', false, 'code', 'invalid_transition');
  end if;
  if not ((_r.status = 'PROVISIONING' and _status in ('RUNNING', 'LOGIN_FAILED', 'BROKER_UNSUPPORTED', 'FAILED'))
       or (_r.status = 'RUNNING' and _status in ('FAILED', 'STOPPED'))
       or (_r.status = 'STOP_REQUESTED' and _status = 'STOPPED')
       or (_r.status = 'FAILED' and _status in ('RUNNING', 'STOPPED'))) then
    return jsonb_build_object('ok', false, 'code', 'invalid_transition', 'status', _r.status);
  end if;
  update public.hosting_requests set status = _status, credential_ciphertext = null, error_code = _error_code,
         message = left(_message, 300), updated_at = now() where id = _id;
  update public.worker_assignments set status = case _status when 'RUNNING' then 'RUNNING' when 'STOPPED' then 'STOPPED' else 'FAILED' end,
         last_error = left(_message, 300), last_seen_at = now()
   where broker_account_id = _r.broker_account_id and worker_id = _w;
  if _status = 'STOPPED' then
    delete from public.worker_assignments where broker_account_id = _r.broker_account_id and worker_id = _w;
    update public.bridge_tokens set revoked_at = now() where broker_account_id = _r.broker_account_id and revoked_at is null;
  end if;
  _title := case _status when 'RUNNING' then 'Your MT5 is running on APEX' when 'LOGIN_FAILED' then 'MT5 login failed'
                         when 'BROKER_UNSUPPORTED' then 'Broker not supported yet' when 'STOPPED' then 'Hosting stopped' else 'Hosting problem' end;
  insert into public.notifications (user_id, title, message, notification_type)
  values (_r.user_id, _title, left(coalesce(_message, _status), 2000), 'ACCOUNT');
  perform public.write_audit(null, 'hosting.' || lower(_status), 'broker_account', _r.broker_account_id::text, jsonb_build_object('error', _error_code));
  return jsonb_build_object('ok', true, 'status', _status);
end $$;

revoke execute on function public.hosting_public_key(), public.hosting_request(uuid, uuid, text, text, text), public.hosting_stop(uuid) from public, anon;
grant execute on function public.hosting_public_key(), public.hosting_request(uuid, uuid, text, text, text), public.hosting_stop(uuid) to authenticated;
revoke execute on function public.worker_set_public_key(text, text), public.worker_claim_jobs(text), public.worker_report_job(text, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.worker_set_public_key(text, text), public.worker_claim_jobs(text), public.worker_report_job(text, uuid, text, text, text) to service_role;

commit;
