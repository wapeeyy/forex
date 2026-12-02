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

## 6. Legacy panel
- [ ] Legacy web panel is gone: no `/api/ea/sync` requests in the Experts log; an old `WSS_<login>_WEB_PAUSE` GlobalVariable is deleted on start (F3 list).

Record: date, MT5 build, demo login, screenshots of the app history + Experts log for each step.
