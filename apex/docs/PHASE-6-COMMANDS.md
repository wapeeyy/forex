# Phase 6 — EA command system & confirmations

## Pre-check: what Phase 5 actually proved
Heartbeat ingestion, token auth, replay/seq, clock skew, stale/disconnected derivation — **tested with the simulator through the real API + local Supabase**. The MQL5 bridge has **not** been compiled or run on a terminal (no MT5 here). Everything below is likewise simulator-verified only.

## Model
- `ea_commands`: uuid `id`, per-account monotonic `seq` (`account_command_counters`), per-account unique `idempotency_key`, `type`, `status`, `expires_at` (TTL 15–300 s, default 60), timestamps per transition, `confirmed_state` (terminal read-back), `error_code`, `delivered_count`, `requested_by` (user / risk_engine / admin).
- State machine (enforced in `bridge_ack_command`): PENDING→ACKNOWLEDGED|FAILED · ACKNOWLEDGED→EXECUTING|CONFIRMED|FAILED · EXECUTING→CONFIRMED|FAILED · PENDING/ACKNOWLEDGED→EXPIRED (server, on expiry). Final states can't change. Same-state repeats are idempotent no-ops. **CONFIRMED requires a terminal-reported state.**
- Expired commands are never delivered; an ack that would start an expired command is refused; the bridge also checks expiry on its own clock before acting.

## Types
| Type | Effect | Touches positions? |
|---|---|---|
| START / RESUME | entry flag ON, mode RUNNING | No |
| PAUSE | entry flag OFF, mode PAUSED | No — SL/TP/basket management continue |
| SAFE_STOP | entry flag OFF, mode STOPPED until START | No — protective management stays active |
| CLOSE_ALL | separate type; owner flag `position_commands` (default **OFF**), typed confirmation `CLOSE ALL <login>`, params `{scope: account, login, magic: 888444}` | Would — **refused by every bridge build** (`FAILED not_supported`) |

## Endpoints
- User: `POST /api/v1/broker-accounts/{id}/commands` (header `Idempotency-Key`; returns **202 PENDING**), `GET …/commands`.
- Bridge: `GET /v1/agent/commands?after_seq=N[&format=lines]`, `POST /v1/agent/commands/{id}/ack`.
- DB functions: `request_ea_command` (owner + ACTIVE), `bridge_poll_commands`, `bridge_ack_command` (service_role), `owner_set_flag` (owner only). All transitions audited (`ea_command.*`).

## Retry / disconnect safety
- Browser: one idempotency key per dialog → double clicks / retries return the same command.
- Network retry of poll → same PENDING command, `delivered_count` grows, no second execution.
- Bridge persists the last processed `seq` **before** acting; only PENDING commands are ever delivered, so a crash after ACKNOWLEDGED can't cause re-execution even if the persisted seq is lost. Such a command later becomes EXPIRED (the flag change itself is idempotent).
- Bridge offline → commands expire; UI shows "Expired — not executed".

## UI (AUTO)
Buttons open a confirmation dialog. History shows **Requested — waiting for terminal** (PENDING), **Received by terminal** (ACKNOWLEDGED/EXECUTING), **Confirmed by terminal** (CONFIRMED, with the terminal read-back), Failed, Expired. Page auto-refreshes while a command is open. A warning is shown while the EA hook is not reporting.

## MQL5
`ApexBridgeControl.mq5` (+ `ApexBridgeCommon.mqh`, `ApexCommands.mqh`): commands OFF by default (`InpEnableCommands=false`); only sets GlobalVariables `APEX_<login>_ENTRIES/MODE`. `ApexEaHook.mqh` + `HOOK-INTEGRATION.md`: **proposal only, not applied to the owner's EA**.

## Risks / not done
- Without the hook the strategy EA ignores PAUSE/SAFE_STOP. Needs your approval + demo test plan in HOOK-INTEGRATION.md.
- Confirmation proves the terminal flag was set, not that the EA obeyed it; EA obedience is visible via `ea.state` from the hook.
- No real terminal test yet. No command that changes positions is implemented.
