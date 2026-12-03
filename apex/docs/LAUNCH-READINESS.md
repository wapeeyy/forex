# APEX — launch readiness (2026-12-02)

**Live trading: OFF.** `APEX_LIVE_TRADING_ENABLED=false`; the API refuses to start if it is true. Gate: **NOT READY** (`LIVE-TRADING-GATE.md`).
This file is the single checklist. Tick items with a date and initials.

## 1. DONE IN CODE (tested locally — CI runs the same checks)
- [x] Legacy remote-trade path removed. The Cloudflare panel is archived (`archive/`, DO NOT DEPLOY). `/api/ea/sync` and the admin BUY/SELL/CLOSE routes return 410, `addCmd()` refuses everything, and there is no `wrangler.toml` or deploy script. The EA has no `WebSync`/`WebExec`/`UseWebPanel`/`WebKey`.
- [x] CI guard (`test_repo_guards.py`) fails if these come back outside `archive/`: `/api/ea/sync`, `WebExec`, `WebSync`, `UseWebPanel`, `WebKey`, `WebURL`, `x-ea-key`, Telegram `getUpdates`, any wrangler config or deploy step, or an ungated `OrderSend`/`trade.*` entry.
- [x] Deploy kit `apex/deploy/` (Docker + Caddy HTTPS + Supabase hosted): `vps-setup.sh`, `db.sh` (migrate/owner/beta/invite), `deploy.sh` (refuses live flag / placeholder values). Tested locally end-to-end. Steps: `apex/deploy/README.md`.
- [x] INDICATOR live (candles from the terminal + price alerts), MANUAL (3 locks, SL required, broker-confirmed; bridge patch 0004 awaiting owner approval), Host on APEX (browser-encrypted credentials, worker-only decryption; Windows driver UNTESTED — `apex/deploy/HOSTING-WINDOWS.md`).
- [x] Every EA under `ea/` (Paatik Apex EA v1.6 and the template) passes the guard:
  - hook included;
  - `ApexHookInit` in OnInit and `ApexHookTick` in OnTick and OnTimer, with a timer;
  - every entry gated by `ApexEntriesAllowed`;
  - `ApexSafeStopActive` handled, and pending orders cancelled when an EA places them;
  - fail-safe on a stale bridge, and EA ack required for "Confirmed by EA".
- [x] New EAs only from `ea/templates/ApexEA_Template.mq5` (README + guard).
- [x] Admin TOTP MFA required in the DB (`is_admin()`/`is_owner()` need aal2), the API (`mfa_required`) and the web (`/mfa`). AAL1 sweep tests cover every DB function, policy and RLS table, plus every admin API route. Recovery procedure: `MFA-RECOVERY.md`.
- [x] Beta invite-only enforced **in the database**: flag `beta_invite_only`, a trigger on `auth.users`, and hashed invites created with `admin_create_invite`. A direct Auth API sign-up without a valid invite gets no account.
- [x] Turnstile on sign-up, login, forgot-password and resend-verification. A startup warning and `GET /api/health` report a site key vs Supabase CAPTCHA mismatch.
- [x] Rate limits:
  - API `/api/v1` per IP;
  - `/v1/agent/*` per token, plus per IP for bad tokens;
  - heartbeat minimum interval;
  - auth server actions per IP and per email;
  - MFA verify per factor.
  All use the shared Upstash store when it is configured; otherwise they fall back to per-instance limits.
- [x] EA licensing stub: `bridge_ea_license`, `GET /v1/agent/license`, catalogue/entitlement/slot tables. Flag `ea_licensing` is **OFF**. The MQL side is patch 0003, **not applied**.
- [x] Secrets:
  - gitleaks found no leaks in any of the 35 commits;
  - `.env*.example` holds placeholders only (guard test);
  - no service-role key in the browser bundle (CI check);
  - npm audit and pip-audit report 0 known vulnerabilities.
- [x] Logs and Sentry: no tokens, passwords or PII. Sentry is off without a DSN. Headers, cookies, bodies, query strings and stack locals are dropped, and the user is reduced to an id.
- [x] CSP and security headers verified on every page, including `/terms`, `/privacy`, `/risk-disclosure`, `/mfa` and `/api/health` (`tests/e2e/headers.mjs`).
- [x] Bridge token rotation and revocation: an old or revoked token gets 401 on every agent endpoint (test).

## 2. NEEDS OWNER ACTION IN DASHBOARDS
- [ ] **Cloudflare**: old `forex` worker deleted, workers.dev and routes off, Git build disconnected (`LEGACY-PANEL-SHUTDOWN.md` A–C).
- [ ] **Old WebKey / EA_KEY revoked**, and the old `.ex5` and WebRequest URL removed from every terminal (shutdown guide D).
- [ ] **Supabase → Attack Protection → CAPTCHA ON** (Turnstile + secret key), with `NEXT_PUBLIC_TURNSTILE_SITE_KEY` set in the web env. Check that `GET /api/health` returns `"captcha":"ok"`.
- [ ] **TOTP enrolled on 2 devices** for the owner and every admin.
- [ ] **Public sign-up**: during the beta either turn ON `beta_invite_only` (SQL: `select owner_set_flag('beta_invite_only', true)` as the owner, with aal2) and set `APEX_BETA_INVITE_ONLY=true` in the web env, or set Supabase → Auth → "Allow new users to sign up" = OFF.
- [ ] **Sentry DSN** set (`NEXT_PUBLIC_SENTRY_DSN`, `APEX_SENTRY_DSN`), and an alert rule created.
- [ ] **Upstash Redis** created, with URL and token set for the web (`UPSTASH_*`) and the API (`APEX_UPSTASH_*`), before running more than one instance.
- [ ] Behind a proxy or load balancer: start the API with `uvicorn --proxy-headers --forwarded-allow-ips=<proxy>` so limits use the real client IP.
- [ ] Hosted Supabase: migrations 1–13 applied, RLS test suite re-run against it, backups/PITR on, SMTP and email templates set.
- [ ] Never set `APEX_AUTH_RATE_LIMIT_SCALE` in production (test only).

## 3. NEEDS LEGAL REVIEW
- [ ] `/terms`, `/privacy`, `/risk-disclosure` (all DRAFT): legal entity, governing law, refund and cancellation, data retention period, privacy contact, processor list and hosting regions, liability cap.
- [ ] Whether offering EA software to clients (and IB relationships) needs a licence or disclosure in each country served.
- [ ] Add-on EA pricing, refunds and downgrade terms (`EA-LICENSING-DESIGN.md`) before payments go live.

## 4. NEEDS DEMO TEST RESULTS (MT5 DEMO only, `EA-DEMO-TEST-CHECKLIST.md`)
- [ ] Compile in MetaEditor: EA v1.6, template, ApexBridgeControl. 0 errors (never compiled here).
- [ ] Strategy Tester: v1.6 results unchanged vs pre-APEX build, same period and settings.
- [ ] PAUSE / SAFE_STOP / RESUME each show "Confirmed by EA", block entries as expected and leave positions managed.
- [ ] Kill the connection: fail-safe blocks entries within 30 s, and the app shows UNKNOWN → DISCONNECTED.
- [ ] No EA attached: the command fails with `ea_no_ack`.
- [ ] Legacy panel: no `/api/ea/sync` traffic, and the old URL is dead (step 6).
- [ ] Results table filled in. **Until then the live trading gate stays NOT READY.**

## Owner approvals still open
- [ ] Patch `ea/patches/0003-hook-ea-licence-gate.patch` (licence check in hook + bridge). Diff is in the file; not applied.
- [ ] CLOSE_ALL stays disabled: flag `position_commands` OFF and every bridge build refuses it. Changing that needs a separate decision.
