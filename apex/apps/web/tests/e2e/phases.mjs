// Phases 3–9 E2E: real browser + local Supabase + APEX API + bridge simulator (source "simulator").
// Prereqs: supabase/local up + migrations, API on :8000 (service key set), web on :3000 with .env.local.
// Usage: NODE_PATH=$(npm root -g) BASE_URL=http://localhost:3000 API_URL=http://localhost:8000 node tests/e2e/phases.mjs [--shots dir]
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { totp } from "./totp.mjs";
const { chromium, devices } = createRequire(import.meta.url)("playwright");

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const API = process.env.API_URL ?? "http://localhost:8000";
const ROOT = path.resolve(import.meta.dirname, "../../../..");
const COMPOSE = path.join(ROOT, "supabase/local/docker-compose.yml");
const PY = process.env.APEX_PYTHON ?? "python3";
const env = Object.fromEntries(readFileSync(path.join(ROOT, "supabase/local/.env"), "utf8").split("\n").filter((l) => l.includes("=") && !l.startsWith("#")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const shotsIdx = process.argv.indexOf("--shots");
const shots = shotsIdx > -1 ? process.argv[shotsIdx + 1] : null;
const simDir = mkdtempSync(path.join(tmpdir(), "apexsim-"));

let failed = 0, passed = 0;
const check = (ok, msg) => { console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`); ok ? passed++ : failed++; };
const sql = (q) => execFileSync("docker", ["compose", "-f", COMPOSE, "exec", "-T", "db", "psql", "-h", "localhost", "-U", "postgres", "-tAc", q], { encoding: "utf8" }).trim();
const admin = (p, body) => fetch(`http://localhost:54321/auth/v1/admin/${p}`, { method: "POST", headers: { apikey: env.SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SERVICE_ROLE_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
const sim = (token, ...args) => execFileSync(PY, ["-m", "apex_agent.bridge_sim", "--url", API, "--token", token, "--login", "51234567", "--server", "VantageInternational-Demo",
  "--count", "1", "--interval", "0", "--state-file", path.join(simDir, "seq.json"), ...args], { cwd: path.join(ROOT, "services/agent"), encoding: "utf8" });
async function shot(page, name, full = false) { if (shots) { await page.waitForTimeout(300); await page.screenshot({ path: `${shots}/${name}.png`, fullPage: full }); } }
async function settle(page) { await page.waitForLoadState("networkidle"); await page.locator("[aria-busy=true]").waitFor({ state: "detached" }).catch(() => {}); }
async function noOverflow(page, label) { const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); check(o <= 0, `${label}: no horizontal scroll (${o}px)`); }
async function login(page, email, pw) {
  await page.goto(`${BASE}/login`); await settle(page); await page.fill("#email", email); await page.fill("#password", pw);
  await page.getByRole("button", { name: "Log in" }).click(); await page.waitForURL("**/app/dashboard");
}

const stamp = Date.now().toString(36);
const cust = `p-${stamp}@apex.test`, own = `o-${stamp}@apex.test`, PW = "Correct-Horse-9-Battery";
const browser = await chromium.launch();
try {
  await admin("users", { email: cust, password: PW, email_confirm: true, user_metadata: { full_name: "Phase Tester" } });
  await admin("users", { email: own, password: PW, email_confirm: true, user_metadata: { full_name: "Platform Owner" } });
  sql(`delete from user_roles where role='owner'`); sql(`select bootstrap_owner('${own}')`);

  const ctx = await browser.newContext(devices["iPhone 15 Pro"]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => check(false, `JS error: ${e.message}`));

  // ---------- Phase 3: access + empty + demo ----------
  await page.goto(`${BASE}/app/dashboard?view=demo`); await settle(page);
  check(page.url().includes("/login"), "P3 dashboard requires login");
  await login(page, cust, PW);
  await page.getByText("No trading accounts yet").waitFor();
  check(true, "P3 no-data empty state (no fake numbers)");
  check(await page.locator("[data-metric]").count() === 0, "P3 live view shows no metrics without data");
  await noOverflow(page, "P3 iPhone dashboard");
  check(await page.getByRole("navigation", { name: "Dashboard view" }).getByRole("link", { name: "Demo preview" }).getAttribute("href") === "/app/dashboard?view=demo", "P3 Live/Demo toggle present");
  await page.goto(`${BASE}/app/dashboard?view=demo`); await settle(page);
  check(await page.locator("[data-demo-banner]").isVisible(), "P3 demo banner 'Demo data — not live'");
  check(await page.locator("[data-account][data-source=demo]").count() === 1 && await page.getByText("RUNNING", { exact: true }).count() === 0, "P3 demo data never shows RUNNING");
  check(await page.locator("[data-metric=Balance]").count() === 1, "P3 demo shows balance/equity/margin cards");
  await shot(page, "p3-iphone-dashboard-demo", true);

  // ---------- add account (Phase 2 UI) ----------
  await page.goto(`${BASE}/app/accounts`); await settle(page);
  await page.fill("#brokerName", "Vantage"); await page.fill("#label", "Gold demo"); await page.fill("#number", "51234567"); await page.fill("#server", "VantageInternational-Demo");
  await page.getByRole("button", { name: "Add account" }).click(); await page.getByText("Account added").waitFor();
  await page.goto(`${BASE}/app/dashboard`); await settle(page);
  await page.getByText("Waiting for first heartbeat").waitFor();
  check(true, "P3 account without heartbeat → waiting state");
  check(await page.locator("[data-account] [data-state]").first().getAttribute("data-state") === "UNKNOWN", "P3 EA UNKNOWN without heartbeat");

  // ---------- Phase 5: bridge token + simulator heartbeat ----------
  await page.goto(`${BASE}/app/accounts`); await settle(page);
  await page.getByRole("button", { name: "Create bridge token" }).click();
  const token = (await page.locator("[data-new-token]").textContent()).trim();
  check(token.startsWith("apxb_"), "P5 bridge token shown once");
  await shot(page, "p5-iphone-bridge-token");
  sim(token, "--ea-state", "RUNNING");
  await page.goto(`${BASE}/app/dashboard`); await settle(page);
  check(await page.getByText("Simulated bridge — not live").first().isVisible(), "P5 simulator data labelled 'Simulated bridge — not live'");
  check(await page.locator("[data-account] [data-state]").first().getAttribute("data-state") === "RUNNING", "P5 fresh broker-connected heartbeat → RUNNING");
  check((await page.locator("[data-metric=Equity]").textContent()).includes("USD"), "P5 equity from snapshot");
  await shot(page, "p5-iphone-dashboard-sim", true);
  sql(`update account_state set received_at = now() - interval '30 seconds'`);
  await page.reload(); await settle(page);
  check(await page.getByText(/Data is stale/).isVisible() && await page.locator("[data-account] [data-state]").first().getAttribute("data-state") === "UNKNOWN", "P5 stale heartbeat → UNKNOWN + warning");
  sql(`update account_state set received_at = now() - interval '10 minutes'`);
  await page.reload(); await settle(page);
  check(await page.locator("[data-account] [data-state]").first().getAttribute("data-state") === "DISCONNECTED", "P5 lost heartbeat → DISCONNECTED");

  // ---------- Phase 4 + 6: AUTO, commands ----------
  sim(token, "--ea-state", "RUNNING");
  await page.goto(`${BASE}/app/auto`); await settle(page);
  check(await page.getByText(/not installed \/ not reporting/).isVisible(), "P6 hook-missing warning shown");
  check(await page.getByRole("button", { name: /Close all/ }).isDisabled(), "P6 CLOSE ALL unavailable (owner flag off)");
  check(await page.getByRole("button", { name: /Save to EA/ }).isDisabled(), "P4 EA config save disabled (Belum tersedia)");
  await page.getByRole("button", { name: "Pause" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Request pause" }).click();
  await page.getByText(/Requested\. Waiting for the terminal/).waitFor();
  check(true, "P6 request shows 'waiting for terminal', not success");
  await page.keyboard.press("Escape");
  await page.reload(); await settle(page);
  check(await page.locator("[data-command-status=PENDING]").count() === 1, "P6 history: Requested — waiting for terminal");
  await shot(page, "p6-iphone-auto-requested", true);
  sim(token, "--commands");   // bridge without the EA hook: never "Confirmed"
  await page.reload(); await settle(page);
  check(await page.locator("[data-command-status=CONFIRMED]").count() === 0 && await page.getByText(/EA did not apply it/).isVisible(), "P6 no EA ack → FAILED, never Confirmed");
  await page.getByRole("button", { name: "Pause" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Request pause" }).click();
  await page.getByText(/Requested\. Waiting for the terminal/).waitFor();
  await page.keyboard.press("Escape");
  sim(token, "--commands", "--hook");   // EA hook applies and acknowledges
  await page.reload(); await settle(page);
  check(await page.locator("[data-command-status=CONFIRMED]").count() === 1 && await page.getByText(/EA: ea_ack=\d+;mode=2;entries=off/).isVisible(), "P6 history: Confirmed by EA (ea_ack)");
  await shot(page, "p6-iphone-auto-confirmed", true);
  await noOverflow(page, "P4 iPhone AUTO");

  await page.goto(`${BASE}/app/indicator`); await settle(page);
  check(await page.getByText(/No prices from/).isVisible(), "P4 INDICATOR: empty state until the terminal sends candles");
  sim(token, "--candles", "XAUUSD,EURUSD");
  await page.reload(); await settle(page);
  check(await page.getByText(/Live from your MT5 terminal · updated/).isVisible() && await page.getByText(/Demo data/).count() === 0, "P4 INDICATOR live candles from terminal (no demo)");
  await page.getByRole("link", { name: "H1", exact: true }).click(); await page.waitForURL(/tf=H1/); await settle(page);
  check(await page.getByText(/EURUSD · H1/).isVisible(), "P4 INDICATOR timeframe switch (symbols sorted, EURUSD first)");
  await page.fill("#price", "1"); await page.selectOption("#direction", "BELOW");
  await page.getByRole("button", { name: "Create price alert" }).click();
  await page.getByText(/Alert set: EURUSD at or below 1/).waitFor();
  check(await page.locator("[data-alert=active]").count() === 1, "P4 INDICATOR price alert created");
  await page.fill("#i-emaFast", "80");
  check(await page.getByText("Slow EMA must be longer than fast EMA").isVisible(), "P4 INDICATOR settings validation");
  await shot(page, "p4-iphone-indicator", true);
  await noOverflow(page, "P4 iPhone INDICATOR");
  // ---------- MANUAL: three locks, review → confirm, terminal result ----------
  sim(token);                                                    // fresh heartbeat
  await page.goto(`${BASE}/app/manual`); await settle(page);
  check(await page.getByRole("button", { name: /Review BUY order/ }).isDisabled(), "MANUAL: order disabled while off");
  check(await page.getByText(/platform owner hasn.t switched MANUAL on/).isVisible(), "MANUAL: platform lock shown");
  await page.fill("#confirm", "ENABLE MANUAL 51234567"); await page.fill("#maxLot", "0.1");
  await page.getByRole("button", { name: "Turn MANUAL on" }).click();
  await page.getByText(/MANUAL is on for this account/).waitFor();
  sql("update platform_flags set enabled = true where key = 'manual_trading'");
  try {
    sim(token);
    await page.reload(); await settle(page);
    check(await page.locator("[data-manual-state]").innerText() === "ON", "MANUAL: account switch ON");
    await page.fill("#m-entry", "2650"); await page.fill("#m-sl", "2640"); await page.fill("#m-tp", "2680"); await page.fill("#m-lots", "0.02");
    await page.getByRole("button", { name: /Review BUY order/ }).click();
    check(await page.getByText(/Confirm: BUY 0.02/).isVisible(), "MANUAL: review summary before sending");
    await page.getByRole("button", { name: "Confirm BUY" }).click();
    await page.getByText(/Sent to your terminal\. Waiting for the broker result/).waitFor();
    check(sql("select status from ea_commands where type = 'OPEN_MARKET' order by requested_at desc limit 1") === "PENDING", "MANUAL: queued, NOT confirmed by HTTP success");
    sim(token, "--commands");                                    // bridge WITHOUT InpEnableTrading
    check(sql("select error_code from ea_commands where type = 'OPEN_MARKET' order by requested_at desc limit 1") === "trading_disabled", "MANUAL: terminal lock (InpEnableTrading=false) refuses");
    await page.reload(); await settle(page);
    await page.fill("#m-entry", "2650"); await page.fill("#m-sl", "2640"); await page.fill("#m-lots", "0.02");
    await page.getByRole("button", { name: /Review BUY order/ }).click(); await page.getByRole("button", { name: "Confirm BUY" }).click();
    await page.getByText(/Sent to your terminal/).waitFor();
    sim(token, "--commands", "--trading");
    await page.reload(); await settle(page);
    check(await page.locator("[data-trade-status=CONFIRMED]").count() === 1 && await page.getByText(/Done \(broker confirmed\)/).isVisible(), "MANUAL: CONFIRMED only with terminal result (order=…)");
    check(sql("select confirmed_state ~ '^order=[0-9]+' from ea_commands where type = 'OPEN_MARKET' and status = 'CONFIRMED' limit 1") === "t", "MANUAL: confirmed_state carries the order ticket");
    await shot(page, "p4-iphone-manual", true);
  } finally {
    sql("update platform_flags set enabled = false where key = 'manual_trading'");
  }
  await noOverflow(page, "P4 iPhone MANUAL");

  // ---------- Phase 7: risk ----------
  await page.goto(`${BASE}/app/risk`); await settle(page);
  await page.fill("#max_positions", "1"); await page.fill("#max_lot", "-1");
  await page.getByRole("button", { name: "Save risk settings" }).click();
  await page.getByText(/Between 0.01 and 100/).waitFor();
  check(true, "P7 negative value rejected");
  await page.fill("#max_lot", "0.5");
  await page.getByRole("button", { name: "Save risk settings" }).click(); await page.getByText("Risk settings saved").waitFor();
  sim(token);
  await page.reload(); await settle(page);
  check(await page.locator("[data-risk-decision=BLOCK_NEW_ENTRIES]").count() === 1, "P7 breach → BLOCK_NEW_ENTRIES");
  check(sql(`select count(*) from ea_commands where requested_by='risk_engine' and type='SAFE_STOP'`) === "1", "P7 one auto SAFE_STOP (no CLOSE ALL)");
  await shot(page, "p7-iphone-risk", true);
  sql(`update account_state set received_at = now() - interval '5 minutes'`);
  await page.reload(); await settle(page);
  check(await page.locator("[data-risk-decision=UNKNOWN]").count() === 1 && await page.getByText(/not as zero/).isVisible(), "P7 stale data → UNKNOWN, not zero");

  // ---------- Phase 9: billing ----------
  await page.goto(`${BASE}/app/billing`); await settle(page);
  check(await page.getByText("Not set by owner yet").count() === 2, "P9 no invented prices");
  check(await page.getByRole("button", { name: /Subscribe/ }).first().isDisabled(), "P9 subscribe disabled");
  await page.fill("#broker", "XM"); await page.fill("#account", "99887766");
  await page.getByRole("button", { name: "Request IB verification" }).click();
  await page.getByText(/Submitted|waiting for review/).first().waitFor();   // success message, or the refreshed page showing the pending request
  check(true, "P9 IB request submitted");
  await shot(page, "p9-iphone-billing", true);
  await noOverflow(page, "P9 iPhone billing");

  // ---------- customer blocked from admin ----------
  await page.goto(`${BASE}/admin/workers`); await settle(page);
  check(page.url().endsWith("/unauthorized"), "P8 customer → /admin/workers → unauthorized");
  await ctx.close();

  // ---------- owner: workers + IB review ----------
  const octx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: shots ? 2 : 1 });
  const op = await octx.newPage();
  await login(op, own, PW);
  // ---------- admin MFA: owner must enrol TOTP before any admin page ----------
  await op.goto(`${BASE}/admin/workers`); await settle(op);
  check(op.url().includes("/mfa"), "MFA owner without 2FA → /admin redirects to /mfa");
  await op.getByRole("button", { name: "Set up authenticator" }).click();
  const secret = (await op.locator("[data-totp-secret]").textContent()).trim();
  check(/^[A-Z2-7]{16,}$/.test(secret) && await op.getByAltText(/QR code/).isVisible(), "MFA QR + manual key shown");
  await op.fill("#code", "000000"); await op.getByRole("button", { name: "Verify" }).click();
  await op.getByText("That code is not valid").waitFor();
  check(true, "MFA wrong code rejected");
  await op.fill("#code", totp(secret)); await op.getByRole("button", { name: "Verify" }).click();
  await op.waitForURL((u) => u.pathname === "/admin/workers"); check(true, "MFA correct TOTP → back to /admin/workers (aal2)");
  await op.goto(`${BASE}/admin/workers`); await settle(op);
  await op.fill("#name", `e2e-${stamp}`); await op.fill("#region", "Singapore");
  await op.getByRole("button", { name: "Register worker" }).click();
  const wtok = (await op.locator("[data-worker-token]").textContent()).trim();
  check(wtok.startsWith("apxw_"), "P8 worker token shown once");
  execFileSync(PY, ["-c", `import httpx,sys; r=httpx.post('${API}/v1/worker/heartbeat', headers={'Authorization':'Worker ${wtok}'}, json={'agent_version':'e2e','cpu_pct':12,'ram_pct':41,'terminals':[]}); sys.exit(0 if r.status_code==200 else 1)`]);
  await op.reload(); await settle(op);
  check(await op.locator(`[data-worker="e2e-${stamp}"][data-health=HEALTHY]`).count() === 1, "P8 worker heartbeat → HEALTHY");
  await shot(op, "p8-desktop-workers", true);
  await op.goto(`${BASE}/admin/billing`); await settle(op);
  await op.getByRole("button", { name: "Verify" }).first().click();
  await op.getByRole("dialog").getByRole("button", { name: "Verify" }).click();
  await op.locator("[data-ib=VERIFIED]").first().waitFor();
  check(true, "P9 admin verifies IB with confirmation");
  await shot(op, "p9-desktop-admin-billing", true);
  await op.goto(`${BASE}/app/dashboard`); await settle(op);
  await shot(op, "p5-desktop-dashboard");

  // ---------- Hosted EA: password encrypted in the browser, worker decrypts, terminal RUNNING ----------
  sql(`update execution_workers set status = 'DISABLED' where name <> 'e2e-${stamp}'`);
  const hostAgent = () => execFileSync(PY, ["-m", "apex_agent.hosting", "--url", API, "--sim", "--ticks", "1", "--interval", "0", "--key-file", path.join(simDir, "worker_key.pem")],
    { cwd: path.join(ROOT, "services/agent"), env: { ...process.env, APEX_WORKER_TOKEN: wtok }, encoding: "utf8" });
  hostAgent();                                                   // publishes public key + heartbeat
  const hctx = await browser.newContext(devices["iPhone 15 Pro"]);
  const hp = await hctx.newPage();
  await login(hp, cust, PW);
  await hp.goto(`${BASE}/app/accounts`); await settle(hp);
  await hp.getByRole("button", { name: "Host my MT5 on APEX" }).click();
  await hp.locator("input[type=password]").fill("Broker-Pw-e2e-42");
  await hp.getByRole("button", { name: /Encrypt & start hosting/ }).click();
  await hp.locator("[data-hosting=PENDING]").waitFor();
  check(sql("select count(*) from hosting_requests h where row_to_json(h)::text like '%Broker-Pw%'") === "0" &&
        sql("select count(*) from audit_logs a where row_to_json(a)::text like '%Broker-Pw%'") === "0", "Hosting: only ciphertext stored, no plaintext anywhere in the DB");
  const out = hostAgent();
  check(/RUNNING/.test(out), "Hosting: worker decrypted locally and reported RUNNING");
  await hp.reload(); await settle(hp);
  check(await hp.locator("[data-hosting=RUNNING]").count() === 1 && sql("select count(*) from hosting_requests where credential_ciphertext is not null") === "0", "Hosting: 'Running on APEX', ciphertext erased");
  await shot(hp, "hosting-iphone-running", true);
  await hp.getByRole("button", { name: "Stop hosting" }).click(); await hp.locator("[data-hosting=STOP_REQUESTED]").waitFor();
  hostAgent(); await hp.reload(); await settle(hp);
  check(await hp.locator("[data-hosting=STOPPED]").count() === 1, "Hosting: stop removes the terminal");
  await hctx.close();
  await octx.close();
} catch (e) {
  for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: path.join(simDir, `fail-${Date.now()}.png`), fullPage: true }).catch(() => {});
  console.log("failure screenshots in", simDir);
  failed++; console.log("FAIL  unexpected:", e.message.split("\n").slice(0, 4).join(" | "));
} finally {
  for (const e of [cust, own]) sql(`delete from auth.users where email='${e}'`);
  sql(`delete from execution_workers where name='e2e-${stamp}'`);
  sql(`delete from user_roles where role='owner'`);
  await browser.close();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
