# APEX — Live Trading Gate

## Decision: **NOT READY**

Live trading must stay disabled. `APEX_LIVE_TRADING_ENABLED` is `false`, and the API **refuses to start** if it is set to `true`
(`check_startup_safety`, test `test_live_trading_flag_refuses_to_start`). Nothing in this report enables, deploys or performs any trade.
Even a future READY verdict would not authorise enabling live trading without your explicit written instruction.

## Blocking conditions (all must be met, in this order)
| # | Condition | Status | Owner action? |
|---|---|---|---|
| 1 | MFA (AAL2) enforced for owner/admin (SECURITY-AUDIT H-1) | ✅ in code (DB/API/web, AAL1 sweep tests) — ❌ owner not yet enrolled on 2 devices | yes — enrol |
| 2 | Bridge compiled and tested on a **demo** account: values match MT5, disconnect → UNKNOWN/DISCONNECTED, restart → no replay (PHASE-5 §6) | ❌ never run | **yes — instruct a demo test** |
| 3 | Strategy-EA hook approved, installed, Strategy-Tester results unchanged with flag never set (HOOK-INTEGRATION.md) | 🟡 approved + applied (patches 0001/0002); ❌ not compiled / Strategy-Tester not compared | **yes — compile + tester** |
| 4 | PAUSE / SAFE_STOP verified on demo: no new entries, open basket keeps SL/TP/trailing and closes normally | ❌ | yes |
| 5 | Local risk ceilings verified on demo with the cloud cut off | ❌ | yes |
| 6 | Hosted Supabase configured (migrations 1–9, email templates, SMTP, CAPTCHA, backups/PITR) and RLS suite re-run against it | ❌ | yes |
| 7 | API + web deployed to a staging environment with TLS, shared rate limiting (M-2), monitoring/alerts (DEPLOYMENT-READINESS) | 🟡 code ready (Upstash limiter, Sentry) — ❌ not deployed, no Upstash/Sentry keys | yes (accounts, approval for costs) |
| 8 | Legal/regulatory review of offering EA software to clients; risk disclosure & terms | 🟡 DRAFT pages exist — ❌ no legal review | yes |
| 9 | Incident drill: disable worker, revoke tokens, emergency SAFE_STOP across accounts | ❌ | yes |
| 10 | Position-changing commands (CLOSE_ALL etc.) — separately approved, implemented in a bridge build, demo-tested | ❌ deliberately not implemented | yes |

| 11 | Legacy Cloudflare panel undeployed + old WebKey revoked (LEGACY-PANEL-SHUTDOWN.md) | ✅ code archived/disabled — ❌ live worker not yet checked | **yes** |
| 12 | MT5 DEMO checklist results recorded (EA-DEMO-TEST-CHECKLIST.md → Results table) | ❌ empty | **yes** |

**The gate stays NOT READY until row 12 has recorded demo results for every step.** (Updated 2026-12-02.)

## What is in place (TESTED, simulator + local stack)
Confirmed-state display rules (no false RUNNING) · command idempotency, sequence, expiry, state machine and audit · CLOSE_ALL gated + refused by every bridge build · risk engine with UNKNOWN on stale data and one-shot SAFE_STOP · per-account isolation in DB, API and workers · no credentials stored.

## Main risks if this gate were skipped
1. The EA would ignore PAUSE/SAFE_STOP (hook not installed) while the UI shows "Confirmed by terminal" for the flag — users could believe entries are blocked.
2. Unverified MQL5 code (never compiled) running next to a live strategy.
3. Admin account takeover without MFA.
4. Single-instance rate limits and no production monitoring.
