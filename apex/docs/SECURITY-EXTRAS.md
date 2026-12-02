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
- Widget on sign-up, login and forgot-password. It appears only when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set.
- The token is verified by **Supabase Auth**, not by the app, so direct calls to the Auth API are protected too.
  Setup: Supabase Dashboard → Authentication → Attack Protection → enable CAPTCHA → Turnstile → paste the **secret key**.
  The secret key never goes into the web app.
- Turn on both settings together. If Supabase CAPTCHA is on but the site key is missing, every login fails.
- The CSP allows `challenges.cloudflare.com` only when the site key is set.

## 3. Private beta invite
- `APEX_BETA_INVITE_ONLY=true` with `APEX_BETA_INVITE_CODES=code1,code2` (server only, codes of 6+ characters, constant-time compare).
- If the flag is on and no codes are set, sign-up is closed (fail closed).
- Limit: this is checked in the web app. Someone with the public anon key could call the Supabase sign-up API directly
  (CAPTCHA still applies). For strict invite-only, also set Authentication → **Allow new users to sign up = off** and invite
  users from the dashboard, or add a "before user created" Auth hook. That needs an owner decision.

## 4. Sentry
- Web (`@sentry/nextjs`): `NEXT_PUBLIC_SENTRY_DSN`. API (`sentry-sdk`): `APEX_SENTRY_DSN`. Both are off when empty.
- No PII: `sendDefaultPii=false`. Headers, cookies, request bodies and query strings are stripped. The user is reduced to an id.
  Token, password and cookie breadcrumb fields are scrubbed. No tracing, no session replay.
- No source-map upload yet. That would need `SENTRY_AUTH_TOKEN` in CI as a secret, which is an owner decision.

## 5. CI (`.github/workflows/apex-ci.yml`)
1. **Safety**: the live flag is never `true` in env/config files, there is no `NEXT_PUBLIC_*SERVICE_ROLE*`, and no `.env*` files are committed.
2. **Web**: eslint (0 warnings), tsc, vitest, build, `npm audit` (high).
3. **API**: unit tests plus the MQL5 static tests (hook included, every entry gated).
4. **Stack**: local Supabase in Docker with throw-away keys, then DB/RLS tests, API integration tests, and Playwright E2E (smoke, auth with admin TOTP, phases).
   It needs no secrets and deploys nothing.

`.gitignore` now covers `.env`, `.env.local`, `.env.development`, `.env.production`, `.env.test` and `.env.*.local`. Only `.env.example` is committed.
