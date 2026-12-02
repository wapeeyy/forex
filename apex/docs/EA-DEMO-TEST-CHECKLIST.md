# Manual test — MT5 DEMO account only

**Never on a live account. Run only after the owner says go.** Live trading flag stays OFF.

## Setup
- [ ] Account type in MT5 = **Demo** (title bar / Navigator). Note login + server.
- [ ] Copy `apex/bridge/mql5/ApexEaHook.mqh` → `MQL5\Include\Apex\`; copy `ApexBridgeCommon.mqh`, `ApexCommands.mqh`, `ApexBridgeControl.mq5` → `MQL5\Experts\Apex\`.
- [ ] Copy `ApexEaHook.mqh` to `MQL5\Include\Apex\`, compile `WallStreet_SuperScalp_v1.6.mq5` (hook already wired) and `ApexBridgeControl.mq5` in MetaEditor: **0 errors**.
- [ ] Tools → Options → Expert Advisors → allow WebRequest for the APEX API URL.
- [ ] Chart 1: `ApexBridgeControl` (InpApiUrl, InpAgentToken from the app, **InpEnableCommands = true**). Chart 2: the EA (`InpApexControl = true`).
- [ ] Experts log shows `APEX hook-2.0 aktif` and the app shows the account **RUNNING** with fresh heartbeat and "hook active".

## 1. PAUSE from the app
- [ ] App → AUTO → Pause → history: *Requested* → *Received by terminal — waiting for EA* → **Confirmed by EA** (`ea_ack=<seq>;mode=2`).
- [ ] Experts log: `APEX: arahan #… diterima -> PAUSED`.
- [ ] Wait for a valid signal (or lower filters on demo): **no new L1, no new layer**; dashboard shows `APEX: PAUSED - tiada entri baru`.
- [ ] Open basket (if any) still trails / hits SL/TP normally.

## 2. SAFE_STOP from the app
- [ ] Place a demo pending order with the EA's magic (template EA) → SAFE_STOP → pending order **deleted**, then **Confirmed by EA** (`mode=3`).
- [ ] No new entries; open positions are **not closed** by APEX and keep SL/TP.
- [ ] Super Scalp: internal waiting entry ("EA tunggu entri") disappears.

## 3. RESUME
- [ ] RESUME → **Confirmed by EA** (`mode=1;entries=on`) → next valid signal opens a trade normally.

## 4. Kill the connection
- [ ] Remove `ApexBridgeControl` from its chart (or block the API URL / disconnect network).
- [ ] Within `InpApexStaleSec` (30 s): log `APEX fail-safe: tiada sambungan APEX … s`; **no new entries**.
- [ ] Open positions still managed (SL/TP/trailing).
- [ ] App shows **UNKNOWN** (15–60 s) then **DISCONNECTED** (>60 s) — never RUNNING.
- [ ] Re-attach the bridge → entries allowed again only after a fresh heartbeat.

## 5. No EA ack
- [ ] Remove the EA (keep the bridge) → send PAUSE → after ~30 s the command shows **FAILED – EA did not apply it**, never Confirmed.

## 6. Legacy panel cannot trade
- [ ] EA inputs (F7 on the chart): there is **no** `UseWebPanel`, `WebURL` or `WebKey`.
- [ ] Experts / Journal log over 10 minutes: **no** requests to `/api/ea/sync` or to `*.workers.dev`.
- [ ] F3 (Global Variables): no `WSS_<login>_WEB_PAUSE` after the EA starts (deleted on init).
- [ ] From a computer, open the old panel URL `https://forex.<subdomain>.workers.dev/admin` (from
      `apex/docs/LEGACY-PANEL-SHUTDOWN.md`): it must show a Cloudflare error (worker deleted). If it still loads, STOP and do the shutdown guide first.
- [ ] Optional, only if the old worker is still up: `curl -X POST https://forex.<subdomain>.workers.dev/api/ea/sync` → must not return `OK`/`CMD|…`.
      In MT5 nothing changes: **no new position, no close**.
- [ ] Tools → Options → Expert Advisors → WebRequest list: the old `workers.dev` URL is removed.

## 7. Licence check (only after patch 0003 is approved — skip otherwise)
- [ ] Flag `ea_licensing` OFF: `GET /v1/agent/license?ea=PAATIK_APEX_SCALP_16` → `enforced=false`; EA trades normally.
- [ ] (Owner, demo only) flag ON with no subscription: log `APEX: lesen EA tiada / tamat`; **no new entries**; positions managed. Turn the flag OFF again.

## Results (fill in — the live trading gate stays NOT READY until this is complete)
| Step | Date | MT5 build | Demo login | Pass/Fail | Evidence (screenshot file) |
|---|---|---|---|---|---|
| Setup |  |  |  |  |  |
| 1 PAUSE |  |  |  |  |  |
| 2 SAFE_STOP |  |  |  |  |  |
| 3 RESUME |  |  |  |  |  |
| 4 Kill connection |  |  |  |  |  |
| 5 No EA ack |  |  |  |  |  |
| 6 Legacy panel |  |  |  |  |  |

Record: date, MT5 build, demo login, screenshots of the app history + Experts log for each step.
