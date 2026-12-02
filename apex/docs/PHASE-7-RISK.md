# Phase 7 — Position management & risk engine

## Review of Phase 6 before starting
Command system verified only through the simulator + API + local Supabase (73 API tests at the time). Not proven on a real terminal; the strategy-EA hook is not installed. The risk engine therefore never relies on a command having taken effect: it re-checks every heartbeat.

## Risk profile (per broker account)
| Key | Unit | Bounds | How it is checked |
|---|---|---|---|
| `max_daily_loss_pct` | % of day-start balance (`balance − day_pl`), realized + floating | 0.1–50 | `(day_start − equity) / day_start` |
| `max_drawdown_pct` | % below peak equity seen by APEX | 0.5–90 | `(peak − equity) / peak` |
| `max_positions` | open positions | 1–500 (integer) | count ≥ limit blocks new entries |
| `max_lot` | lots per position | 0.01–100 | largest position volume |
| `max_exposure_lots` | total open lots | 0.01–1000 | sum of volumes |
| `risk_per_trade_pct` | % of balance per trade | 0.01–10 | **not computable** from bridge data (no tick value) → always *unknown*; enforced by the EA's own inputs |

Effective limit = lowest of customer setting and admin ceiling. Customers cannot exceed or edit ceilings (DB guard + column grants + API). Admins are bounded too. All changes audited (`risk_profile.insert/update` with before/after).

## Engine (`services/api/app/risk.py`)
Pure function, runs after every accepted heartbeat and on `GET …/risk`.
- no profile / no data / data older than 15 s / bad timestamp → **UNKNOWN** (never zero risk);
- any configured check without usable data (NaN, negative volume, missing day P/L, missing peak) → that check *unknown* → decision **UNKNOWN** unless something is in breach;
- any breach → **BLOCK_NEW_ENTRIES**.
Decision changes are audited (`risk_engine.decision`). With flag `risk_auto_safe_stop` (default ON, owner can switch off) a BLOCK enqueues **one** SAFE_STOP per account/day/reason set (idempotency key) — it only blocks new entries. CLOSE_ALL is never issued automatically.

## Local enforcement (cloud loss)
`GET /v1/agent/risk-limits` → `ApexBridgeControl` writes `APEX_<login>_RISK_MAX_LOT / _MAX_POS / _MAX_DD_PCT` GlobalVariables and keeps the last values when the API is unreachable. `ApexEaHook.mqh` (not installed — needs approval) refuses NEW entries above those ceilings using a locally tracked peak equity.

## UI
`/app/risk`: decision, each check with value / limit / unit / source, stale banner (shows UNKNOWN), settings form with ceiling hints. `/admin/users/[id]`: risk ceilings per account.

## Not done / risks
- Risk per trade in money terms (needs tick value per symbol in the heartbeat).
- Peak equity starts when the bridge first reports; earlier history is unknown.
- Local enforcement depends on the unapproved hook; without it only the cloud verdict + SAFE_STOP flag exist, which the EA does not read.
- Real demo-account test plan: see PHASE-5-MT5-BRIDGE.md §6 and bridge/mql5/HOOK-INTEGRATION.md — **waiting for your instruction**.
