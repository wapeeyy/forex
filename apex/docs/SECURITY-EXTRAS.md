# Security extras — admin MFA, CAPTCHA, beta invite, Sentry, CI

Live trading stays **OFF** (`APEX_LIVE_TRADING_ENABLED=false`). Nothing here is deployed.

## 1. Admin two-factor (TOTP), required
| Layer | Rule |
|---|---|
| Database | `is_admin()` / `is_owner()` return true only for an **aal2** session (migration `20261202000011_admin_mfa_aal2.sql`). Every admin RLS policy and admin RPC depends on these, so a password-only token can't reach admin data through PostgREST either. Admin with aal1 = normal customer. |
| API | `require_roles("admin"/"owner")` → `403 mfa_required` without aal2. |
| Web | `requireAdmin()` → `/mfa?next=<page>`. First time: QR code + manual key, then a 6-digit code. Later sessions: code only. |

Supabase hosted: Authentication → Multi-Factor → **TOTP enabled** (on by default). There is no SMS.
Lost phone: the owner removes the factor in Supabase Dashboard → Authentication → Users → user → MFA factors, then the admin enrols again.
Recovery codes are not implemented (Supabase has none). **Owner should enrol two authenticator apps** (for example a phone and a password manager).

## 2. CAPTCHA (Cloudflare Turnstile)
- Widget on sign-up, login, forgot-password and resend-verification. It appears only when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set.
- The token is verified by **Supabase Auth**, not by the app, so direct calls to the Auth API are protected too.
  Setup: Supabase Dashboard → Authentication → Attack Protection → enable CAPTCHA → Turnstile → paste the **secret key**.
  The secret key never goes into the web app.
- Turn on both settings together. If Supabase CAPTCHA is on but the site key is missing, every login fails.
- The CSP allows `challenges.cloudflare.com` only when the site key is set.

## 3. Private beta invite (enforced in the database)
- DB flag `beta_invite_only` (default OFF) + `BEFORE INSERT` trigger on `auth.users` (migration `20261202000012`).
  With the flag ON, **any** new user — public sign-up or dashboard/admin API — needs `user_metadata.invite_code` matching an
  active invite (SHA-256 hash, `max_uses`, `expires_at`, `revoked_at`). Otherwise Auth returns an error and no account exists.
  The code is stripped from stored metadata.
- Invites: `select admin_create_invite('<code 10+ chars>', 'label', <max_uses>, <expires_at>)` as admin (aal2); `admin_revoke_invite(id)`.
- Web: `APEX_BETA_INVITE_ONLY=true` shows the invite field (UX only). Keep it in sync with the DB flag.

## 4. Sentry
- Web (`@sentry/nextjs`): `NEXT_PUBLIC_SENTRY_DSN`. API (`sentry-sdk`): `APEX_SENTRY_DSN`. Both are off when empty.
- No PII: `sendDefaultPii=false`. Headers, cookies, request bodies and query strings are stripped. The user is reduced to an id.
  Token, password and cookie breadcrumb fields are scrubbed. No tracing, no session replay.
- No source-map upload yet. That would need `SENTRY_AUTH_TOKEN` in CI as a secret, which is an owner decision.

## 4b. Rate limits
Web auth actions (per IP + per email / factor), API `/api/v1` (per IP), `/v1/agent/*` (per token prefix; per IP for bad tokens),
heartbeat min interval. Shared via Upstash Redis REST when configured, else per instance. Behind a proxy run uvicorn with
`--proxy-headers`. `APEX_AUTH_RATE_LIMIT_SCALE` is for CI only.

## 5. CI (`.github/workflows/apex-ci.yml`)
1. **Safety**: the live flag is never `true` in env/config files, there is no `NEXT_PUBLIC_*SERVICE_ROLE*`, and no `.env*` files are committed.
2. **Web**: eslint (0 warnings), tsc, vitest, build, `npm audit` (high).
3. **API**: unit tests plus the MQL5 static tests (hook included, every entry gated).
4. **Stack**: local Supabase in Docker with throw-away keys, then DB/RLS tests, API integration tests, and Playwright E2E (smoke, auth with admin TOTP, phases).
   It needs no secrets and deploys nothing.

`.gitignore` now covers `.env`, `.env.local`, `.env.development`, `.env.production`, `.env.test` and `.env.*.local`. Only `.env.example` is committed.
