// Security headers + CSP on every public page (incl. legal pages) and on protected redirects / API health.
// Usage: BASE_URL=http://localhost:3000 node tests/e2e/headers.mjs
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const pages = ["/", "/product", "/features", "/pricing", "/about", "/faq", "/terms", "/privacy", "/risk-disclosure",
  "/login", "/register", "/forgot-password", "/verify-email", "/unauthorized", "/design-system", "/app/dashboard", "/admin/dashboard", "/mfa", "/api/health"];
const need = {
  "content-security-policy": (v) => /default-src 'self'/.test(v) && /frame-ancestors 'none'/.test(v) && /object-src 'none'/.test(v) && /base-uri 'self'/.test(v) && /form-action 'self'/.test(v) && !/\*/.test(v),
  "x-frame-options": (v) => v === "DENY",
  "x-content-type-options": (v) => v === "nosniff",
  "referrer-policy": (v) => v === "strict-origin-when-cross-origin",
  "strict-transport-security": (v) => /max-age=\d{8}/.test(v),
  "permissions-policy": (v) => /camera=\(\)/.test(v),
};
let failed = 0;
for (const p of pages) {
  const r = await fetch(BASE + p, { redirect: "manual" });
  const bad = Object.entries(need).filter(([h, ok]) => !ok(r.headers.get(h) ?? "")).map(([h]) => h);
  if (r.headers.get("x-powered-by")) bad.push("x-powered-by present");
  if (p.startsWith("/app") || p.startsWith("/admin") || p === "/mfa") {
    if (!(r.status === 307 || r.status === 302)) bad.push(`expected redirect, got ${r.status}`);
  } else if (r.status !== 200) bad.push(`status ${r.status}`);
  console.log(`${bad.length ? "FAIL" : "PASS"}  ${p} ${bad.join(", ")}`);
  if (bad.length) failed++;
}
console.log(failed ? `${failed} failed` : "All header checks passed");
process.exit(failed ? 1 : 0);
