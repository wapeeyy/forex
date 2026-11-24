// Panel Forex - Cloudflare Worker + Durable Object (SQLite)
//  - EA (MT5) hantar status & isyarat ke /api/ea/sync, dan ambil arahan (BUY/SELL/TUTUP/JEDA)
//  - Website (login kata laluan) papar alert & hantar arahan
import { DurableObject } from "cloudflare:workers";
import PAGE from "./ui.html";

const CMD_TTL_MS = 60_000;          // arahan yang tak diambil EA dalam 60 s -> tamat (elak buka trade lewat)
const ONLINE_MS = 20_000;           // EA dikira online jika sync dalam 20 s terakhir
const SESSION_DAYS = 30;
const CMD_TYPES = ["BUY", "SELL", "CLOSE_BUY", "CLOSE_SELL", "CLOSE_ALL", "PAUSE", "RESUME"];

// ---------------------------------------------------------------- utiliti
const enc = new TextEncoder();

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = enc.encode(a), y = enc.encode(b);
  if (x.length !== y.length) return false;
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(msg));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Sesi = "<tamat>.<hmac>". Kunci HMAC ikut kata laluan -> tukar kata laluan = semua sesi lama terbatal.
async function makeSession(env) {
  const exp = Date.now() + SESSION_DAYS * 86400_000;
  return `${exp}.${await hmac("sess:" + env.PANEL_PASSWORD, String(exp))}`;
}

async function validSession(req, env) {
  const m = (req.headers.get("cookie") || "").match(/(?:^|;\s*)fx_s=([^;]+)/);
  if (!m) return false;
  const [exp, sig] = m[1].split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return safeEqual(sig, await hmac("sess:" + env.PANEL_PASSWORD, exp));
}

function cookie(value, maxAge) {
  return `fx_s=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

// ---------------------------------------------------------------- Worker
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname;

    if (!env.PANEL_PASSWORD || !env.EA_KEY) {
      return new Response("Setup belum lengkap: set rahsia PANEL_PASSWORD dan EA_KEY di Cloudflare (Settings > Variables and Secrets).", { status: 500 });
    }
    const hub = env.HUB.get(env.HUB.idFromName("main"));

    if (path === "/" && req.method === "GET") {
      return new Response(PAGE, {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          "x-frame-options": "DENY",
          "referrer-policy": "no-referrer",
        },
      });
    }

    // --- EA ----------------------------------------------------------
    if (path === "/api/ea/sync" && req.method === "POST") {
      if (!safeEqual(req.headers.get("x-ea-key") || "", env.EA_KEY)) return new Response("ERR|kunci EA salah\n", { status: 401 });
      let body;
      try { body = JSON.parse(await req.text()); } catch { return new Response("ERR|JSON rosak\n", { status: 400 }); }
      const cmds = await hub.eaSync(body);
      const lines = ["OK", ...cmds.map((c) => `CMD|${c.id}|${c.type}`)];
      return new Response(lines.join("\n") + "\n", { headers: { "content-type": "text/plain", "cache-control": "no-store" } });
    }

    // --- login -------------------------------------------------------
    if (path === "/api/login" && req.method === "POST") {
      const ip = req.headers.get("cf-connecting-ip") || "x";
      const gate = await hub.loginGate(ip);
      if (gate > 0) return json({ error: `Terlalu banyak cubaan. Cuba lagi dalam ${Math.ceil(gate / 60)} minit.` }, 429);
      let pw = "";
      try { pw = (await req.json()).password || ""; } catch {}
      if (!safeEqual(pw, env.PANEL_PASSWORD)) {
        await hub.loginFail(ip);
        return json({ error: "Kata laluan salah" }, 401);
      }
      await hub.loginOk(ip);
      return json({ ok: true }, 200, { "set-cookie": cookie(await makeSession(env), SESSION_DAYS * 86400) });
    }
    if (path === "/api/logout" && req.method === "POST") {
      return json({ ok: true }, 200, { "set-cookie": cookie("", 0) });
    }

    // --- panel (perlu login) -----------------------------------------
    if (path.startsWith("/api/")) {
      if (!(await validSession(req, env))) return json({ error: "login" }, 401);
      // POST mesti JSON (halang borang dari laman lain)
      if (req.method === "POST" && !(req.headers.get("content-type") || "").includes("application/json")) {
        return json({ error: "content-type" }, 415);
      }
      if (path === "/api/state" && req.method === "GET") {
        return json(await hub.state(Number(url.searchParams.get("since") || 0)));
      }
      if (path === "/api/cmd" && req.method === "POST") {
        let b = {};
        try { b = await req.json(); } catch {}
        const r = await hub.addCmd(String(b.type || ""));
        return json(r, r.error ? 400 : 200);
      }
    }
    return new Response("Not found", { status: 404 });
  },
};

// ---------------------------------------------------------------- Durable Object
export class Hub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, kind TEXT, dir INTEGER, price REAL, text TEXT, data TEXT);
      CREATE TABLE IF NOT EXISTS cmds (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, type TEXT, state TEXT, result TEXT, done_ts INTEGER);
    `);
  }

  get(k) {
    const r = this.sql.exec("SELECT v FROM kv WHERE k = ?", k).toArray()[0];
    return r ? r.v : null;
  }
  put(k, v) {
    this.sql.exec("INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", k, v);
  }

  expireCmds(now) {
    this.sql.exec("UPDATE cmds SET state = 'expired', result = 'EA tidak ambil dalam 60 s (offline?)', done_ts = ? WHERE state = 'pending' AND ts < ?", now, now - CMD_TTL_MS);
    this.sql.exec("UPDATE cmds SET state = 'unknown', result = 'Tiada jawapan daripada EA', done_ts = ? WHERE state = 'sent' AND ts < ?", now, now - 5 * CMD_TTL_MS);
  }

  // EA: simpan status + event + jawapan arahan, pulangkan arahan baru
  eaSync(body) {
    const now = Date.now();
    this.put("last_seen", String(now));
    if (body && typeof body.status === "object") this.put("status", JSON.stringify(body.status));

    for (const e of Array.isArray(body.events) ? body.events.slice(0, 100) : []) {
      const ts = Number(e.t) > 0 ? Number(e.t) * 1000 : now;
      this.sql.exec(
        "INSERT INTO events (ts, kind, dir, price, text, data) VALUES (?, ?, ?, ?, ?, ?)",
        ts, String(e.kind || "info").slice(0, 20), Number(e.dir) || 0, Number(e.price) || 0,
        String(e.text || "").slice(0, 1000), e.data ? JSON.stringify(e.data).slice(0, 4000) : null,
      );
    }
    for (const a of Array.isArray(body.acks) ? body.acks : []) {
      this.sql.exec("UPDATE cmds SET state = ?, result = ?, done_ts = ? WHERE id = ? AND state IN ('pending','sent')",
        a.ok ? "done" : "failed", String(a.msg || "").slice(0, 300), now, Number(a.id) || 0);
    }

    this.expireCmds(now);
    const after = Number(body.after) || 0;
    const cmds = this.sql.exec("SELECT id, type FROM cmds WHERE state = 'pending' AND id > ? ORDER BY id", after).toArray();
    for (const c of cmds) this.sql.exec("UPDATE cmds SET state = 'sent' WHERE id = ?", c.id);

    // had saiz pangkalan data
    this.sql.exec("DELETE FROM events WHERE id <= (SELECT id FROM events ORDER BY id DESC LIMIT 1 OFFSET 1000)");
    this.sql.exec("DELETE FROM cmds WHERE id <= (SELECT id FROM cmds ORDER BY id DESC LIMIT 1 OFFSET 300)");
    return cmds;
  }

  addCmd(type) {
    if (!CMD_TYPES.includes(type)) return { error: "Arahan tidak sah" };
    const now = Date.now();
    this.expireCmds(now);
    const lastSeen = Number(this.get("last_seen") || 0);
    if (now - lastSeen > ONLINE_MS) return { error: "EA offline - arahan tidak dihantar. Semak MT5/VPS." };
    // elak tekan dua kali
    const busy = this.sql.exec("SELECT COUNT(*) AS n FROM cmds WHERE state IN ('pending','sent') AND ts > ?", now - 15_000).one().n;
    if (busy > 0) return { error: "Arahan sebelum ini masih diproses. Tunggu sekejap." };
    const id = this.sql.exec("INSERT INTO cmds (ts, type, state) VALUES (?, ?, 'pending') RETURNING id", now, type).one().id;
    return { ok: true, id };
  }

  state(since) {
    const now = Date.now();
    this.expireCmds(now);
    const lastSeen = Number(this.get("last_seen") || 0);
    let status = null;
    try { status = JSON.parse(this.get("status") || "null"); } catch {}
    const events = this.sql.exec("SELECT id, ts, kind, dir, price, text, data FROM events WHERE id > ? ORDER BY id DESC LIMIT 60", since)
      .toArray().map((e) => ({ ...e, data: e.data ? JSON.parse(e.data) : null }));
    const cmds = this.sql.exec("SELECT id, ts, type, state, result, done_ts FROM cmds ORDER BY id DESC LIMIT 15").toArray();
    return { now, online: now - lastSeen < ONLINE_MS, lastSeen, status, events, cmds };
  }

  // had cubaan login: 5 salah dalam 15 minit -> kunci 15 minit
  loginGate(ip) {
    const r = JSON.parse(this.get("lf:" + ip) || '{"n":0,"t":0}');
    if (r.n >= 5 && Date.now() - r.t < 15 * 60_000) return 15 * 60 - Math.floor((Date.now() - r.t) / 1000);
    return 0;
  }
  loginFail(ip) {
    const r = JSON.parse(this.get("lf:" + ip) || '{"n":0,"t":0}');
    const fresh = Date.now() - r.t > 15 * 60_000;
    this.put("lf:" + ip, JSON.stringify({ n: fresh ? 1 : r.n + 1, t: Date.now() }));
  }
  loginOk(ip) {
    this.sql.exec("DELETE FROM kv WHERE k = ?", "lf:" + ip);
  }
}
