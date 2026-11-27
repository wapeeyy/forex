-- =====================================================================
-- APEX Phase 2 — Admin user directory
-- Admins need e-mail addresses, which live in auth.users (not exposed to the API).
-- These SECURITY DEFINER functions return them ONLY after re-checking is_admin().
-- =====================================================================
begin;

create or replace function public.admin_list_users(_search text default null, _limit int default 25, _offset int default 0)
returns table (
  id uuid, email text, full_name text, display_name text, account_status public.account_status,
  roles text[], email_verified_at timestamptz, last_sign_in_at timestamptz, created_at timestamptz, total_count bigint
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  _limit := least(greatest(coalesce(_limit, 25), 1), 100);
  _offset := greatest(coalesce(_offset, 0), 0);
  return query
    with base as (
      select p.id, u.email::text, p.full_name, p.display_name, p.account_status,
             coalesce((select array_agg(r.role::text order by r.role) from public.user_roles r where r.user_id = p.id), '{}') as roles,
             p.email_verified_at, u.last_sign_in_at, p.created_at
        from public.profiles p
        join auth.users u on u.id = p.id
       where _search is null or _search = ''
          or u.email ilike '%' || _search || '%'
          or p.full_name ilike '%' || _search || '%'
    )
    select b.*, count(*) over () from base b
     order by b.created_at desc
     limit _limit offset _offset;
end $$;

create or replace function public.admin_get_user(_user uuid)
returns table (
  id uuid, email text, full_name text, display_name text, account_status public.account_status, status_reason text,
  roles text[], country text, timezone text, email_verified_at timestamptz, last_sign_in_at timestamptz,
  created_at timestamptz, broker_account_count bigint
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select p.id, u.email::text, p.full_name, p.display_name, p.account_status, p.status_reason,
           coalesce((select array_agg(r.role::text order by r.role) from public.user_roles r where r.user_id = p.id), '{}'),
           p.country, p.timezone, p.email_verified_at, u.last_sign_in_at, p.created_at,
           (select count(*) from public.broker_accounts b where b.user_id = p.id)
      from public.profiles p join auth.users u on u.id = p.id
     where p.id = _user;
end $$;

revoke execute on function public.admin_list_users(text, int, int) from public, anon;
revoke execute on function public.admin_get_user(uuid) from public, anon;
grant execute on function public.admin_list_users(text, int, int) to authenticated;
grant execute on function public.admin_get_user(uuid) to authenticated;

commit;
