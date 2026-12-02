-- =====================================================================
-- APEX — EA acknowledgement required for CONFIRMED (no table/column changes)
-- A command may only become CONFIRMED when the bridge reports `ea_ack=<seq>`, i.e. the strategy EA's
-- ApexEaHook applied it. A bridge that only set a terminal flag can no longer make the UI say "Confirmed".
-- Rollback: re-run bridge_ack_command from 20261202000005 (removes the extra check).
-- =====================================================================
begin;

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
  -- Phase 11: CONFIRMED only after the strategy EA itself applied the command (hook ack for this exact seq).
  if _status = 'CONFIRMED' and _confirmed_state !~ ('(^|;)ea_ack=' || _c.seq::text || '(;|$)') then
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
  return jsonb_build_object('ok', true, 'status', _status);
end $$;

revoke execute on function public.bridge_ack_command(text, uuid, public.ea_command_status, text, text, text) from public, anon, authenticated;
grant execute on function public.bridge_ack_command(text, uuid, public.ea_command_status, text, text, text) to service_role;

commit;
