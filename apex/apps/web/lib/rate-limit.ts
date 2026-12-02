import "server-only";
import { headers } from "next/headers";

/**
 * Fixed-window limiter for auth server actions. Supabase Auth sees the WEB SERVER's IP for these calls, so its own
 * per-IP limits can't tell users apart — this limits per real client IP and per email/factor.
 * Shared across instances via Upstash Redis REST when UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN are set;
 * otherwise in-memory (correct for one instance only). Fails open to the in-memory limiter if Upstash is unreachable.
 */
const mem = new Map<string, { n: number; until: number }>();

function memHit(key: string, windowSec: number): number {
  const now = Date.now();
  if (mem.size > 50_000) mem.clear();
  const cur = mem.get(key);
  if (!cur || cur.until <= now) { mem.set(key, { n: 1, until: now + windowSec * 1000 }); return 1; }
  cur.n += 1;
  return cur.n;
}

async function hit(key: string, windowSec: number): Promise<number> {
  const url = process.env.UPSTASH_REDIS_REST_URL, token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return memHit(key, windowSec);
  const k = `apex:web:${key}:${Math.floor(Date.now() / 1000 / windowSec)}`;
  try {
    const r = await fetch(`${url.replace(/\/$/, "")}/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify([["INCR", k], ["EXPIRE", k, String(windowSec * 2)]]),
      signal: AbortSignal.timeout(1500),
      cache: "no-store",
    });
    if (!r.ok) throw new Error(String(r.status));
    return Number((await r.json())[0].result);
  } catch {
    return memHit(key, windowSec);
  }
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] || h.get("x-real-ip") || "unknown").trim().slice(0, 64);
}

/** Test/CI only: multiply every limit (e.g. 100 for the E2E suite that logs in many times from one IP). */
const scale = () => Math.max(1, Number(process.env.APEX_AUTH_RATE_LIMIT_SCALE) || 1);

/** True when allowed. Every rule must pass: [[bucket, key, limit, windowSec], ...] */
export async function allow(rules: [string, string, number, number][]): Promise<boolean> {
  let ok = true;
  for (const [bucket, key, limit, windowSec] of rules) {
    if ((await hit(`${bucket}:${key.toLowerCase()}`, windowSec)) > limit * scale()) ok = false;
  }
  return ok;
}

export const RATE_LIMITED = "Too many attempts. Please wait a few minutes and try again.";
