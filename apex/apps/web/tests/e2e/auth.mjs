// Phase 2 E2E: real browser + real local Supabase stack (GoTrue, Postgres RLS, Mailpit).
// Prereqs: supabase/local stack up, migrations applied, app running with .env.local pointing at it.
// Usage: NODE_PATH=$(npm root -g) BASE_URL=http://localhost:3000 node tests/e2e/auth.mjs [--shots dir]
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { enrolTotp, totp } from "./totp.mjs";
const { chromium, devices } = createRequire(import.meta.url)("playwright");

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const MAIL = process.env.MAILPIT_URL ?? "http://localhost:54324";
const COMPOSE = path.resolve(import.meta.dirname, "../../../../supabase/local/docker-compose.yml");
const envFile = Object.fromEntries(readFileSync(path.resolve(path.dirname(COMPOSE), ".env"), "utf8").split("\n").filter((l) => l.includes("=") && !l.startsWith("#")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const shotsIdx = process.argv.indexOf("--shots");
const shots = shotsIdx > -1 ? process.argv[shotsIdx + 1] : null;

let failed = 0, passed = 0;
const check = (ok, msg) => { console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`); ok ? passed++ : failed++; };
const sql = (q) => execFileSync("docker", ["compose", "-f", COMPOSE, "exec", "-T", "db", "psql", "-h", "localhost", "-U", "postgres", "-tAc", q], { encoding: "utf8" }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function mailLink(to, subject) {
  for (let i = 0; i < 40; i++) {
    const r = await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`)).json();
    const m = (r.messages ?? []).find((x) => x.Subject.includes(subject));
    if (m) {
      const html = (await (await fetch(`${MAIL}/api/v1/message/${m.ID}`)).json()).HTML;
      return html.match(/href="([^"]+)"/)[1].replaceAll("&amp;", "&");
    }
    await sleep(300);
  }
  throw new Error(`no "${subject}" mail for ${to}`);
}
async function shot(page, name, full = false) { if (shots) { await page.waitForTimeout(350); await page.screenshot({ path: `${shots}/${name}.png`, fullPage: full }); } }

const stamp = Date.now().toString(36);
const email = `e2e-${stamp}@apex.test`, adminEmail = `admin-${stamp}@apex.test`;
const PW = "Correct-Horse-9-Battery", PW2 = "Brand-New-Pass-42";
const browser = await chromium.launch();
const iphone = devices["iPhone 15 Pro"];

try {
  // ---------- guest ----------
  const guest = await browser.newContext(iphone);
  let page = await guest.newPage();
  await page.goto(`${BASE}/app/dashboard`);
  check(page.url().includes("/login?next=%2Fapp%2Fdashboard"), "unauthenticated /app/dashboard → /login?next=");
  await page.goto(`${BASE}/admin/users`);
  check(page.url().includes("/login"), "unauthenticated /admin → /login");

  // ---------- register: validation ----------
  await page.goto(`${BASE}/register`);
  await page.fill("#fullName", "Wafi Test");
  await page.fill("#email", "not-an-email");
  await page.fill("#password", "weak");
  await page.fill("#confirm", "different");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForSelector("#email-error");
  check(await page.locator("#email-error").isVisible(), "register: invalid email shown");
  check((await page.locator("#password-error").textContent()).includes("12 characters"), "register: weak password shown");
  check(await page.locator("#confirm-error").isVisible(), "register: password mismatch shown");
  check(await page.getByText("You must accept the Terms").isVisible(), "register: terms required");
  await shot(page, "iphone-register-errors");

  // ---------- register: success ----------
  await page.fill("#email", email);
  await page.fill("#password", PW);
  await page.fill("#confirm", PW);
  await page.check("input[name=terms]");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/verify-email?sent=1**");
  check(await page.getByText("We've sent a verification link").isVisible(), "register → verify-email page");
  await shot(page, "iphone-verify-email");
  check(sql(`select account_status from profiles p join auth.users u on u.id=p.id where u.email='${email}'`) === "PENDING_VERIFICATION", "profile created as PENDING_VERIFICATION");

  // ---------- login before verification ----------
  await page.goto(`${BASE}/login`);
  await page.fill("#email", email); await page.fill("#password", PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.getByText("Please verify your email first").waitFor();
  check(true, "login blocked until email verified");

  // ---------- invalid / tampered verification link ----------
  await page.goto(`${BASE}/auth/confirm?token_hash=deadbeef&type=email&next=/app/dashboard`);
  check(page.url().includes("/verify-email?error=invalid_link"), "tampered verification link rejected");
  await page.goto(`${BASE}/auth/confirm?token_hash=x&type=email&next=https://evil.example`);
  check(new URL(page.url()).host === new URL(BASE).host, "no open redirect via next=");

  // ---------- verify via emailed link (opened in a DIFFERENT browser context, like iPhone Mail → Safari) ----------
  const link = await mailLink(email, "Confirm");
  const other = await browser.newContext(iphone);
  page = await other.newPage();
  await page.goto(link);
  await page.waitForURL("**/app/dashboard?verified=1");
  await page.getByText("Email verified").waitFor();
  check(true, "verification link → dashboard (cross-device)");
  check(sql(`select account_status from profiles p join auth.users u on u.id=p.id where u.email='${email}'`) === "ACTIVE", "profile ACTIVE after verification");
  await shot(page, "iphone-dashboard");
  await guest.close();

  // ---------- broker accounts ----------
  await page.goto(`${BASE}/app/accounts`);
  await page.getByText("No trading accounts yet").waitFor();
  check(true, "accounts: empty state");
  await page.fill("#brokerName", "Vantage"); await page.fill("#label", "Gold scalper");
  await page.fill("#number", "12ab"); await page.fill("#server", "VantageInternational-Demo");
  await page.getByRole("button", { name: "Add account" }).click();
  await page.locator("#number-error").waitFor();
  check(true, "accounts: invalid login number rejected");
  await page.fill("#number", "51234567");
  await page.getByRole("button", { name: "Add account" }).click();
  await page.getByText("Account added").waitFor();
  check(await page.locator("[data-connection=NOT_CONNECTED]").count() === 1, "accounts: created, status NOT CONNECTED (no fake connection)");
  await page.fill("#brokerName", "Vantage"); await page.fill("#label", "Dup"); await page.fill("#number", "51234567"); await page.fill("#server", "VantageInternational-Demo");
  await page.getByRole("button", { name: "Add account" }).click();
  await page.getByText("already added this MT5 account").waitFor();
  check(true, "accounts: duplicate rejected");
  await page.reload();
  await page.getByRole("button", { name: "Edit Gold scalper" }).click();
  await page.locator("form:has(input[name=id]) #label").fill("XAU main");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByText("Account updated").waitFor();
  check(await page.getByText("XAU main").first().isVisible(), "accounts: label updated");
  await shot(page, "iphone-accounts", true);
  const cols = sql(`select string_agg(column_name, ',') from information_schema.columns where table_name='broker_accounts' and column_name ~* 'pass|secret'`);
  check(cols === "", "accounts: no password column in database");

  // ---------- profile ----------
  await page.goto(`${BASE}/app/profile`);
  await page.fill("#displayName", "Wafi"); await page.fill("#phone", "0123");
  await page.getByRole("button", { name: "Save profile" }).click();
  await page.locator("#phone-error").waitFor();
  await page.fill("#phone", "+60123456789"); await page.fill("#country", "MY");
  await page.getByRole("button", { name: "Save profile" }).click();
  await page.getByText("Profile saved").waitFor();
  check(sql(`select display_name||'|'||phone_number from profiles p join auth.users u on u.id=p.id where u.email='${email}'`) === "Wafi|+60123456789", "profile: permitted fields saved");
  await shot(page, "iphone-profile");

  // ---------- customer cannot reach admin ----------
  await page.goto(`${BASE}/admin/dashboard`);
  check(page.url().endsWith("/unauthorized"), "customer → /admin → /unauthorized");
  await page.goto(`${BASE}/admin/users`);
  check(page.url().endsWith("/unauthorized"), "customer → /admin/users → /unauthorized");

  // ---------- mobile nav ----------
  await page.goto(`${BASE}/app/dashboard`);
  await page.getByRole("button", { name: "Open navigation" }).click();
  check(await page.getByRole("dialog").getByText("Administration").count() === 0, "customer nav hides admin section");
  await shot(page, "iphone-app-menu");
  await page.getByRole("dialog").getByRole("link", { name: "Settings" }).click();
  await page.waitForURL("**/app/settings");

  // ---------- change password requires current password ----------
  await page.fill("#current", "wrong-password-1A"); await page.fill("#password", PW2); await page.fill("#confirm", PW2);
  await page.getByRole("button", { name: "Update password" }).click();
  await page.getByText("Current password is incorrect").waitFor();
  check(true, "settings: change password needs correct current password");

  // ---------- logout ----------
  await page.goto(`${BASE}/app/dashboard`);
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL("**/login?signed_out=1");
  check(true, "logout → /login");
  await page.goBack();
  await page.waitForLoadState();
  check(!page.url().includes("/app/") || page.url().includes("/login"), "back button after logout does not show private page");
  await page.goto(`${BASE}/app/accounts`);
  check(page.url().includes("/login"), "after logout /app/accounts → /login");
  const cookies = await other.cookies();
  check(!cookies.some((c) => c.name.includes("auth-token") && c.value), "auth cookies cleared on logout");

  // ---------- password reset ----------
  await page.goto(`${BASE}/forgot-password`);
  await page.fill("#email", email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await page.getByText("If an account exists").waitFor();
  check(true, "forgot password: neutral confirmation");
  await shot(page, "iphone-forgot-password");
  const reset = await mailLink(email, "Reset");
  await page.goto(reset);
  await page.waitForURL("**/reset-password");
  await page.fill("#password", PW2); await page.fill("#confirm", PW2);
  await shot(page, "iphone-reset-password");
  await page.getByRole("button", { name: "Update password" }).click();
  await page.waitForURL("**/app/dashboard?password=updated");
  check(true, "password reset → new password set");
  await page.goto(reset);
  check(page.url().includes("/forgot-password?error="), "reset link single-use (second click rejected)");
  await page.goto(`${BASE}/reset-password`);
  await other.clearCookies();
  await page.goto(`${BASE}/reset-password`);
  check(await page.getByText("invalid or has expired").isVisible(), "reset page without recovery session shows expired state");

  // ---------- wrong / new password login ----------
  await page.goto(`${BASE}/login`);
  await page.fill("#email", email); await page.fill("#password", PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.getByText("Incorrect email or password").waitFor();
  check(true, "old password rejected");
  await shot(page, "iphone-login-error");
  await page.fill("#password", PW2);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/app/dashboard");
  check(true, "login with new password");

  // ---------- session expiry: tampered cookie ----------
  const ck = (await other.cookies()).filter((c) => c.name.includes("auth-token"));
  await other.addCookies(ck.map((c) => ({ ...c, value: "base64-eyJhY2Nlc3NfdG9rZW4iOiJ4In0" })));
  await page.goto(`${BASE}/app/dashboard`);
  check(page.url().includes("/login"), "invalid/expired session cookie → /login");
  await other.close();

  // ---------- admin ----------
  const adm = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: shots ? 2 : 1 });
  page = await adm.newPage();
  await fetch(`http://localhost:54321/auth/v1/admin/users`, { method: "POST", headers: { apikey: envFile.SERVICE_ROLE_KEY, Authorization: `Bearer ${envFile.SERVICE_ROLE_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email: adminEmail, password: PW, email_confirm: true, user_metadata: { full_name: "Platform Admin" } }) });
  sql(`delete from user_roles where role='owner'`);
  sql(`select bootstrap_owner('${adminEmail}')`);
  await page.goto(`${BASE}/login`);
  await page.fill("#email", adminEmail); await page.fill("#password", PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/app/dashboard");
  check(await page.getByText("Administration").isVisible(), "owner sees admin navigation");
  await shot(page, "desktop-dashboard");
  await page.goto(`${BASE}/admin/dashboard`);
  check(page.url().includes("/mfa"), "owner without 2FA → /mfa (admin needs TOTP)");
  const secret = await enrolTotp(page);
  await page.waitForURL((u) => u.pathname === "/admin/dashboard");
  await page.getByRole("heading", { name: "Overview" }).waitFor();
  check(true, "owner opens admin overview after TOTP (aal2)");
  // a new session needs the code again (enrolled factor → verify, not re-enrol)
  const adm2 = await browser.newContext(); const p2 = await adm2.newPage();
  await p2.goto(`${BASE}/login`); await p2.fill("#email", adminEmail); await p2.fill("#password", PW);
  await p2.getByRole("button", { name: "Log in" }).click(); await p2.waitForURL("**/app/dashboard");
  await p2.goto(`${BASE}/admin/users`);
  check(p2.url().includes("/mfa") && await p2.getByRole("heading", { name: "Enter your code" }).isVisible(), "new admin session → /mfa verify (password alone is not enough)");
  await new Promise((r) => setTimeout(r, 30500 - (Date.now() % 30000)));   // a used code can't be replayed: wait for the next 30 s step
  await p2.fill("#code", totp(secret)); await p2.getByRole("button", { name: "Verify" }).click();
  await p2.waitForURL((u) => u.pathname === "/admin/users", { timeout: 15000 }); check(true, "TOTP verify → back to requested admin page");
  await adm2.close();
  await shot(page, "desktop-admin-overview", true);
  await page.goto(`${BASE}/admin/users?q=${encodeURIComponent(email)}`);
  await page.getByText(email).click();
  await page.waitForURL("**/admin/users/**");
  await page.getByRole("button", { name: "Suspend" }).click();
  await shot(page, "desktop-admin-confirm");
  await page.getByRole("dialog").getByRole("button", { name: "Suspend" }).click();
  await page.getByText("SUSPENDED", { exact: true }).first().waitFor();
  check(sql(`select account_status from profiles p join auth.users u on u.id=p.id where u.email='${email}'`) === "SUSPENDED", "admin suspends customer (DB updated)");
  check(Number(sql(`select count(*) from audit_logs a join auth.users u on u.id::text=a.resource_id where a.action='user.status_changed' and u.email='${email}'`)) === 1, "status change audited");
  await shot(page, "desktop-admin-user", true);

  // suspended customer experience
  const cust = await browser.newContext(iphone);
  const cp = await cust.newPage();
  await cp.goto(`${BASE}/login`);
  await cp.fill("#email", email); await cp.fill("#password", PW2);
  await cp.getByRole("button", { name: "Log in" }).click();
  await cp.waitForURL("**/app/dashboard");
  check(await cp.getByText("Your account is suspended").isVisible(), "suspended customer sees banner");
  await cp.goto(`${BASE}/app/accounts`);
  check(await cp.getByRole("button", { name: "Add account" }).isDisabled(), "suspended customer cannot add accounts");
  check(await cp.getByRole("button", { name: /^Remove / }).count() === 0, "suspended customer has no delete/remove control");
  check(await cp.getByRole("button", { name: /^Edit / }).count() === 0, "suspended customer has no edit control");
  check(await cp.getByText("XAU main").first().isVisible(), "suspended customer can still read own MT5 accounts");
  await shot(cp, "iphone-suspended");
  await cp.goto(`${BASE}/app/profile`);
  check(await cp.getByText("profile is read-only").isVisible(), "suspended profile shows read-only notice");
  check(await cp.locator("#fullName").isDisabled(), "suspended profile fields disabled");
  check(await cp.getByRole("button", { name: "Save profile" }).isDisabled(), "suspended profile save disabled");
  check(await cp.locator("#fullName").inputValue() === "Wafi Test", "suspended customer can still read own profile");
  await shot(cp, "iphone-suspended-profile");

  // disable → forced out
  await page.reload();
  await page.getByRole("button", { name: "Disable" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Disable" }).click();
  await page.getByText("DISABLED", { exact: true }).first().waitFor();
  await cp.goto(`${BASE}/app/dashboard`);
  check(cp.url().includes("/login"), "disabled customer is signed out on next request");
  await cp.goto(`${BASE}/login`);
  await cp.fill("#email", email); await cp.fill("#password", PW2);
  await cp.getByRole("button", { name: "Log in" }).click();
  await cp.getByText("This account has been disabled").waitFor();
  check(true, "disabled customer cannot log in");

  await page.goto(`${BASE}/admin/settings`);
  await shot(page, "desktop-admin-roles", true);
  await cust.close(); await adm.close();
} catch (e) {
  failed++;
  console.log("FAIL  unexpected:", e.message);
} finally {
  sql(`delete from user_roles where role='owner'`);
  sql(`delete from auth.users where email in ('${email}','${adminEmail}')`);
  await browser.close();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
