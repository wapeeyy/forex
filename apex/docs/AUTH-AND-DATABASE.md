# APEX — Authentication & Database (Phase 2)

## 1. Architecture

```
Browser / iPhone PWA
  │  HTTP-only cookies (set by @supabase/ssr) — no tokens in localStorage
  ▼
Next.js (App Router)
  ├─ middleware.ts ............ refreshes session on every request, validates it with Supabase Auth (getUser),
  │                             redirects guests away from /app and /admin, sets no-store on private pages
  ├─ lib/auth.ts .............. getSessionContext(): user + profile + roles read from the DATABASE per request
  │                             requireUser()  → login / verify-email / forced sign-out for DISABLED
  │                             requireAdmin() → /unauthorized unless admin|owner
  ├─ lib/actions/*.ts ......... Server Actions (validate → Supabase with the user's session → RLS)
  └─ app/auth/{confirm,callback,signout} route handlers
  ▼
Supabase
  ├─ Auth (GoTrue) ............ passwords, email verification, reset, sessions, refresh-token rotation, bans
  └─ Postgres ................. RLS on every table, column-level grants, SECURITY DEFINER admin functions, audit log

FastAPI (services/api) ........ same data via PostgREST using the caller's JWT → identical RLS enforcement.
                                Verifies JWT (HS256 secret or JWKS), loads roles/status from DB, returns 401/403.
                                Phase 2 needs NO service-role key anywhere.
```

Why both Next.js and FastAPI talk to Supabase: the web app uses Supabase directly (official SSR pattern, fewer hops);
FastAPI is the API for the future execution agents/mobile and enforces the same rules because both run *as the user*.

## 2. Auth flows

| Flow | Route(s) | Notes |
|---|---|---|
| Sign up | `/register` → `signUpAction` | name, email, password (12+, upper, lower, digit), confirm, terms. Existing emails get the same response (no enumeration). |
| Email verification | email link → `/auth/confirm?token_hash=…&type=email` | `verifyOtp` server-side. Works when opened on another device (iPhone Mail → Safari). Invalid/expired → `/verify-email?error=invalid_link`. |
| Resend verification | `/verify-email` | neutral message; rate-limited by Supabase. |
| Login | `/login` → `signInAction` | unverified → "verify your email" + resend link; banned → "disabled"; generic "incorrect email or password". `?next=` is same-origin only (`safeNext`). |
| Forgot password | `/forgot-password` | neutral message regardless of account existence. |
| Reset password | email link → `/auth/confirm?type=recovery` → `/reset-password` | single-use; without a recovery session the page shows "expired". Other sessions are signed out after reset. |
| Change password | `/app/settings` | requires current password (re-auth), signs out other devices. |
| Logout | `POST /auth/signout` | clears cookies, `Clear-Site-Data: "cache"`, `/login?signed_out=1`. |
| Sign out everywhere | `/app/settings` | `signOut({ scope: "global" })` with confirmation. |
| PKCE (default Supabase templates) | `/auth/callback?code=…` | kept for compatibility. |

Account status: `PENDING_VERIFICATION` (new) → `ACTIVE` (trigger on `auth.users.email_confirmed_at`) → `SUSPENDED` (**read-only**: can sign in and read own data; cannot edit profile, add/edit/delete MT5 accounts or change risk settings — enforced by RLS, API and UI) / `DISABLED` (banned in Auth, all sessions deleted, forced sign-out). Only admins/owner change status, always audited.

## 3. Schema (migrations `20261127000001`–`20261127000003`)

| Table | Purpose | Key constraints |
|---|---|---|
| `profiles` | 1:1 with `auth.users` | PK = `auth.users.id` (cascade), checks on phone (E.164), country (ISO-2), https avatar |
| `user_roles` | `owner` / `admin` / `customer` | unique (user, role); **partial unique index → only one owner** |
| `subscriptions` | plan & period (written by billing backend later) | plan ∈ standard/ib_partner; one live subscription per user; `expires_at > starts_at` |
| `broker_accounts` | MT5 **metadata only** | login 4–16 digits, server charset, platform = MT5, unique (user, platform, server, login), **no credential columns** |
| `audit_logs` | append-only event log | `action` format `noun.verb`; UPDATE/DELETE/TRUNCATE blocked by trigger for every role |
| `notifications` | in-app notifications | type enum-check; `read_at` maintained by trigger |
| `risk_profiles` | customer risk settings + admin ceilings | customer can't touch `admin_limits`; numeric settings must be ≤ limits (trigger) |

Triggers: `handle_new_user` (profile + customer role + audit, atomic with signup — a failure aborts the signup, so no orphan users),
`handle_user_email_confirmed`, `updated_at` triggers, broker account create/delete audit.

Deletion: deleting an auth user cascades to all private data; audit rows survive with `actor_user_id = null`.

## 4. Roles & permissions

| Capability | Customer | Admin | Owner |
|---|:-:|:-:|:-:|
| Own profile (permitted fields), MT5 accounts, notifications, risk settings | ✔ | ✔ | ✔ |
| Read all profiles / users directory / audit log | – | ✔ | ✔ |
| Suspend / disable / reactivate customers | – | ✔ | ✔ |
| Change another admin's status | – | – | ✔ |
| Grant / revoke admin | – | – | ✔ |
| Grant owner | – | – | – (database operator only: `select bootstrap_owner('email')`) |
| Change own role or status | – | – | – |

## 5. RLS & privileges (summary)

All tables: `revoke all from anon, authenticated`, then minimal grants. Customer-writable columns are granted **per column**:

| Table | authenticated SELECT | INSERT | UPDATE (columns) | DELETE |
|---|---|---|---|---|
| profiles | own or admin | – | full_name, display_name, avatar_url, phone_number, country, timezone (own + **ACTIVE**) | – |
| user_roles | own or admin | – | – | – |
| subscriptions | own or admin | – | – | – |
| broker_accounts | own or admin | own + ACTIVE account | broker_name, account_label, account_type, server_name (own + ACTIVE) | own + **ACTIVE** |
| audit_logs | admin | – | – | – |
| notifications | own | – | is_read (own) | – |
| risk_profiles | own or admin | own + ACTIVE (no admin_limits) | profile_name, risk_settings (own); admin_limits (admin only, trigger) | own |

Privileged functions (`SECURITY DEFINER`, `search_path=''`, re-check role inside, audited):
`admin_set_account_status`, `owner_set_admin`, `admin_list_users`, `admin_get_user`. `bootstrap_owner` and `write_audit` are not executable by any API role.
No policy uses `USING (true)`.

### Account status → what a customer can do

| Action | ACTIVE | SUSPENDED | DISABLED | PENDING_VERIFICATION |
|---|:-:|:-:|:-:|:-:|
| Sign in | ✔ | ✔ | ✖ (banned in Auth) | ✖ (email not confirmed) |
| Read own profile, roles, subscription, MT5 accounts, notifications | ✔ | ✔ | ✖ | ✖ |
| Edit profile | ✔ | ✖ | ✖ | ✖ |
| Add / edit / delete MT5 accounts | ✔ | ✖ | ✖ | ✖ |
| Create / edit / delete risk profiles | ✔ | ✖ | ✖ | ✖ |
| Mark notifications read | ✔ | ✔ | ✖ | ✖ |
| Change password / sign out everywhere | ✔ | ✔ | ✖ | ✖ |

Enforced in three layers: RLS (`is_active_account()` in the write policies — migration `20261127000003`), FastAPI (`require_active` → 403 `account_restricted`; DISABLED → 403 `account_disabled`) and the web app (server actions refuse, forms disabled, edit/remove controls hidden).

## 6. API (FastAPI, `services/api`)

All responses: `{"data": …, "meta"?: {total, limit, offset}}`; errors: `{"error": {"code", "message", "details"?}}`.
Unknown body fields are rejected (422) — e.g. `role`, `account_status`, `password`, `user_id`.

| Method | Path | Auth |
|---|---|---|
| GET | `/api/v1/users/me` | user |
| GET | `/api/v1/users/me/roles` | user |
| GET | `/api/v1/profile` | user |
| PATCH | `/api/v1/profile` | user, **ACTIVE** |
| GET | `/api/v1/subscriptions/me` | user |
| GET / POST | `/api/v1/broker-accounts` | user (POST: ACTIVE) |
| GET / PATCH / DELETE | `/api/v1/broker-accounts/{id}` | owner of the record (PATCH, DELETE: **ACTIVE**) |
| GET | `/api/v1/notifications?unread_only&limit&offset` | user |
| PATCH | `/api/v1/notifications/{id}/read` | owner of the record |
| GET | `/api/v1/admin/users?q&limit&offset` | admin/owner |
| GET | `/api/v1/admin/users/{id}` | admin/owner |
| POST | `/api/v1/admin/users/{id}/status` `{status, reason}` | admin/owner (hierarchy in DB) |
| POST | `/api/v1/admin/users/{id}/admin-role` `{grant}` | owner |
| GET | `/api/v1/admin/audit-logs` | admin/owner |

Status codes: 401 missing/invalid/expired token (`session_expired`), 403 role/status (`forbidden`, `account_disabled`, `account_restricted`, `email_not_verified`), 404 not found **or not yours**, 409 duplicate, 422 validation.

## 7. Environment variables

| Variable | Where | Secret? |
|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | web | no — used for email redirect URLs |
| `NEXT_PUBLIC_SUPABASE_URL` | web | no |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | web | no (public by design; RLS protects data) |
| `APEX_SUPABASE_URL`, `APEX_SUPABASE_ANON_KEY` | api | no |
| `APEX_SUPABASE_JWT_SECRET` | api | **yes** — only for legacy HS256 projects; leave empty for JWKS (new projects) |
| `APEX_CORS_ORIGINS` | api | no |

The service-role key is **not used** in Phase 2 and must never be put in a `NEXT_PUBLIC_*` variable.

## 8. Setting up hosted Supabase (owner actions)

1. Create a project at supabase.com (free tier).
2. **SQL Editor** → run `supabase/migrations/*.sql` in filename order (or `supabase link` + `supabase db push`).
3. **Authentication → Sign In / Providers → Email**: enable *Confirm email*. **Password**: minimum 12, require lowercase, uppercase and digits.
4. **Authentication → URL Configuration**: Site URL = your Vercel URL; add `https://<your-domain>/**` to Redirect URLs.
5. **Authentication → Emails → Templates**: paste `supabase/local/templates/confirmation.html` into *Confirm signup* and `recovery.html` into *Reset password* (they use `{{ .SiteURL }}/auth/confirm?token_hash=…`).
6. **Authentication → SMTP**: the built-in sender is heavily rate-limited (a few emails/hour) — configure a real SMTP provider (e.g. Resend/Brevo free tier) before inviting users.
7. Register your own account in the app, verify it, then in the SQL Editor: `select bootstrap_owner('you@example.com');`
8. Put the URL + anon key into Vercel env vars (Section 7).

## 9. Local development & tests

```bash
# Local Supabase (Docker): Postgres + Auth + PostgREST + Mailpit (captures emails at http://localhost:54324)
cd supabase/local
python3 gen-env.py          # random local JWT secret + keys → .env (git-ignored)
docker compose up -d
./apply-migrations.sh

# Database / RLS / Auth flow tests (56)
pip install -r ../tests/requirements.txt && pytest ../tests -q

# API tests (39; integration part needs the stack)
cd ../../services/api && pip install -r requirements-dev.txt && pytest -q

# Web: unit (38) + E2E (50 auth/RBAC, 63 public smoke)
cd ../../apps/web
printf "NEXT_PUBLIC_SITE_URL=http://localhost:3000\nNEXT_PUBLIC_SUPABASE_URL=http://localhost:54321\nNEXT_PUBLIC_SUPABASE_ANON_KEY=<ANON_KEY from supabase/local/.env>\n" > .env.local
npm test && npm run build && npm start &
NODE_PATH=$(npm root -g) node tests/e2e/auth.mjs && node tests/e2e/smoke.mjs
```

## 10. Known limitations

- Tested against a **local** Supabase stack (same Auth/PostgREST/Postgres components). Not yet applied to a hosted project — owner must do Section 8.
- Email change, MFA/2FA, OAuth logins and account self-deletion are not implemented.
- Login brute-force protection relies on Supabase Auth rate limits; no CAPTCHA yet (Supabase supports hCaptcha/Turnstile — recommended before public launch).
- Subscriptions are read-only; billing writes arrive in Phase 9.
- Broker accounts are metadata only; `connection_status` stays `NOT_CONNECTED` until the bridge (Phase 5+) updates it with a server role.
- Rollback: see `supabase/ROLLBACK-phase2.md`.
