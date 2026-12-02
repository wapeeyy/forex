# Admin / owner MFA recovery (owner-only procedure)

APEX admin power needs a TOTP-verified (aal2) session. This is enforced by the database, the API and the web app.
Supabase has no built-in recovery codes, and APEX does not add any: a recovery code would be a second password that
bypasses the authenticator. Instead, recovery is a manual procedure that only the owner can carry out.

## Prevention (do once)
- Each admin/owner enrols **two** authenticators. Scan the same QR code on a phone and in a password manager (1Password, Bitwarden),
  or enrol a second factor later from a new session. Store nothing in chat or email.
- The **Supabase dashboard** account (separate login) has its own 2FA and is the break-glass account. Keep it with the owner only.

## An admin lost their authenticator
1. Verify the person **out of band**: a call or video on a number you already know. Never act on an email or chat request alone.
2. Supabase Dashboard → **Authentication → Users** → find the user → **MFA factors** → delete the TOTP factor(s).
   (SQL alternative, run by the owner in the SQL editor: `delete from auth.mfa_factors where user_id = '<uuid>';`)
3. Ask the admin to sign out everywhere, log in again, and enrol a new authenticator at `/mfa`.
4. Record it: who, when, how identity was checked (owner's own log or ticket). The new enrolment shows in Auth logs.

## The owner lost their authenticator
Same as above, done by the owner in the Supabase dashboard (break-glass account).
If the dashboard account is also lost, use Supabase support account recovery.

## If an admin device or password may be compromised
1. Owner: remove the `admin` role in APEX (Admin → Users → Revoke admin), or `owner_set_admin(user, false)`.
2. Supabase → Users → user → **Sign out of all sessions**, delete MFA factors, and send a password reset.
3. Check `audit_logs` for actions by that user since the suspected date.
