# Phase 5 — Mac MT5 validation & read-only bridge

## 1. Communication method (decision)
| Option | Works with MT5 on Mac? | Decision |
|---|---|---|
| Python `MetaTrader5` package | **No.** It talks to `terminal64.exe` over Windows IPC; MT5 for macOS runs that exe inside a Wine/CrossOver wrapper the Mac Python cannot reach. | Not used |
| MQL5 `WebRequest` from inside the terminal | **Yes, evidence:** the owner's EA v1.6 already calls `WebRequest` (`/api/ea/sync`) from MT5 on the Mac. WebRequest is part of MT5 itself, so it behaves the same under Wine as on Windows. | **Chosen** |
| Local sidecar agent + files/pipes | Possible, but adds a second process inside Wine that can die silently. | Later, Windows VPS only (Phase 8) |

**Not verified in this environment:** no MT5 terminal is available here (Linux container, no Wine, no MetaEditor). The bridge EA has **not been compiled or run**. Real-terminal testing must be done by the owner on a **demo** account (§6).

## 2. What was built
- `bridge/mql5/ApexBridgeReadOnly.mq5` — a **separate** EA (attach to its own chart). It reads terminal/account/positions and POSTs a heartbeat. It contains **no trading calls** (enforced by a static test), never reports the strategy EA state (`ea.state = null` → UI shows UNKNOWN), refuses non-HTTPS URLs (except localhost), and keeps a strictly increasing `seq` (`max(last+1, ms since epoch)`, persisted in a terminal GlobalVariable) so restarts never replay.
- The owner's EA `ea/WallStreet_SuperScalp_v1.6.mq5` is **unchanged**.
- API `POST /v1/agent/heartbeat` (`services/api/app/routers/agent.py`): `Authorization: Agent <token>`, strict schema (`docs/bridge-heartbeat.schema.json`), finite numbers only, ≤500 positions, `sent_at` within ±120 s, monotonic `seq`, token bound to MT5 login **and** server, per-token rate limit, errors logged to `bridge_errors` (never the token).
- API `GET /api/v1/broker-accounts/{id}/state` — latest snapshot + server-derived `display_state` and `freshness`.
- Migration `20261202000004_phase5_bridge_readonly.sql`: `bridge_tokens` (SHA-256 hash only, one active per account), `account_state` (latest snapshot only — no tick storage), `bridge_errors`; `create/revoke_bridge_token` (owner, ACTIVE), `bridge_ingest` (service_role only).
- Web: Trading accounts → *Create bridge token* (shown once, rotate/revoke). Dashboard/AUTO/MANUAL show real snapshots when present; connection badge derived from heartbeat age (a stored CONNECTED is never trusted alone).
- `services/agent/apex_agent/bridge_sim.py` — simulator (source `simulator`, labelled “Simulated bridge — not live” everywhere).

## 3. Status rules (unchanged, shared web + API)
fresh ≤15 s · stale 15–60 s → **UNKNOWN** · >60 s → **DISCONNECTED** · broker disconnected → **DISCONNECTED** · no `ea.state` → **UNKNOWN**. Missing data is never shown as zero.

## 4. Setup (owner, demo account only)
1. Deploy/run the API with `APEX_SUPABASE_SERVICE_ROLE_KEY` set (server only) — not done here.
2. APEX → Trading accounts → your **demo** account → *Create bridge token* → copy it.
3. MT5 → Tools → Options → Expert Advisors → *Allow WebRequest for listed URL* → add the API URL.
4. Copy `ApexBridgeReadOnly.mq5` to `MQL5/Experts/`, compile in MetaEditor, attach to **a separate chart**, set `InpApiUrl`, `InpAgentToken`, leave `InpMagicFilter = 0` (or `888444` for the owner EA only).
5. Expect a heartbeat every 5 s; the dashboard should show the demo account with source “APEX Bridge”.

## 5. Rollback
Remove the bridge EA from the chart → status becomes DISCONNECTED within 60 s. Revoke the token in APEX. DB: `drop table bridge_errors, account_state, bridge_tokens cascade; drop function create_bridge_token(uuid), revoke_bridge_token(uuid), bridge_ingest(text,jsonb), bridge_log_error(uuid,text,text,text,text);` (dev only).

## 6. Real-terminal test plan (needs your explicit go-ahead; demo account; read-only)
1. Compile bridge → no errors/warnings. 2. Attach with a wrong token → log “HTTP 401”, no crash. 3. Correct token → dashboard values equal MT5 Toolbox (balance, equity, margin, free margin, positions). 4. Disconnect internet 2 min → UNKNOWN then DISCONNECTED; reconnect → recovers, no 409 storm. 5. Restart terminal → seq continues (no 409). 6. Confirm the strategy EA kept trading normally the whole time (bridge is independent).

## 7. Mac/Wine limitations
Mac sleep / lid close stops MT5 → DISCONNECTED (by design). Wine clock drift beyond 120 s → heartbeats rejected (`clock_skew`). WebRequest is synchronous (blocks the bridge chart only, not the strategy EA's chart). `day_pl` = today's **realized** P/L in server-day terms.
