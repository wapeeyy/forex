// WallStreet AI - website isyarat berbayar + panel admin EA
//  /           : app pelanggan (daftar, langganan, isyarat, statistik, notifikasi)
//  /admin      : panel admin (kawal EA, pelanggan, bayaran, tetapan)
//  /api/ea/... : EA MT5 (kunci EA_KEY)
import APP from "./app.html";
import ADMIN from "./admin.html";
import ICON from "./icon.png";
import SND_SIGNAL from "./snd/signal.m4a";
import SND_TP from "./snd/tp.m4a";
import SND_PROFIT from "./snd/profit.m4a";
import SND_SL from "./snd/sl.m4a";
import SND_LAYER from "./snd/layer.m4a";
import SND_WARN from "./snd/warn.m4a";
import SND_CUT from "./snd/cutearly.m4a";
import SND_LOCK from "./snd/lock.m4a";
import F300 from "./font/inter-300.woff2";
import F400 from "./font/inter-400.woff2";
import F500 from "./font/inter-500.woff2";
import F600 from "./font/inter-600.woff2";
const SOUNDS = { signal: SND_SIGNAL, tp: SND_TP, profit: SND_PROFIT, sl: SND_SL, layer: SND_LAYER, warn: SND_WARN, cutearly: SND_CUT, lock: SND_LOCK };
const FONTS = { 300: F300, 400: F400, 500: F500, 600: F600 };
import { safeEqual, hmac } from "./lib.js";
export { Hub } from "./hub.js";

const ADMIN_DAYS = 30;

const SW = `
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  e.waitUntil((async () => {
    let m = { title: "Isyarat baru", body: "Buka app untuk lihat", tag: "x" };
    try { const r = await fetch("/api/push/latest", { credentials: "include", cache: "no-store" }); if (r.ok) m = await r.json(); } catch {}
    await self.registration.showNotification(m.title, { body: m.body, tag: m.tag, renotify: true, icon: "/icon.png", badge: "/icon.png", vibrate: [200, 100, 200] });
  })());
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) { if ("focus" in c) return c.focus(); }
    return self.clients.openWindow("/");
  })());
});
`;

const HDR = { "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", ...HDR, ...headers } });
}
function html(body) {
  return new Response(body, { headers: { "content-type": "text/html; charset=utf-8", "x-frame-options": "DENY", ...HDR } });
}
function getCookie(req, name) {
  const m = (req.headers.get("cookie") || "").match(new RegExp("(?:^|;\\s*)" + name + "=([^;]+)"));
  return m ? m[1] : null;
}
function setCookie(name, value, maxAge) {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
async function body(req) {
  try { return await req.json(); } catch { return {}; }
}

// sesi admin = "<tamat>.<hmac>" (tukar PANEL_PASSWORD = semua sesi admin terbatal)
async function adminSession(env) {
  const exp = Date.now() + ADMIN_DAYS * 86400_000;
  return `${exp}.${await hmac("adm:" + env.PANEL_PASSWORD, String(exp))}`;
}
async function isAdmin(req, env) {
  const v = getCookie(req, "fx_a");
  if (!v) return false;
  const [exp, sig] = v.split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return safeEqual(sig, await hmac("adm:" + env.PANEL_PASSWORD, exp));
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname, method = req.method;
    if (!env.PANEL_PASSWORD || !env.EA_KEY) {
      return new Response("Setup belum lengkap: set rahsia PANEL_PASSWORD dan EA_KEY di Cloudflare (Settings > Variables and Secrets).", { status: 500 });
    }
    const hub = env.HUB.get(env.HUB.idFromName("main"));
    const ip = req.headers.get("cf-connecting-ip") || "x";
    const ua = req.headers.get("user-agent") || "";

    // ---- halaman & aset
    if (method === "GET") {
      if (path === "/") { await hub.setOrigin(url.origin); return html(APP); }
      if (path === "/admin") return html(ADMIN);
      if (path === "/sw.js") return new Response(SW, { headers: { "content-type": "text/javascript", ...HDR } });
      let m = path.match(/^\/snd\/(signal|tp|profit|sl|layer|warn|cutearly|lock)\.m4a$/);
      if (m) return new Response(SOUNDS[m[1]], { headers: { "content-type": "audio/mp4", "cache-control": "public, max-age=86400" } });
      m = path.match(/^\/font\/inter-(300|400|500|600)\.woff2$/);
      if (m) return new Response(FONTS[m[1]], { headers: { "content-type": "font/woff2", "cache-control": "public, max-age=604800" } });
      if (path === "/icon.png") return new Response(ICON, { headers: { "content-type": "image/png", "cache-control": "public, max-age=86400" } });
      if (path === "/manifest.json") {
        const s = (await hub.publicData()).settings;
        return json({ name: s.brand, short_name: s.brand, start_url: "/", display: "standalone", background_color: "#ffffff",
          theme_color: "#ffffff", icons: [{ src: "/icon.png", sizes: "512x512", type: "image/png", purpose: "any maskable" }] });
      }
    }

    // ---- POST mesti JSON (halang borang dari laman lain)
    if (method === "POST" && path !== "/api/ea/sync" && !(req.headers.get("content-type") || "").includes("application/json")) {
      return json({ error: "content-type" }, 415);
    }

    // ---- EA
    if (path === "/api/ea/sync" && method === "POST") {
      if (!safeEqual(req.headers.get("x-ea-key") || "", env.EA_KEY)) return new Response("ERR|kunci EA salah\n", { status: 401 });
      let b;
      try { b = JSON.parse(await req.text()); } catch { return new Response("ERR|JSON rosak\n", { status: 400 }); }
      const cmds = await hub.eaSync(b);
      return new Response(["OK", ...cmds.map((c) => `CMD|${c.id}|${c.type}`)].join("\n") + "\n",
        { headers: { "content-type": "text/plain", ...HDR } });
    }

    // ---- awam
    if (path === "/api/public" && method === "GET") return json(await hub.publicData());
    if (path === "/api/push/key" && method === "GET") return json({ key: (await hub.vapid()).pub });
    if (path === "/api/push/latest" && method === "GET") return json(await hub.pushLatest(getCookie(req, "fx_u")));

    // ---- pelanggan
    const tok = getCookie(req, "fx_u");
    if (path === "/api/u/register" && method === "POST") {
      const r = await hub.register(await body(req), ua);
      if (r.error) return json(r, 400);
      return json({ ok: true }, 200, { "set-cookie": setCookie("fx_u", r.token, 180 * 86400) });
    }
    if (path === "/api/u/login" && method === "POST") {
      const r = await hub.login(await body(req), ip, ua);
      if (r.error) return json({ error: r.error }, r.status || 400);
      return json({ ok: true }, 200, { "set-cookie": setCookie("fx_u", r.token, 180 * 86400) });
    }
    if (path === "/api/u/logout" && method === "POST") {
      await hub.logout(tok);
      return json({ ok: true }, 200, { "set-cookie": setCookie("fx_u", "", 0) });
    }
    if (path === "/api/u/me" && method === "GET") {
      const r = await hub.me(tok);
      return r ? json(r) : json({ error: "login" }, 401);
    }
    if (path === "/api/u/signals" && method === "GET") {
      const r = await hub.userSignals(tok);
      if (r.status === 401) return json({ error: "login" }, 401);
      if (r.status === 402) return json({ error: "langganan" }, 402);
      return json(r);
    }
    if (path === "/api/u/ib" && method === "POST") {
      const r = await hub.requestIb(tok, (await body(req)).mt5);
      return r.status === 401 ? json({ error: "login" }, 401) : json(r, r.error ? 400 : 200);
    }
    if (path === "/api/u/pay" && method === "POST") {
      const r = await hub.submitPayment(tok, await body(req));
      return r.status === 401 ? json({ error: "login" }, 401) : json(r, r.error ? 400 : 200);
    }
    if (path === "/api/u/prefs" && method === "POST") {
      const r = await hub.savePrefs(tok, await body(req));
      return r.status === 401 ? json({ error: "login" }, 401) : json(r);
    }
    if (path === "/api/u/candles" && method === "GET") {
      const r = await hub.candles(tok, url.searchParams.get("tf"));
      return r.status === 401 ? json({ error: "login" }, 401) : json(r);
    }
    if (path === "/api/u/push" && method === "POST") {
      const r = await hub.pushSubscribe(tok, (await body(req)).endpoint);
      return r.status === 401 ? json({ error: "login" }, 401) : json(r, r.error ? 400 : 200);
    }

    // ---- admin
    if (path === "/api/admin/login" && method === "POST") {
      const gate = await hub.loginGate("a:" + ip);
      if (gate > 0) return json({ error: `Terlalu banyak cubaan. Cuba lagi dalam ${Math.ceil(gate / 60)} minit.` }, 429);
      if (!safeEqual(String((await body(req)).password || ""), env.PANEL_PASSWORD)) {
        await hub.loginFail("a:" + ip);
        return json({ error: "Kata laluan salah" }, 401);
      }
      await hub.loginOk("a:" + ip);
      return json({ ok: true }, 200, { "set-cookie": setCookie("fx_a", await adminSession(env), ADMIN_DAYS * 86400) });
    }
    if (path === "/api/admin/logout" && method === "POST") return json({ ok: true }, 200, { "set-cookie": setCookie("fx_a", "", 0) });
    if (path.startsWith("/api/admin/")) {
      if (!(await isAdmin(req, env))) return json({ error: "login" }, 401);
      const r = path.slice("/api/admin/".length);
      if (r === "state" && method === "GET") return json(await hub.adminState(Number(url.searchParams.get("since") || 0)));
      if (r === "cmd" && method === "POST") { const x = await hub.addCmd(String((await body(req)).type || "")); return json(x, x.error ? 400 : 200); }
      if (r === "users" && method === "GET") return json(await hub.adminUsers(url.searchParams.get("q") || ""));
      if (r === "user" && method === "POST") { const x = await hub.adminUser(await body(req)); return json(x, x.error ? 400 : 200); }
      if (r === "payments" && method === "GET") return json(await hub.adminPayments(url.searchParams.get("status") || "pending"));
      if (r === "payment" && method === "POST") { const x = await hub.adminPayment(await body(req)); return json(x, x.error ? 400 : 200); }
      if (r === "receipt" && method === "GET") {
        const d = await hub.receipt(url.searchParams.get("id"));
        if (!d) return new Response("tiada", { status: 404 });
        const m = d.match(/^data:(image\/[a-z]+);base64,(.*)$/);
        if (!m) return new Response("rosak", { status: 500 });
        const bin = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
        return new Response(bin, { headers: { "content-type": m[1], ...HDR } });
      }
      if (r === "swing" && method === "POST") { const x = await hub.adminAddSwing(await body(req)); return json(x, x.error ? 400 : 200); }
      if (r === "close" && method === "POST") { const x = await hub.adminCloseSignal(await body(req)); return json(x, x.error ? 400 : 200); }
      if (r === "settings" && method === "GET") return json(await hub.settings());
      if (r === "settings" && method === "POST") { const x = await hub.saveSettings(await body(req)); return json(x, x.error ? 400 : 200); }
    }
    return new Response("Not found", { status: 404 });
  },
};
