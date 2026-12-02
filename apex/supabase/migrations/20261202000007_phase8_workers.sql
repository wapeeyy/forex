-- =====================================================================
-- APEX Phase 8 — Execution workers (VPS supervisors) — registration, health, assignments
-- * One worker token per worker (SHA-256 stored, plain token returned once).
-- * One broker account → at most one worker (UNIQUE). One terminal per assignment.
-- * Capacity enforced on assignment. DISABLED workers cannot heartbeat.
-- * Workers have NO command or trading path: commands stay with each terminal's bridge (Phase 6).
-- * No credential columns. Admin-only visibility. All admin actions audited.
-- =====================================================================
begin;

create table if not exists public.execution_workers (
  id                uuid primary key default gen_random_uuid(),
  name              text not null unique check (name ~ '^[a-z0-9-]{3,40}$'),
  region            text not null check (char_length(region) between 2 and 40),
  os                text not null check (os in ('windows', 'sim')),
  capacity_max      integer not null check (capacity_max between 1 and 100),
  status            text not null default 'ACTIVE' check (status in ('ACTIVE', 'DRAINING', 'DISABLED')),
  token_hash        text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  token_prefix      text not null,
  last_heartbeat_at timestamptz,
  cpu_pct           numeric(5, 1) check (cpu_pct is null or cpu_pct between 0 and 100),
  ram_pct           numeric(5, 1) check (ram_pct is null or ram_pct between 0 and 100),
  disk_free_gb      numeric(10, 1) check (disk_free_gb is null or disk_free_gb >= 0),
  agent_version     text check (agent_version is null or char_length(agent_version) <= 20),
  created_at        timestamptz not null default now(),
  decommissioned_at timestamptz
);

create table if not exists public.worker_assignments (
  id                uuid primary key default gen_random_uuid(),
  worker_id         uuid not null references public.execution_workers (id) on delete restrict,
  broker_account_id uuid not null unique references public.broker_accounts (id) on delete cascade,
  terminal_ref      text not null check (terminal_ref ~ '^[A-Za-z0-9_-]{4,64}$'),
  status            text not null default 'ASSIGNED' check (status in ('ASSIGNED', 'STARTING', 'RUNNING', 'STOPPED', 'FAILED')),
  restarts          integer not null default 0 check (restarts >= 0),
  last_error        text check (last_error is null or char_length(last_error) <= 300),
  last_seen_at      timestamptz,
  assigned_at       timestamptz not null default now(),
  constraint worker_assignments_terminal_unique unique (worker_id, terminal_ref)
);
create index if not exists worker_assignments_worker_idx on public.worker_assignments (worker_id);

create or replace function public.admin_create_worker(_name text, _region text, _os text, _capacity int)
returns text language plpgsql security definer set search_path = '' as $$
declare _token text;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  _token := 'apxw_' || encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.execution_workers (name, region, os, capacity_max, token_hash, token_prefix)
  values (_name, _region, _os, _capacity, encode(extensions.digest(_token, 'sha256'), 'hex'), left(_token, 12));
  perform public.write_audit(auth.uid(), 'worker.created', 'worker', _name, jsonb_build_object('region', _region, 'os', _os, 'capacity', _capacity));
  return _token;
end $$;

create or replace function public.admin_set_worker_status(_worker uuid, _status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if _status not in ('ACTIVE', 'DRAINING', 'DISABLED') then raise exception 'invalid status' using errcode = '22023'; end if;
  update public.execution_workers set status = _status,
         decommissioned_at = case when _status = 'DISABLED' then coalesce(decommissioned_at, now()) else null end
   where id = _worker;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  perform public.write_audit(auth.uid(), 'worker.status_changed', 'worker', _worker::text, jsonb_build_object('to', _status));
end $$;

create or replace function public.admin_assign_account(_account uuid, _worker uuid)
returns public.worker_assignments language plpgsql security definer set search_path = '' as $$
declare _w public.execution_workers%rowtype; _used int; _row public.worker_assignments;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into _w from public.execution_workers where id = _worker for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  if _w.status <> 'ACTIVE' then raise exception 'worker is not accepting assignments (%)', _w.status using errcode = '22023'; end if;
  select count(*) into _used from public.worker_assignments where worker_id = _worker;
  if _used >= _w.capacity_max then raise exception 'worker at capacity (%/%)', _used, _w.capacity_max using errcode = '54000'; end if;
  if not exists (select 1 from public.broker_accounts where id = _account) then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.worker_assignments (worker_id, broker_account_id, terminal_ref)
  values (_worker, _account, 't_' || replace(left(_account::text, 18), '-', ''))
  returning * into _row;    -- UNIQUE(broker_account_id): an account cannot be on two workers
  perform public.write_audit(auth.uid(), 'worker.account_assigned', 'broker_account', _account::text, jsonb_build_object('worker', _worker));
  return _row;
end $$;

create or replace function public.admin_unassign_account(_account uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.worker_assignments where broker_account_id = _account;
  perform public.write_audit(auth.uid(), 'worker.account_unassigned', 'broker_account', _account::text, '{}'::jsonb);
end $$;

-- Worker heartbeat: metrics + status of ITS OWN terminals only. Returns the desired assignments.
create or replace function public.worker_heartbeat(_token_hash text, _p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _w public.execution_workers%rowtype; t jsonb; _out jsonb;
begin
  select * into _w from public.execution_workers where token_hash = _token_hash;
  if not found then return jsonb_build_object('ok', false, 'code', 'invalid_token'); end if;
  if _w.status = 'DISABLED' then return jsonb_build_object('ok', false, 'code', 'worker_disabled'); end if;
  update public.execution_workers set last_heartbeat_at = now(),
     cpu_pct = (_p ->> 'cpu_pct')::numeric, ram_pct = (_p ->> 'ram_pct')::numeric,
     disk_free_gb = (_p ->> 'disk_free_gb')::numeric, agent_version = left(_p ->> 'agent_version', 20)
   where id = _w.id;
  for t in select * from jsonb_array_elements(coalesce(_p -> 'terminals', '[]'::jsonb)) loop
    update public.worker_assignments set
       status = t ->> 'status', restarts = coalesce((t ->> 'restarts')::int, restarts),
       last_error = left(t ->> 'error', 300), last_seen_at = now()
     where worker_id = _w.id and terminal_ref = t ->> 'terminal_ref';   -- other workers' terminals are silently ignored
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('terminal_ref', terminal_ref, 'broker_account_id', broker_account_id) order by assigned_at), '[]'::jsonb)
    into _out from public.worker_assignments where worker_id = _w.id;
  return jsonb_build_object('ok', true, 'worker_id', _w.id, 'status', _w.status, 'capacity_max', _w.capacity_max, 'assignments', _out);
end $$;

revoke all on public.execution_workers, public.worker_assignments from anon, authenticated;
grant select (id, name, region, os, capacity_max, status, token_prefix, last_heartbeat_at, cpu_pct, ram_pct, disk_free_gb, agent_version, created_at, decommissioned_at)
  on public.execution_workers to authenticated;
grant select on public.worker_assignments to authenticated;
grant all on public.execution_workers, public.worker_assignments to service_role;

revoke execute on function public.admin_create_worker(text, text, text, int), public.admin_set_worker_status(uuid, text),
  public.admin_assign_account(uuid, uuid), public.admin_unassign_account(uuid) from public, anon;
grant execute on function public.admin_create_worker(text, text, text, int), public.admin_set_worker_status(uuid, text),
  public.admin_assign_account(uuid, uuid), public.admin_unassign_account(uuid) to authenticated;
revoke execute on function public.worker_heartbeat(text, jsonb) from public, anon, authenticated;
grant execute on function public.worker_heartbeat(text, jsonb) to service_role;

alter table public.execution_workers enable row level security;
alter table public.worker_assignments enable row level security;
drop policy if exists execution_workers_admin on public.execution_workers;
create policy execution_workers_admin on public.execution_workers for select to authenticated using ((select public.is_admin()));
drop policy if exists worker_assignments_admin on public.worker_assignments;
create policy worker_assignments_admin on public.worker_assignments for select to authenticated using ((select public.is_admin()));

commit;
