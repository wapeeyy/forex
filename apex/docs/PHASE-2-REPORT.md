# Phase 2 Report — Authentication & Database

## 1. Summary
Supabase Auth, profiles, owner/admin/customer roles, RLS on every table, protected routes with cookie sessions,
MT5 account **metadata**, customer pages, admin user management and a matching FastAPI layer — all verified against
a **real local Supabase stack** (supabase/postgres 15.8, GoTrue v2.177, PostgREST v12.2, Mailpit) running in Docker.
**Not yet applied to a hosted Supabase project** (no credentials in this environment — owner steps in AUTH-AND-DATABASE.md §8).

## 2. Inspection findings (before coding)
- Phase 1 present: Next.js 15 public site, design system, FastAPI skeleton (`/health`, `/v1/meta`), docs.
- Missing: any Supabase config, migrations, auth, protected routes, app/admin areas. Login/register were non-submitting previews.
- Reused: design tokens, Button/Card/Badge/Input/Label/Sheet/Accordion, AuthShell, Logo, security headers, test harness.
- Blocker resolved: no hosted Supabase → built a local Docker stack of the real components so tests are genuine.

## 3. Files
**New** — `supabase/migrations/20261127000001_phase2_auth_foundation.sql`, `…000002_admin_user_directory.sql`,
`supabase/local/{docker-compose.yml, gen-env.py, roles.sql, nginx.conf, apply-migrations.sh, templates/*.html}`,
`supabase/tests/{conftest.py, mail.py, test_rls.py, test_auth_flow.py, requirements.txt}`, `supabase/ROLLBACK-phase2.md`,
`services/api/app/{auth.py, errors.py, schemas.py, supabase.py, routers/{me,broker_accounts,admin}.py}`,
`services/api/tests/{conftest.py, test_auth_unit.py, test_api_integration.py}`,
`apps/web/middleware.ts`, `apps/web/lib/{auth.ts, validation.ts, supabase/{env,server,client,middleware}.ts, actions/{auth,app,admin,state}.ts}`,
`apps/web/app/auth/{confirm,callback,signout}/route.ts`, `apps/web/app/{forgot-password,reset-password,verify-email,unauthorized}/page.tsx`,
`apps/web/app/app/**` (layout, dashboard, auto, indicator, manual, accounts, profile, settings), `apps/web/app/admin/**` (layout, dashboard, users, users/[id], settings),
`apps/web/components/{app/{app-shell,page-parts,forms}.tsx, admin/*.tsx, auth/forms.tsx, ui/{alert,form,confirm-dialog}.tsx, site/chrome.tsx}`,
`apps/web/tests/{unit/validation.test.ts, e2e/auth.mjs}`, `docs/{AUTH-AND-DATABASE.md, PHASE-2-REPORT.md}`.

**Modified** — `apps/web/app/{layout.tsx, login/page.tsx, register/page.tsx}`, `apps/web/components/site/auth-shell.tsx`,
`apps/web/lib/{site.ts, faq.ts}`, `apps/web/{package.json, package-lock.json, next.config.ts}`,
`services/api/app/{main.py, config.py}`, `services/api/{requirements.txt, requirements-dev.txt}`, `services/api/tests/test_meta.py`,
`.env.example`, `README.md`, `docs/ARCHITECTURE.md`, `supabase/README.md`, `.github/workflows/apex-ci.yml`.

## 4. Tests actually executed (this environment, local Supabase stack)
| Suite | Result |
|---|---|
| `supabase/tests` — RLS, privileges, constraints, triggers (38) + Auth flows via GoTrue/Mailpit (18) | ✅ **56 / 56** |
| `services/api` — JWT unit (15) + API integration with real tokens (19) + meta (5) | ✅ **39 / 39** |
| `apps/web` vitest — validation, status rules, components | ✅ **38 / 38** |
| `apps/web` typecheck + production build | ✅ |
| `tests/e2e/auth.mjs` — Playwright, iPhone 15 Pro + desktop, real stack | ✅ **50 / 50** |
| `tests/e2e/smoke.mjs` — public pages | ✅ **63 / 63** |

**Bugs found by these tests and fixed:**
1. Deleting a user failed (500): audit FK `on delete set null` was blocked by the append-only trigger → trigger now allows only that exact change.
2. **Security:** risk-limit guard ran as SECURITY DEFINER so `current_user` was always `postgres` → customers could set `admin_limits`. Now SECURITY INVOKER; test proves it's blocked.
3. Disabling a user broke GoTrue (`banned_until = 'infinity'` can't be read by Go) → uses year 2999.
4. Server Component passed an icon component into a client file → moved page parts to a server-safe module.
5. Logged-in user opening a used reset link was redirected to the dashboard instead of seeing the error → fixed.

**Not executed:** GitHub Actions `supabase-integration` job (written, not run here); anything against hosted Supabase; real email delivery
(emails were captured by Mailpit, not sent to the internet); CAPTCHA (not implemented).

## 5. Mock / demo data still present
Homepage terminal preview (labelled "Demo data — not live"). The authenticated app shows **no** simulated trading data.

## 6. External configuration required (owner)
Supabase project + migrations, Auth settings (confirm email, password policy, URLs, templates, SMTP), `bootstrap_owner`, Vercel env vars — AUTH-AND-DATABASE.md §8.

## 7. Known security limitations
No MFA, no CAPTCHA, no email change flow, Supabase default rate limits only, local-only verification so far. See AUTH-AND-DATABASE.md §10.

## 8. Next
Phase 3 — trading dashboard UI (with clearly labelled demo data until the bridge connects). Not started.

## 9. Security correction — SUSPENDED accounts are read-only

**Problem (found in review):** documentation said SUSPENDED = read-only, but
(1) `profiles_update_own` only excluded DISABLED, so suspended users could edit their profile (RLS + `PATCH /api/v1/profile`);
(2) `broker_accounts_delete_own` explicitly allowed SUSPENDED (RLS + `DELETE /api/v1/broker-accounts/{id}`).

**Fix:**
- New migration `supabase/migrations/20261127000003_suspended_accounts_read_only.sql` (the applied 000001 migration was not rewritten):
  both policies now require `is_active_account()`; profiles `WITH CHECK` also requires it. SELECT policies unchanged.
- API: `PATCH /api/v1/profile` and `DELETE /api/v1/broker-accounts/{id}` now depend on `require_active` → 403 `account_restricted`.
- Web: `updateProfileAction`, `updateBrokerAccountAction`, `deleteBrokerAccountAction` refuse non-ACTIVE accounts; profile form is read-only with a notice; MT5 edit/remove controls were already hidden.
- Admin/owner rules unchanged (they act through SECURITY DEFINER functions). No policy was loosened.

**Proof the tests detect the bug:** with the old policies temporarily restored, 4 new DB tests failed; with the old API routers
temporarily restored, 3 new API tests failed. With the fix, all suites pass (numbers above).

**Deliberately still allowed for SUSPENDED:** marking own notifications as read, changing password and signing out
(security/self-service actions, not account data). Change these if you want a stricter policy.
