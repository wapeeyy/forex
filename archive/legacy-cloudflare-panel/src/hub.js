// Durable Object: semua data (EA, isyarat, pelanggan, bayaran, push) dalam satu SQLite
import { DurableObject } from "cloudflare:workers";
import { randomToken, sha256, hashPassword, PW_ITER, newVapidKeys, vapidJwt } from "./lib.js";

const CMD_TTL_MS = 60_000;
const ONLINE_MS = 20_000;
const DAY = 86400_000;
const MY_OFFSET = 8 * 3600_000;          // statistik ikut hari Malaysia
const MAX_SESSIONS = 2;                  // had peranti serentak setiap pelanggan (elak kongsi akaun)
const CMD_TYPES = [];   // legacy trade commands removed - nothing can be queued
export const PRODUCTS = ["scalper", "swing"];
export const PLANS = ["scalper", "swing", "both"];
export const ALERT_KINDS = ["signal", "layer", "warn", "cutearly", "tp1", "lock", "tp2", "sl", "profit"];
const TF = { M5: 300_000, H1: 3_600_000 };   // carta: lilin dibina daripada harga EA

export const DEFAULT_SETTINGS = {
  brand: "WallStreet AI",
  currency: "RM",
  price: 200,              // harga Scalper sebulan
  priceSwing: 150,         // harga Swing sebulan
  priceBoth: 300,          // harga Scalper + Swing sebulan
  ibDiscount: 60,          // % diskaun untuk pelanggan bawah IB
  ibBroker: "XM",          // broker untuk akaun bawah IB
  ibLink: "https://affs.click/dpLnA",   // link daftar bawah IB
  ibCode: "GFKBM",         // Partner Code
  bank: "Maybank\n5530 5645 6827\nNama: Paatik Worldwide",   // maklumat bayaran
  contact: "WhatsApp: 011-1489 2341",                     // teks hubungi admin
  whatsapp: "601114892341",                               // no. WhatsApp (format antarabangsa, tanpa +)
};

const myDay = (ts) => Math.floor((ts + MY_OFFSET) / DAY);
const r1 = (x) => Math.round(x * 10) / 10;

export class Hub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, kind TEXT, dir INTEGER, price REAL, text TEXT, data TEXT);
      CREATE TABLE IF NOT EXISTS cmds (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, type TEXT, state TEXT, result TEXT, done_ts INTEGER);
      CREATE TABLE IF NOT EXISTS signals (
        id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, sym TEXT, dir INTEGER, entry REAL, pip REAL, atr REAL,
        sl0 REAL, slp REAL, tp1p REAL, tp2p REAL, td REAL, tda REAL, cnt REAL, tmax INTEGER, info TEXT,
        state TEXT, tp1_hit INTEGER DEFAULT 0, counter INTEGER DEFAULT 0, cur REAL DEFAULT 0, peak REAL DEFAULT 0,
        result REAL, outcome TEXT, closed_ts INTEGER);
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE, name TEXT, phone TEXT,
        pw_hash TEXT, pw_salt TEXT, pw_iter INTEGER, created INTEGER, plan_until INTEGER DEFAULT 0,
        ib_status TEXT DEFAULT 'none', mt5 TEXT, ib_note TEXT, blocked INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS sessions (th TEXT PRIMARY KEY, user_id INTEGER, created INTEGER, last_seen INTEGER, ua TEXT);
      CREATE TABLE IF NOT EXISTS payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, ts INTEGER, months INTEGER, amount REAL, ib INTEGER,
        ref TEXT, receipt TEXT, status TEXT, note TEXT, decided_ts INTEGER);
      CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, user_id INTEGER, created INTEGER);
      CREATE TABLE IF NOT EXISTS push_queue (id INTEGER PRIMARY KEY AUTOINCREMENT, endpoint TEXT);
    `);
    // migrasi: pelan Scalper / Swing (pelanggan lama kekal dapat kedua-dua)
    for (const q of ["ALTER TABLE users ADD COLUMN plan TEXT DEFAULT 'both'",
                     "ALTER TABLE payments ADD COLUMN plan TEXT DEFAULT 'scalper'",
                     "ALTER TABLE signals ADD COLUMN product TEXT DEFAULT 'scalper'",
                     "ALTER TABLE signals ADD COLUMN note TEXT",
                     "ALTER TABLE signals ADD COLUMN w50 INTEGER DEFAULT 0",
                     "ALTER TABLE signals ADD COLUMN w80 INTEGER DEFAULT 0",
                     "ALTER TABLE signals ADD COLUMN lockp REAL DEFAULT 0",
                     "ALTER TABLE signals ADD COLUMN layers INTEGER DEFAULT 1",
                     "ALTER TABLE users ADD COLUMN prefs TEXT"]) { try { this.sql.exec(q); } catch {} }
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS alerts (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, product TEXT, kind TEXT, title TEXT, body TEXT);
      CREATE TABLE IF NOT EXISTS candles (tf TEXT, t INTEGER, o REAL, h REAL, l REAL, c REAL, PRIMARY KEY (tf, t));
    `);
  }

  // ------------------------------------------------------------ kv
  get(k) {
    const r = this.sql.exec("SELECT v FROM kv WHERE k = ?", k).toArray()[0];
    return r ? r.v : null;
  }
  put(k, v) {
    this.sql.exec("INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", k, v);
  }
  settings() {
    let s = {};
    try { s = JSON.parse(this.get("settings") || "{}"); } catch {}
    return { ...DEFAULT_SETTINGS, ...s };
  }
  priceFor(ib, plan = "scalper") {
    const s = this.settings();
    const base = plan === "swing" ? s.priceSwing : plan === "both" ? s.priceBoth : s.price;
    return Math.round(base * (ib ? 1 - s.ibDiscount / 100 : 1) * 100) / 100;
  }
  setOrigin(origin) {
    if (origin && this.get("origin") !== origin) this.put("origin", origin);
  }

  // ------------------------------------------------------------ EA
  expireCmds(now) {
    this.sql.exec("UPDATE cmds SET state = 'expired', result = 'EA tidak ambil dalam 60 s (offline?)', done_ts = ? WHERE state = 'pending' AND ts < ?", now, now - CMD_TTL_MS);
    this.sql.exec("UPDATE cmds SET state = 'unknown', result = 'Tiada jawapan daripada EA', done_ts = ? WHERE state = 'sent' AND ts < ?", now, now - 5 * CMD_TTL_MS);
  }

  eaSync(body) {
    const now = Date.now();
    this.put("last_seen", String(now));
    const status = body && typeof body.status === "object" ? body.status : null;
    if (status) this.put("status", JSON.stringify(status));

    for (const e of Array.isArray(body.events) ? body.events.slice(0, 100) : []) {
      const ts = Number(e.t) > 0 ? Number(e.t) * 1000 : now;
      this.sql.exec("INSERT INTO events (ts, kind, dir, price, text, data) VALUES (?, ?, ?, ?, ?, ?)",
        ts, String(e.kind || "info").slice(0, 20), Number(e.dir) || 0, Number(e.price) || 0,
        String(e.text || "").slice(0, 1000), e.data ? JSON.stringify(e.data).slice(0, 4000) : null);
      if (e.kind === "signal" && e.data && status) this.onSignal(e, status, now);
      if (e.kind === "layer") this.onLayer(e);
    }
    if (status) { this.trackSignal(status, now); this.addTick(Number(status.bid), now); }
    // sejarah lilin dari EA (pilihan): [{tf:"M5"|"H1", t:saat UTC, o,h,l,c}]
    for (const b of Array.isArray(body.bars) ? body.bars.slice(0, 600) : []) {
      const ms = TF[b.tf], t = Number(b.t) * 1000;
      if (!ms || !(t > 0) || ![b.o, b.h, b.l, b.c].every((v) => Number(v) > 0)) continue;
      this.sql.exec(`INSERT INTO candles (tf, t, o, h, l, c) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(tf, t) DO NOTHING`,
        b.tf, Math.floor(t / ms) * ms, Number(b.o), Number(b.h), Number(b.l), Number(b.c));
    }

    for (const a of Array.isArray(body.acks) ? body.acks : []) {
      this.sql.exec("UPDATE cmds SET state = ?, result = ?, done_ts = ? WHERE id = ? AND state IN ('pending','sent')",
        a.ok ? "done" : "failed", String(a.msg || "").slice(0, 300), now, Number(a.id) || 0);
    }
    this.expireCmds(now);
    const cmds = this.sql.exec("SELECT id, type FROM cmds WHERE state = 'pending' AND id > ? ORDER BY id", Number(body.after) || 0).toArray();
    for (const c of cmds) this.sql.exec("UPDATE cmds SET state = 'sent' WHERE id = ?", c.id);

    this.sql.exec("DELETE FROM events WHERE id <= (SELECT id FROM events ORDER BY id DESC LIMIT 1 OFFSET 1000)");
    this.sql.exec("DELETE FROM cmds WHERE id <= (SELECT id FROM cmds ORDER BY id DESC LIMIT 1 OFFSET 300)");
    return cmds;
  }

  // ---------------------------------------------------------- carta (lilin M5 & H1 daripada harga bid EA)
  addTick(px, now) {
    if (!(px > 0)) return;
    for (const [tf, ms] of Object.entries(TF)) {
      const t = Math.floor(now / ms) * ms;
      this.sql.exec(`INSERT INTO candles (tf, t, o, h, l, c) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(tf, t) DO UPDATE SET h = max(h, excluded.h), l = min(l, excluded.l), c = excluded.c`, tf, t, px, px, px, px);
    }
    if (now - (this.lastPrune || 0) > 600_000) {
      this.lastPrune = now;
      for (const [tf, ms] of Object.entries(TF)) this.sql.exec("DELETE FROM candles WHERE tf = ? AND t < ?", tf, now - 400 * ms);
    }
  }

  async candles(token, tf) {
    const u = await this.userFromToken(token);
    if (!u) return { status: 401 };
    tf = TF[tf] ? tf : "M5";
    return { tf, bars: this.sql.exec("SELECT t, o, h, l, c FROM candles WHERE tf = ? ORDER BY t DESC LIMIT 300", tf).toArray().reverse() };
  }

  // layer baru dibuka EA -> makluman (pelanggan tambah layer jika modal cukup)
  onLayer(e) {
    const s = this.sql.exec("SELECT * FROM signals WHERE state = 'running' AND product = 'scalper' ORDER BY id DESC LIMIT 1").toArray()[0];
    if (!s || Number(e.dir) && Number(e.dir) !== s.dir) return;
    const n = (s.layers || 1) + 1;
    if (n > 6) return;
    this.sql.exec("UPDATE signals SET layers = ? WHERE id = ?", n, s.id);
    const m = String(e.text || "").match(/@\s*([\d.]+)/);
    this.notify(`➕ Layer ${n} ${s.sym} ${s.dir > 0 ? "BUY" : "SELL"}${m ? " @ " + m[1] : ""}`,
      `Tambah 0.01 jika modal anda ≥ $${n * 50} (lihat panduan modal). SL kekal sama.`, "sig" + s.id, "scalper", "layer");
  }

  addCmd(type) {
    return { error: "Arahan dagangan dibuang. Guna APEX." };   // permanently disabled
    // eslint-disable-next-line no-unreachable
    if (!CMD_TYPES.includes(type)) return { error: "Arahan tidak sah" };
    const now = Date.now();
    this.expireCmds(now);
    if (now - Number(this.get("last_seen") || 0) > ONLINE_MS) return { error: "EA offline - arahan tidak dihantar. Semak MT5/VPS." };
    const busy = this.sql.exec("SELECT COUNT(*) AS n FROM cmds WHERE state IN ('pending','sent') AND ts > ?", now - 15_000).one().n;
    if (busy > 0) return { error: "Arahan sebelum ini masih diproses. Tunggu sekejap." };
    const id = this.sql.exec("INSERT INTO cmds (ts, type, state) VALUES (?, ?, 'pending') RETURNING id", now, type).one().id;
    return { ok: true, id };
  }

  status() {
    try { return JSON.parse(this.get("status") || "null"); } catch { return null; }
  }

  adminState(since) {
    const now = Date.now();
    this.expireCmds(now);
    const lastSeen = Number(this.get("last_seen") || 0);
    const events = this.sql.exec("SELECT id, ts, kind, dir, price, text FROM events WHERE id > ? ORDER BY id DESC LIMIT 60", since).toArray();
    const cmds = this.sql.exec("SELECT id, ts, type, state, result, done_ts FROM cmds ORDER BY id DESC LIMIT 15").toArray();
    const counts = this.sql.exec(`SELECT
        (SELECT COUNT(*) FROM users) AS users,
        (SELECT COUNT(*) FROM users WHERE plan_until > ? AND blocked = 0) AS active,
        (SELECT COUNT(*) FROM payments WHERE status = 'pending') AS pay,
        (SELECT COUNT(*) FROM users WHERE ib_status = 'pending') AS ib`, now).one();
    return { now, online: now - lastSeen < ONLINE_MS, lastSeen, status: this.status(), events, cmds, counts,
             signal: this.runningSignal("scalper"), swing: this.runningSignal("swing"), stats: this.stats("scalper"),
             statsSwing: this.stats("swing") };
  }

  // ------------------------------------------------------------ penjejak isyarat (ikut cara EA keluar)
  runningSignal(product = "scalper") {
    const s = this.sql.exec("SELECT * FROM signals WHERE state = 'running' AND product = ? ORDER BY id DESC LIMIT 1", product).toArray()[0];
    return s ? this.pubSignal(s) : null;
  }

  pubSignal(s) {
    const px = (p) => s.entry + s.dir * p * s.pip;
    let info = {};
    try { info = JSON.parse(s.info || "{}"); } catch {}
    return {
      id: s.id, ts: s.ts, sym: s.sym, dir: s.dir, entry: s.entry, sl: px(s.slp), sl0: s.sl0,
      tp1: px(s.tp1p), tp2: px(s.tp2p), tp1p: s.tp1p, tp2p: s.tp2p, slp: r1(s.slp), state: s.state,
      tp1Hit: !!s.tp1_hit, counter: !!s.counter, cur: r1(s.cur), peak: r1(s.peak),
      result: s.result === null ? null : r1(s.result), outcome: s.outcome, closedTs: s.closed_ts, info,
      product: s.product || "scalper", note: s.note || "", trail: s.td > 0 || s.tda > 0, layers: s.layers || 1,
    };
  }

  onSignal(e, st, now) {
    const d = e.data, dir = Number(e.dir);
    const run = this.sql.exec("SELECT * FROM signals WHERE state = 'running' AND product = 'scalper' ORDER BY id DESC LIMIT 1").toArray()[0];
    if (run) {
      if (run.dir === dir) return;   // searah: EA tak buka basket baru
      // berlawanan: EA ketatkan SL basket ke x ATR dari harga semasa (mod counter)
      const price = run.dir > 0 ? st.bid : st.ask;
      const cand = ((price - run.dir * run.cnt * run.atr) - run.entry) * run.dir / run.pip;
      if (run.cnt > 0 && cand > run.slp) {
        this.sql.exec("UPDATE signals SET slp = ?, counter = 1 WHERE id = ?", cand, run.id);
        const s = this.pubSignal({ ...run, slp: cand });
        this.notify(`${s.sym} ${run.dir > 0 ? "BUY" : "SELL"}: SL diketatkan`,
          `Isyarat berlawanan muncul. SL baru ${s.sl.toFixed(2)}`, "sig" + run.id, "scalper", "warn");
      }
      return;
    }
    const pip = Number(d.pip) || 0.1, entry = Number(d.entry) || Number(e.price);
    if (!(entry > 0) || !(Number(d.sl) > 0) || !(Number(d.tp) > 0)) return;
    const slp = (Number(d.sl) - entry) * dir / pip;           // negatif
    const tp2p = (Number(d.tp) - entry) * dir / pip;
    const tp1p = Number(d.ts) > 0 && Number(d.ts) < tp2p ? Number(d.ts) : tp2p / 2;
    const info = { trig: d.trig || "", score: d.score || 0, m5: d.m5 || 0, m15: d.m15 || 0, h1: d.h1 || 0, adx: d.adx || 0 };
    const id = this.sql.exec(`INSERT INTO signals (ts, sym, dir, entry, pip, atr, sl0, slp, tp1p, tp2p, td, tda, cnt, tmax, info, state)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'running') RETURNING id`,
      now, String(st.sym || "XAUUSD"), dir, entry, pip, Number(d.atr) || 0, Number(d.sl), slp, tp1p, tp2p,
      Number(d.td) || 5, Number(d.tda) || 0, Number(d.cnt) || 0, Number(d.tmax) || 0, JSON.stringify(info)).one().id;
    const s = this.pubSignal(this.sql.exec("SELECT * FROM signals WHERE id = ?", id).one());
    const dg = st.dg || 2;
    this.notify(`${dir > 0 ? "🟢 BUY" : "🔴 SELL"} ${s.sym} @ ${entry.toFixed(dg)}`,
      `SL ${s.sl.toFixed(dg)} · TP1 ${s.tp1.toFixed(dg)} · TP2 ${s.tp2.toFixed(dg)}`, "sig" + id, "scalper", "signal");
  }

  // isyarat Swing dimasukkan admin (harga dijejak guna suapan harga EA)
  adminAddSwing({ dir, entry, sl, tp1, tp2, note }) {
    dir = Number(dir) > 0 ? 1 : -1;
    entry = Number(entry); sl = Number(sl); tp1 = Number(tp1); tp2 = Number(tp2);
    if (![entry, sl, tp1, tp2].every((x) => x > 0)) return { error: "Isi Entry, SL, TP1 dan TP2" };
    const ok = dir > 0 ? sl < entry && entry < tp1 && tp1 < tp2 : sl > entry && entry > tp1 && tp1 > tp2;
    if (!ok) return { error: dir > 0 ? "BUY: mesti SL < Entry < TP1 < TP2" : "SELL: mesti SL > Entry > TP1 > TP2" };
    if (this.sql.exec("SELECT COUNT(*) AS n FROM signals WHERE state = 'running' AND product = 'swing'").one().n)
      return { error: "Masih ada isyarat Swing berjalan. Tutup dulu." };
    const st = this.status() || {}, pip = 0.1, dg = st.dg || 2, sym = String(st.sym || "XAUUSD");
    const pp = (x) => (x - entry) * dir / pip;
    const id = this.sql.exec(`INSERT INTO signals (ts, sym, dir, entry, pip, atr, sl0, slp, tp1p, tp2p, td, tda, cnt, tmax, info, state, product, note, cur, peak)
      VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 0, 0, 0, 0, '{}', 'running', 'swing', ?, 0, 0) RETURNING id`,
      Date.now(), sym, dir, entry, pip, sl, pp(sl), pp(tp1), pp(tp2), String(note || "").slice(0, 200)).one().id;
    this.notify(`${dir > 0 ? "🟢 BUY" : "🔴 SELL"} SWING ${sym} @ ${entry.toFixed(dg)}`,
      `SL ${sl.toFixed(dg)} · TP1 ${tp1.toFixed(dg)} · TP2 ${tp2.toFixed(dg)}`, "sig" + id, "swing", "signal");
    return { ok: true, id };
  }

  // tutup isyarat sekarang pada harga semasa (ambil untung awal / cut loss)
  adminCloseSignal({ id }) {
    const s = this.sql.exec("SELECT * FROM signals WHERE id = ? AND state = 'running'", Number(id)).toArray()[0];
    if (!s) return { error: "Isyarat tiada / sudah ditutup" };
    const st = this.status();
    const price = st ? (s.dir > 0 ? st.bid : st.ask) : 0;
    const pips = price > 0 ? (price - s.entry) * s.dir / s.pip : s.cur;
    this.closeSignal(s, pips, Math.max(s.peak, pips), s.slp, s.tp1_hit, "EXIT", pips, Date.now());
    return { ok: true, result: r1(pips) };
  }

  closeSignal(s, pips, peak, slp, tp1, outcome, result, now) {
    this.sql.exec("UPDATE signals SET state = 'closed', cur = ?, peak = ?, slp = ?, tp1_hit = ?, result = ?, outcome = ?, closed_ts = ? WHERE id = ?",
      pips, peak, slp, tp1, result, outcome, now, s.id);
    const name = `${s.product === "swing" ? "SWING " : ""}${s.sym} ${s.dir > 0 ? "BUY" : "SELL"}`;
    const lbl = outcome === "EXIT" ? (result > 0.5 ? "💰 Ambil untung" : result < -0.5 ? "✂️ Cut loss" : "➖ Tutup")
      : { TP2: "🏆 TP2", TP1: "💰 Ambil untung", BE: "➖ Break-even", SL: "❌ Cut loss (SL)", TIME: "⏱ Tutup ikut masa" }[outcome];
    this.notify(`${lbl} ${name} ${result >= 0 ? "+" : ""}${r1(result)} pip`,
      outcome === "EXIT" ? "Admin tutup isyarat ini sekarang. Tutup posisi anda." : "Isyarat ditutup. Tunggu setup seterusnya.",
      "sig" + s.id, s.product || "scalper", outcome === "TP2" ? "tp2" : result > 0.5 || outcome === "BE" ? "profit" : "sl");
  }

  trackSignal(st, now) {
    if (!(st.bid > 0) || !(st.ask > 0)) return;
    for (const s of this.sql.exec("SELECT * FROM signals WHERE state = 'running'").toArray()) this.trackOne(s, st, now);
  }

  trackOne(s, st, now) {
    const trail = s.td > 0 || s.tda > 0;
    const price = s.dir > 0 ? st.bid : st.ask;
    const pips = (price - s.entry) * s.dir / s.pip;
    let peak = Math.max(s.peak, pips), slp = s.slp, tp1 = s.tp1_hit;
    const name = `${s.product === "swing" ? "SWING " : ""}${s.sym} ${s.dir > 0 ? "BUY" : "SELL"}`;

    if (!tp1 && pips >= s.tp1p) {
      tp1 = 1;
      this.notify(`✅ TP1 ${name} +${r1(s.tp1p)} pip`,
        trail ? "Ambil sebahagian untung. Trailing aktif - SL ikut harga." : "Ambil sebahagian untung. Alihkan SL ke Entry (BE).",
        "sig" + s.id, s.product || "scalper", "tp1");
    }
    if (tp1) {
      if (trail) slp = Math.max(slp, pips - Math.max(s.td, s.tda * s.atr / s.pip));
      else slp = Math.max(slp, 0);
    }
    // amaran berperingkat sebelum SL (cut loss awal)
    let w50 = s.w50 || 0, w80 = s.w80 || 0, lockp = s.lockp || 0;
    if (!tp1 && slp < -1 && pips < 0) {
      const frac = pips / slp;
      if (frac >= 0.8 && !w80) { w80 = 1; w50 = 1;
        this.notify(`🚨 Cut loss awal? ${name} ${r1(pips)} pip`, `Harga 80% ke SL (${(s.entry + s.dir * slp * s.pip).toFixed(2)}). Pertimbang tutup sekarang untuk kurangkan rugi.`,
          "sig" + s.id, s.product || "scalper", "cutearly"); }
      else if (frac >= 0.5 && !w50) { w50 = 1;
        this.notify(`⚠️ Amaran ${name} ${r1(pips)} pip`, "Harga separuh jalan ke SL. Pantau posisi anda.", "sig" + s.id, s.product || "scalper", "warn"); }
    }
    // SL dikunci (trailing) - maklum setiap langkah untung yang dikunci
    const step = s.product === "swing" ? 50 : 10;
    if (tp1 && !s.tp1_hit) lockp = slp;
    else if (tp1 && slp > 0 && slp - lockp >= step) { lockp = slp;
      this.notify(`🔒 SL dikunci +${r1(slp)} pip ${name}`, `Alihkan SL ke ${(s.entry + s.dir * slp * s.pip).toFixed(2)}.`, "sig" + s.id, s.product || "scalper", "lock"); }

    let outcome = null, result = null;
    if (pips >= s.tp2p) { outcome = "TP2"; result = s.tp2p; }
    else if (pips <= slp) {
      result = slp;
      outcome = result > 0.5 ? "TP1" : result >= -0.5 ? "BE" : "SL";
    }
    else if (s.tmax > 0 && now - s.ts >= s.tmax * 60_000) { outcome = "TIME"; result = pips; }
    else if (s.product !== "swing" && st.sch && String(st.sch).startsWith("TUTUP")) { outcome = "TIME"; result = pips; }

    if (outcome) this.closeSignal(s, pips, peak, slp, tp1, outcome, result, now);
    else {
      this.sql.exec("UPDATE signals SET cur = ?, peak = ?, slp = ?, tp1_hit = ?, w50 = ?, w80 = ?, lockp = ? WHERE id = ?", pips, peak, slp, tp1, w50, w80, lockp, s.id);
    }
  }

  stats(product = "scalper") {
    const now = Date.now(), today = myDay(now);
    const from = (today - 6) * DAY - MY_OFFSET;
    const rows = this.sql.exec("SELECT result, outcome, closed_ts FROM signals WHERE state = 'closed' AND product = ? AND closed_ts >= ?", product, from).toArray();
    const days = [];
    for (let i = 6; i >= 0; i--) days.push({ day: today - i, pips: 0, n: 0 });
    const t = { pips: 0, n: 0, win: 0, loss: 0, be: 0, tp1: 0, tp2: 0, sl: 0, time: 0 };
    for (const r of rows) {
      const d = myDay(r.closed_ts), slot = days.find((x) => x.day === d);
      if (slot) { slot.pips += r.result; slot.n++; }
      if (d !== today) continue;
      t.pips += r.result; t.n++;
      if (r.result > 0.5) t.win++; else if (r.result < -0.5) t.loss++;
      if (r.outcome === "TP2") t.tp2++; else if (r.outcome === "TP1") t.tp1++; else if (r.outcome === "BE") t.be++;
      else if (r.outcome === "SL") t.sl++; else t.time++;
    }
    const all = this.sql.exec(`SELECT COUNT(*) AS n, SUM(CASE WHEN result > 0.5 THEN 1 ELSE 0 END) AS w,
      SUM(CASE WHEN result < -0.5 THEN 1 ELSE 0 END) AS l, SUM(result) AS p, AVG(closed_ts - ts) AS d
      FROM signals WHERE state = 'closed' AND product = ? AND closed_ts >= ?`, product, from).one();
    return {
      today: { ...t, pips: r1(t.pips), winRate: t.win + t.loss ? Math.round(t.win / (t.win + t.loss) * 100) : null },
      days: days.map((x) => ({ date: new Date(x.day * DAY).toISOString().slice(0, 10), pips: r1(x.pips), n: x.n })),
      week: { pips: r1(all.p || 0), n: all.n, winRate: all.w + all.l ? Math.round(all.w / (all.w + all.l) * 100) : null,
              avgMin: all.d ? Math.round(all.d / 60000) : null },
    };
  }

  recentSignals(n = 15, product = "scalper") {
    return this.sql.exec("SELECT * FROM signals WHERE state = 'closed' AND product = ? ORDER BY id DESC LIMIT ?", product, n).toArray().map((s) => this.pubSignal(s));
  }

  // data awam (tanpa harga entry isyarat yang sedang berjalan)
  publicProduct(product) {
    const run = this.runningSignal(product);
    return { stats: this.stats(product), running: run ? { ts: run.ts, sym: run.sym } : null,
             recent: this.recentSignals(10, product).map((s) => ({ id: s.id, ts: s.ts, sym: s.sym, dir: s.dir, result: s.result, outcome: s.outcome })) };
  }

  publicData() {
    const st = this.status();
    return {
      settings: this.publicSettings(), scalper: this.publicProduct("scalper"), swing: this.publicProduct("swing"),
      online: Date.now() - Number(this.get("last_seen") || 0) < ONLINE_MS, sym: st ? st.sym : null,
    };
  }

  publicSettings() {
    const s = this.settings();
    const plans = {};
    for (const p of PLANS) plans[p] = { full: this.priceFor(false, p), ib: this.priceFor(true, p) };
    return { brand: s.brand, currency: s.currency, price: this.priceFor(false), priceIb: this.priceFor(true), plans,
             ibDiscount: s.ibDiscount, ibLink: s.ibLink, ibBroker: s.ibBroker, ibCode: s.ibCode, bank: s.bank, contact: s.contact, whatsapp: s.whatsapp };
  }

  // ------------------------------------------------------------ pelanggan
  async register({ name, email, phone, password }, ua) {
    email = String(email || "").trim().toLowerCase();
    name = String(name || "").trim().slice(0, 80);
    phone = String(phone || "").replace(/[^\d+]/g, "").slice(0, 20);
    password = String(password || "");
    if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || phone.length < 9) return { error: "Isi nama, emel dan no. telefon yang sah" };
    if (password.length < 8) return { error: "Kata laluan sekurang-kurangnya 8 aksara" };
    if (this.sql.exec("SELECT id FROM users WHERE email = ?", email).toArray().length) return { error: "Emel sudah didaftarkan. Sila login." };
    const salt = randomToken(16);
    const hash = await hashPassword(password, salt);
    const id = this.sql.exec(`INSERT INTO users (email, name, phone, pw_hash, pw_salt, pw_iter, created) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      email, name, phone, hash, salt, PW_ITER, Date.now()).one().id;
    return { token: await this.newSession(id, ua) };
  }

  async login({ email, password }, ip, ua) {
    const gate = this.loginGate("u:" + ip);
    if (gate > 0) return { error: `Terlalu banyak cubaan. Cuba lagi dalam ${Math.ceil(gate / 60)} minit.`, status: 429 };
    const u = this.sql.exec("SELECT * FROM users WHERE email = ?", String(email || "").trim().toLowerCase()).toArray()[0];
    const ok = u && (await hashPassword(String(password || ""), u.pw_salt, u.pw_iter)) === u.pw_hash;
    if (!ok) { this.loginFail("u:" + ip); return { error: "Emel atau kata laluan salah", status: 401 }; }
    if (u.blocked) return { error: "Akaun disekat. Hubungi admin.", status: 403 };
    this.loginOk("u:" + ip);
    return { token: await this.newSession(u.id, ua) };
  }

  async newSession(userId, ua) {
    const token = randomToken();
    const now = Date.now();
    this.sql.exec("INSERT INTO sessions (th, user_id, created, last_seen, ua) VALUES (?, ?, ?, ?, ?)", await sha256(token), userId, now, now, String(ua || "").slice(0, 200));
    // had peranti: buang sesi paling lama
    this.sql.exec(`DELETE FROM sessions WHERE user_id = ? AND th NOT IN (SELECT th FROM sessions WHERE user_id = ? ORDER BY created DESC LIMIT ?)`,
      userId, userId, MAX_SESSIONS);
    return token;
  }

  async userFromToken(token) {
    if (!token) return null;
    const th = await sha256(token);
    const s = this.sql.exec("SELECT user_id, last_seen FROM sessions WHERE th = ?", th).toArray()[0];
    if (!s) return null;
    const u = this.sql.exec("SELECT * FROM users WHERE id = ?", s.user_id).toArray()[0];
    if (!u || u.blocked) return null;
    if (Date.now() - s.last_seen > 3600_000) this.sql.exec("UPDATE sessions SET last_seen = ? WHERE th = ?", Date.now(), th);
    return u;
  }

  async logout(token) {
    if (token) this.sql.exec("DELETE FROM sessions WHERE th = ?", await sha256(token));
  }

  isActive(u) { return !!u && !u.blocked && u.plan_until > Date.now(); }
  canSee(u, product) { return this.isActive(u) && (u.plan === "both" || u.plan === product); }

  async me(token) {
    const u = await this.userFromToken(token);
    if (!u) return null;
    const pays = this.sql.exec("SELECT id, ts, months, amount, ib, ref, status, note, plan FROM payments WHERE user_id = ? ORDER BY id DESC LIMIT 10", u.id).toArray();
    return {
      user: { name: u.name, email: u.email, phone: u.phone, planUntil: u.plan_until, active: this.isActive(u), plan: u.plan,
              access: { scalper: this.canSee(u, "scalper"), swing: this.canSee(u, "swing") },
              ibStatus: u.ib_status, mt5: u.mt5, ibNote: u.ib_note },
      settings: this.publicSettings(), payments: pays, prefs: (() => { try { return JSON.parse(u.prefs || "{}"); } catch { return {}; } })(),
      push: this.sql.exec("SELECT COUNT(*) AS n FROM push_subs WHERE user_id = ?", u.id).one().n,
    };
  }

  async userSignals(token) {
    const u = await this.userFromToken(token);
    if (!u) return { status: 401 };
    const st = this.status(), products = {};
    for (const p of PRODUCTS) {
      if (this.canSee(u, p)) products[p] = { access: true, running: this.runningSignal(p), recent: this.recentSignals(15, p), stats: this.stats(p) };
      else products[p] = { access: false, ...this.publicProduct(p) };
    }
    const vis = PRODUCTS.filter((p) => this.canSee(u, p));
    const alerts = vis.length ? this.sql.exec(`SELECT id, ts, product, kind, title, body FROM alerts WHERE product IN (${vis.map(() => "?").join(",")})
      ORDER BY id DESC LIMIT 30`, ...vis).toArray() : [];
    return { products, active: this.isActive(u), plan: u.plan, alerts,
             price: st ? { bid: st.bid, ask: st.ask, dg: st.dg, sym: st.sym } : null,
             online: Date.now() - Number(this.get("last_seen") || 0) < ONLINE_MS, wm: `${u.name} · ${u.phone}` };
  }

  async savePrefs(token, prefs) {
    const u = await this.userFromToken(token);
    if (!u) return { status: 401 };
    const out = {};
    for (const k of ALERT_KINDS) if (prefs && k in prefs) out[k] = prefs[k] ? 1 : 0;
    this.sql.exec("UPDATE users SET prefs = ? WHERE id = ?", JSON.stringify(out), u.id);
    return { ok: true, prefs: out };
  }

  async requestIb(token, mt5) {
    const u = await this.userFromToken(token);
    if (!u) return { status: 401 };
    mt5 = String(mt5 || "").replace(/\D/g, "").slice(0, 15);
    if (mt5.length < 5) return { error: `Masukkan no. akaun MT5 ${this.settings().ibBroker} yang sah` };
    if (u.ib_status === "verified") return { error: "IB sudah disahkan" };
    this.sql.exec("UPDATE users SET mt5 = ?, ib_status = 'pending', ib_note = NULL WHERE id = ?", mt5, u.id);
    return { ok: true };
  }

  async submitPayment(token, { months, ref, receipt, plan }) {
    const u = await this.userFromToken(token);
    if (!u) return { status: 401 };
    months = [1, 3, 6, 12].includes(Number(months)) ? Number(months) : 1;
    receipt = String(receipt || "");
    if (!/^data:image\/(jpeg|png|webp);base64,/.test(receipt) || receipt.length > 1_500_000) return { error: "Muat naik gambar resit (JPG/PNG)" };
    if (this.sql.exec("SELECT COUNT(*) AS n FROM payments WHERE user_id = ? AND status = 'pending'", u.id).one().n)
      return { error: "Bayaran sebelum ini masih menunggu semakan admin" };
    plan = PLANS.includes(plan) ? plan : "scalper";
    const ib = u.ib_status === "verified" ? 1 : 0;
    const amount = Math.round(this.priceFor(ib, plan) * months * 100) / 100;
    this.sql.exec("INSERT INTO payments (user_id, ts, months, amount, ib, ref, receipt, status, plan) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)",
      u.id, Date.now(), months, amount, ib, String(ref || "").slice(0, 80), receipt, plan);
    return { ok: true, amount };
  }

  // ------------------------------------------------------------ push
  async vapid() {
    let v = null;
    try { v = JSON.parse(this.get("vapid") || "null"); } catch {}
    if (!v) { v = await newVapidKeys(); this.put("vapid", JSON.stringify(v)); }
    return v;
  }

  async pushSubscribe(token, endpoint) {
    const u = await this.userFromToken(token);
    if (!u) return { status: 401 };
    endpoint = String(endpoint || "");
    if (!/^https:\/\//.test(endpoint) || endpoint.length > 1000) return { error: "endpoint" };
    this.sql.exec("INSERT INTO push_subs (endpoint, user_id, created) VALUES (?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id",
      endpoint, u.id, Date.now());
    return { ok: true };
  }

  async pushLatest(token) {
    const u = await this.userFromToken(token);
    const fallback = { title: this.settings().brand, body: "Ada kemas kini isyarat. Buka app untuk lihat.", tag: "x" };
    let best = null;
    for (const p of PRODUCTS) {
      if (!this.canSee(u, p)) continue;
      try { const m = JSON.parse(this.get("last_push_" + p) || "null"); if (m && (!best || m.ts > best.ts)) best = m; } catch {}
    }
    return best || fallback;
  }

  // simpan mesej terkini & beratur push (tanpa payload - service worker ambil mesej melalui /api/push/latest)
  notify(title, body, tag, product = "scalper", kind = "signal") {
    this.put("last_push_" + product, JSON.stringify({ title, body, tag, ts: Date.now() }));
    this.sql.exec("INSERT INTO alerts (ts, product, kind, title, body) VALUES (?, ?, ?, ?, ?)", Date.now(), product, kind, title, body);
    this.sql.exec("DELETE FROM alerts WHERE id <= (SELECT id FROM alerts ORDER BY id DESC LIMIT 1 OFFSET 500)");
    this.sql.exec(`INSERT INTO push_queue (endpoint) SELECT p.endpoint FROM push_subs p JOIN users u ON u.id = p.user_id
                   WHERE u.plan_until > ? AND u.blocked = 0 AND (u.plan = 'both' OR u.plan = ?)
                   AND ifnull(json_extract(u.prefs, '$.' || ?), 1) != 0`, Date.now(), product, kind);
    this.ctx.storage.setAlarm(Date.now() + 200);
  }

  async alarm() {
    const batch = this.sql.exec("SELECT id, endpoint FROM push_queue ORDER BY id LIMIT 40").toArray();
    if (!batch.length) return;
    this.sql.exec("DELETE FROM push_queue WHERE id <= ?", batch[batch.length - 1].id);
    const v = await this.vapid();
    const sub = this.get("origin") || "https://example.com";
    this.jwt = this.jwt || {};
    await Promise.all(batch.map(async ({ endpoint }) => {
      try {
        const aud = new URL(endpoint).origin;
        const c = this.jwt[aud];
        if (!c || c.exp < Date.now()) this.jwt[aud] = { t: await vapidJwt(v.priv, aud, sub), exp: Date.now() + 6 * 3600_000 };
        const r = await fetch(endpoint, { method: "POST", headers: {
          TTL: "3600", Urgency: "high", "Content-Length": "0", Authorization: `vapid t=${this.jwt[aud].t}, k=${v.pub}` } });
        if (r.status === 404 || r.status === 410) this.sql.exec("DELETE FROM push_subs WHERE endpoint = ?", endpoint);
      } catch {}
    }));
    if (this.sql.exec("SELECT COUNT(*) AS n FROM push_queue").one().n) this.ctx.storage.setAlarm(Date.now() + 500);
  }

  // ------------------------------------------------------------ admin
  adminUsers(q) {
    const now = Date.now(), like = "%" + String(q || "").trim().toLowerCase() + "%";
    return this.sql.exec(`SELECT u.id, u.name, u.email, u.phone, u.created, u.plan_until, u.plan, u.ib_status, u.mt5, u.ib_note, u.blocked,
        (SELECT COUNT(*) FROM payments p WHERE p.user_id = u.id AND p.status = 'pending') AS pend,
        (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id) AS sess
      FROM users u WHERE lower(u.name) LIKE ? OR u.email LIKE ? OR u.phone LIKE ? OR ifnull(u.mt5,'') LIKE ?
      ORDER BY (u.ib_status = 'pending') DESC, u.id DESC LIMIT 200`, like, like, like, like).toArray()
      .map((u) => ({ ...u, active: !u.blocked && u.plan_until > now }));
  }

  async adminUser({ id, action, days, note, password, plan }) {
    id = Number(id);
    const u = this.sql.exec("SELECT * FROM users WHERE id = ?", id).toArray()[0];
    if (!u) return { error: "Pelanggan tiada" };
    const now = Date.now();
    switch (action) {
      case "ib_verify": this.sql.exec("UPDATE users SET ib_status = 'verified', ib_note = NULL WHERE id = ?", id); break;
      case "ib_reject": this.sql.exec("UPDATE users SET ib_status = 'rejected', ib_note = ? WHERE id = ?", String(note || "").slice(0, 200), id); break;
      case "extend": {
        const d = Number(days);
        if (!d || Math.abs(d) > 3660) return { error: "Bilangan hari tidak sah" };
        this.sql.exec("UPDATE users SET plan_until = ? WHERE id = ?", Math.max(now, u.plan_until) + d * DAY, id); break;
      }
      case "set_plan":
        if (!PLANS.includes(plan)) return { error: "Pelan tidak sah" };
        this.sql.exec("UPDATE users SET plan = ? WHERE id = ?", plan, id); break;
      case "block": this.sql.exec("UPDATE users SET blocked = 1 WHERE id = ?", id); this.sql.exec("DELETE FROM sessions WHERE user_id = ?", id); break;
      case "unblock": this.sql.exec("UPDATE users SET blocked = 0 WHERE id = ?", id); break;
      case "logout_all": this.sql.exec("DELETE FROM sessions WHERE user_id = ?", id); break;
      case "reset_pw": {
        const pw = String(password || "");
        if (pw.length < 8) return { error: "Kata laluan baru sekurang-kurangnya 8 aksara" };
        const salt = randomToken(16);
        this.sql.exec("UPDATE users SET pw_hash = ?, pw_salt = ?, pw_iter = ? WHERE id = ?", await hashPassword(pw, salt), salt, PW_ITER, id);
        this.sql.exec("DELETE FROM sessions WHERE user_id = ?", id); break;
      }
      default: return { error: "Tindakan tidak sah" };
    }
    return { ok: true };
  }

  adminPayments(status) {
    return this.sql.exec(`SELECT p.id, p.user_id, p.ts, p.months, p.amount, p.ib, p.ref, p.status, p.note, p.decided_ts, p.plan,
        u.name, u.email, u.phone, u.ib_status FROM payments p JOIN users u ON u.id = p.user_id
      WHERE p.status = ? ORDER BY p.id DESC LIMIT 100`, status || "pending").toArray();
  }

  receipt(id) {
    const r = this.sql.exec("SELECT receipt FROM payments WHERE id = ?", Number(id)).toArray()[0];
    return r ? r.receipt : null;
  }

  adminPayment({ id, action, note }) {
    const p = this.sql.exec("SELECT * FROM payments WHERE id = ?", Number(id)).toArray()[0];
    if (!p || p.status !== "pending") return { error: "Bayaran tiada / sudah diproses" };
    const now = Date.now();
    if (action === "approve") {
      const u = this.sql.exec("SELECT plan_until FROM users WHERE id = ?", p.user_id).one();
      this.sql.exec("UPDATE users SET plan_until = ?, plan = ? WHERE id = ?", Math.max(now, u.plan_until) + p.months * 30 * DAY, p.plan || "scalper", p.user_id);
      this.sql.exec("UPDATE payments SET status = 'approved', decided_ts = ? WHERE id = ?", now, p.id);
    } else if (action === "reject") {
      this.sql.exec("UPDATE payments SET status = 'rejected', note = ?, decided_ts = ? WHERE id = ?", String(note || "").slice(0, 200), now, p.id);
    } else return { error: "Tindakan tidak sah" };
    return { ok: true };
  }

  saveSettings(s) {
    const cur = this.settings(), out = { ...cur };
    for (const k of ["brand", "currency", "ibBroker", "ibLink", "ibCode", "bank", "contact"]) if (k in s) out[k] = String(s[k] || "").slice(0, 1000);
    if ("whatsapp" in s) out.whatsapp = String(s.whatsapp || "").replace(/\D/g, "").replace(/^0/, "60").slice(0, 15);
    for (const k of ["price", "priceSwing", "priceBoth"]) if (k in s && String(s[k]) !== "" && Number(s[k]) >= 0) out[k] = Number(s[k]);
    if ("ibDiscount" in s && Number(s.ibDiscount) >= 0 && Number(s.ibDiscount) <= 100) out.ibDiscount = Number(s.ibDiscount);
    if (out.ibLink && !/^https:\/\//.test(out.ibLink)) return { error: "Link IB mesti bermula dengan https://" };
    this.put("settings", JSON.stringify(out));
    return { ok: true, settings: out };
  }

  // ------------------------------------------------------------ had cubaan login
  loginGate(key) {
    const r = JSON.parse(this.get("lf:" + key) || '{"n":0,"t":0}');
    if (r.n >= 5 && Date.now() - r.t < 15 * 60_000) return 15 * 60 - Math.floor((Date.now() - r.t) / 1000);
    return 0;
  }
  loginFail(key) {
    const r = JSON.parse(this.get("lf:" + key) || '{"n":0,"t":0}');
    const fresh = Date.now() - r.t > 15 * 60_000;
    this.put("lf:" + key, JSON.stringify({ n: fresh ? 1 : r.n + 1, t: Date.now() }));
  }
  loginOk(key) { this.sql.exec("DELETE FROM kv WHERE k = ?", "lf:" + key); }
}
