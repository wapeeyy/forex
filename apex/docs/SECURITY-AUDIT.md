# APEX — Phase 10 Security Audit

Date: 2026-12-02 · Scope: whole repository (`apex/`), Phases 1–9, local stack only.
**No production deployment exists. Nothing was deployed, no live account was connected, no trading command was sent, `APEX_LIVE_TRADING_ENABLED` was never set to true.**

## 0. Evidence legend
| Label | Meaning |
|---|---|
| **TESTED** | covered by an automated test that was executed and passed in this environment |
| **PLANNED** | designed/documented, not implemented |
| **OWNER** | needs a manual action or decision by the owner |
| **UNPROVEN** | implemented but not verifiable here (needs MT5 / Windows / hosted services) |

## 1. Findings

| ID | Severity | Status | Finding | Location | Fix / decision | Regression test |
|---|---|---|---|---|---|---|
| H-1 | **High** | OPEN · OWNER | Owner/admin accounts have no MFA. A stolen admin password can suspend users, change risk ceilings, verify IB, manage workers; the owner can enable CLOSE_ALL flag. | Auth (Supabase), `/admin/*` | Enable Supabase TOTP MFA and require AAL2 for admin routes + privileged DB functions before release. Owner decision on rollout. | — |
| H-2 | **High** | OPEN · UNPROVEN · OWNER | MT5 side never compiled or run: `ApexBridgeReadOnly/Control.mq5`, `ApexCommands.mqh`. The strategy EA does not obey commands because the hook (`ApexEaHook.mqh`) is not installed (needs owner approval). | `bridge/mql5/*` | Demo-only test plan in `PHASE-5-MT5-BRIDGE.md §6` and `HOOK-INTEGRATION.md`. Blocks the live gate. | static: `test_bridge_mql5_static.py` (no trading calls, command order, CLOSE_ALL refused) |
| H-3 | **High** | FIXED | Vulnerable Python deps: PyJWT 2.10.1 (token verification library) and Starlette 0.46.2 (via FastAPI 0.115) — 38 advisories (pip-audit). | `services/api/requirements*.txt` | PyJWT 2.15.1, FastAPI 0.165.0 / Starlette 1.10.0, pytest 9.2.0. `pip-audit`: 0 known. | full API suite re-run (121 ✔); CI `pip-audit` step |
| H-4 | **High** | FIXED | postcss ≤8.5.22 bundled inside Next.js (XSS in stringify, source-map file read). Build-time only; first-party CSS, low exploitability. | `apps/web` | `overrides.postcss = 8.5.34`; `npm audit --omit=dev`: 0. | build + all web tests; CI `npm audit` step |
| H-5 | High (dev only) | FIXED | vitest/tinypool critical advisories (dev tooling). | `apps/web` devDeps | vitest 5.1.2; `npm audit`: 0 (prod + dev). | unit suite 76 ✔ |
| M-1 | Medium | FIXED | No Content-Security-Policy on web or API. | `next.config.ts`, `app/main.py` | Web CSP (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `form-action 'self'`, connect-src = self + Supabase). API: `default-src 'none'`. | `test_security_headers_on_api`; smoke E2E headers |
| M-2 | Medium | FIXED IN CODE (2026-12-02) · needs Upstash keys | Shared limiter (Upstash Redis REST) for `/api/v1`, `/v1/agent/*` and web auth actions; falls back to per-instance when not configured. Heartbeat min-interval + webhook limit remain per instance. | `app/ratelimit.py` | Move to a shared store (Redis/Upstash) or gateway rate limiting before running >1 instance. | `test_rate_limit`, `test_per_ip_rate_limit` |
| M-3 | Medium | OPEN · OWNER | Sign-up/login protected only by Supabase Auth rate limits; no CAPTCHA. | Auth | Enable Supabase CAPTCHA (hCaptcha/Turnstile) on hosted project. | — |
| M-4 | Medium | FIXED | Forms whose server action called `revalidatePath` could stay stuck on "Please wait…" although the action had succeeded (reproduced 3/8 runs). Users would retry → duplicate submissions. Commands were still protected by idempotency keys. | `lib/actions/app.ts`, `ea-controls.tsx`, `ib-form.tsx` | Refresh on the client after the action settles. 12/12 + 3× full E2E without hang. | `tests/e2e/phases.mjs` (P6 request, P9 IB) |
| M-5 | Medium | FIXED | All `public` functions were EXECUTE-able by `anon` via default privileges (harmless today: they return false/null for anon; dangerous for future functions). | DB | Migration `20261202000009`: revoke from PUBLIC/anon + alter default privileges. | `test_anon_cannot_execute_any_public_function`, `test_service_only_functions_not_callable_by_users` |
| M-6 | Medium | OPEN · PLANNED | Supabase SSR stores session tokens in JS-readable cookies (library design); with `script-src 'unsafe-inline'` an XSS would expose sessions. No XSS found; React escapes output; no `dangerouslySetInnerHTML`. | web | Nonce-based CSP (removes `unsafe-inline`), keep zero `dangerouslySetInnerHTML`. | grep check in CI recommended |
| M-7 | Medium | FIXED (Phase 7) | Risk settings accepted `true` as 1.0 (Pydantic coercion). | `routers/risk.py` | Strict int/float types. | `test_customer_settings_validated` |
| L-1 | Low | OPEN | Web CSP keeps `script-src 'unsafe-inline'` (Next.js hydration without nonce). | `next.config.ts` | See M-6. | — |
| L-2 | Low | ACCEPTED | `GET /auth/signout` (logout-CSRF) — needed for forced sign-out of DISABLED users. Impact: user is logged out. | `app/auth/signout/route.ts` | Accept. | — |
| L-3 | Low | FIXED | `/v1/agent/risk-limits` authenticated via the command-poll function (side effect: expiring commands). | `routers/agent.py` | Dedicated `bridge_account_for_token()` (no side effects). | `test_bridge_gets_effective_local_limits` |
| L-4 | Low | FIXED | Homepage demo terminal said "confirmed by agent · 2s ago" — could read as live. | `terminal-preview.tsx` | Now "example state (demo)"; panel carries "Demo data — not live". | `components.test.tsx` (demo label) |
| I-1 | Info | by design | API holds the Supabase service-role key; used **only** by machine endpoints (bridge, worker, webhook) after their own authentication. User endpoints act as the user (RLS). | `supabase.py` `Rest.service()` | Keep in server env only; rotate on compromise. | `test_no_service_key_or_secret_in_responses` |
| I-2 | Info | guarded | Mock payment webhook exists in code. | `routers/billing.py` | 404 unless `APEX_PAYMENTS_MODE=mock`; API refuses to start with mock payments in production. | `test_webhook_disabled_by_default`, `test_production_refuses_mock_payments_and_http_cors` |

**Critical: none found. High: 3 fixed, 2 open (H-1, H-2) → need an owner decision before any release.**

## 2. Audit areas

| # | Area | Result | Evidence |
|---|---|---|---|
| 1 | AuthN/AuthZ, RBAC, RLS, isolation | TESTED | 20/20 public tables RLS; column grants; definer functions pin `search_path`; owner/admin hierarchy; cross-user tests for profiles, accounts, snapshots, commands, risk, billing, workers (DB 78, API 121, E2E 50+41) |
| 2 | Secrets, env, credentials, logs | TESTED | no secrets in tracked files or git history (scan of patterns + actual local secret values); `.env*` ignored; tokens stored as SHA-256; bridge errors log a 12-char prefix only; no credential columns (`test_no_plaintext_secret_columns`); no broker password anywhere |
| 3 | API validation, rate limits, CORS, headers, deps | TESTED / M-2 open | strict Pydantic (`extra=forbid`, finite numbers), body limit 256 KB, CORS explicit origins (https enforced in production), headers + CSP, `npm audit` 0, `pip-audit` 0 |
| 4 | Commands: auth, idempotency, expiry, replay, audit | TESTED (simulator) | `test_commands.py` (15), `test_workers.py::test_terminal_restart_does_not_reexecute_commands` |
| 5 | Risk engine, safe-stop, disconnect behaviour | TESTED (simulator) / UNPROVEN on terminal | `test_risk_unit.py`, `test_risk_api.py`, DB risk tests; local enforcement depends on unapproved hook (H-2) |
| 6 | Heartbeat stale/disconnected, no false RUNNING | TESTED | web `status.test.ts`, `dashboard.test.tsx`; API `test_status_unit.py`, `test_stale_and_disconnected_derivation`; E2E P5 |
| 7 | Backup, restore, migrations, rollback | TESTED (local) | full `pg_dump` → restore into a new DB: identical tables/RLS/policies/functions/grants/rows; migrations re-runnable (idempotent apply twice); rollback notes in `ROLLBACK.md` |
| 8 | Unit/integration/E2E/security/failure tests | TESTED | see §3 |
| 9 | Deployment readiness, monitoring, IR, recovery | PLANNED / OWNER | `DEPLOYMENT-READINESS.md` |
| 10 | Demo data never mistaken for live | TESTED | demo label on every demo/simulated surface; demo never RUNNING; simulator labelled "Simulated bridge — not live"; E2E P3/P4/P5 |

## 3. Test results (executed 2026-12-02, local stack)
| Suite | Result |
|---|---|
| Supabase DB/RLS/auth flows (`supabase/tests`) | **78 / 78** |
| API unit + integration (`services/api/tests`) | **121 / 121** |
| Web unit (vitest) | **76 / 76** |
| Web typecheck + production build | ✔ |
| E2E auth/RBAC (`tests/e2e/auth.mjs`) | **50 / 50** (2 consecutive runs) |
| E2E phases 3–9 (`tests/e2e/phases.mjs`) | **41 / 41** (3 consecutive runs after M-4 fix) |
| E2E public smoke (`tests/e2e/smoke.mjs`) | **63 / 63** |
| Dependency audit | npm 0 · pip-audit 0 |
| Backup/restore drill | identical structure + data |

## 4. Not verified (needs real systems)
MT5 compile/run (Mac Wine and Windows), the EA hook, Windows supervisor driver, hosted Supabase settings (email templates, SMTP, MFA, CAPTCHA), Vercel/API hosting, real payment provider, GitHub Actions CI (workflow written, not run here).
