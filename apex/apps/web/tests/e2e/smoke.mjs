// E2E smoke test: every public route returns 200, renders the header,
// has no horizontal overflow at iPhone width, and pages with demo data show the label.
// Usage: BASE_URL=http://localhost:3000 node tests/e2e/smoke.mjs [--shots <dir>]
import { createRequire } from "node:module";
// Uses a globally installed Playwright (set NODE_PATH=$(npm root -g)) or a local one.
const { chromium, devices } = createRequire(import.meta.url)("playwright");

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const routes = ["/", "/product", "/features", "/pricing", "/about", "/faq", "/login", "/register", "/design-system"];
const shotsIdx = process.argv.indexOf("--shots");
const shots = shotsIdx > -1 ? process.argv[shotsIdx + 1] : null;

const browser = await chromium.launch();
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`); if (!ok) failed++; };

for (const [label, ctxOpts] of [["iphone", devices["iPhone 15 Pro"]], ["desktop", { viewport: { width: 1440, height: 900 }, deviceScaleFactor: shots ? 2 : 1 }]]) {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  for (const r of routes) {
    const res = await page.goto(BASE + r, { waitUntil: "networkidle" });
    check(res?.status() === 200, `[${label}] ${r} → ${res?.status()}`);
    check(await page.locator("header a[aria-label='APEX home']").count() === 1, `[${label}] ${r} header present`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(overflow <= 0, `[${label}] ${r} no horizontal scroll (overflow ${overflow}px)`);
    if (r === "/") check(await page.locator("[data-demo-label]").count() > 0, `[${label}] / demo data is labelled`);
    if (shots) {
      await page.waitForTimeout(700);
      await page.screenshot({ path: `${shots}/${label}${r === "/" ? "-home" : r.replace("/", "-")}.png`, fullPage: true });
    }
  }
  if (label === "iphone") {
    await page.goto(BASE + "/", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /open menu/i }).click();
    const dialog = page.getByRole("dialog");
    check(await dialog.isVisible(), "[iphone] mobile menu opens");
    if (shots) { await page.waitForTimeout(400); await page.screenshot({ path: `${shots}/iphone-menu.png` }); }
    await dialog.getByRole("link", { name: "Pricing" }).click();
    await page.waitForURL("**/pricing");
    check(page.url().endsWith("/pricing"), "[iphone] mobile menu navigates");
  }
  check(errors.length === 0, `[${label}] no runtime JS errors ${errors.join(" | ")}`);
  await ctx.close();
}

const res404 = await (await browser.newPage()).goto(BASE + "/does-not-exist");
check(res404?.status() === 404, "unknown route → 404");
const headRes = await fetch(BASE + "/");
check(headRes.headers.get("x-frame-options") === "DENY", "security headers set");
check(!headRes.headers.get("x-powered-by"), "x-powered-by hidden");

await browser.close();
console.log(failed ? `\n${failed} check(s) failed` : "\nAll e2e checks passed");
process.exit(failed ? 1 : 0);
