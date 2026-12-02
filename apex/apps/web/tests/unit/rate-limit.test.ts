vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" }) }));

describe("auth rate limiter", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("limits per key in memory when Upstash is not configured", async () => {
    const { allow } = await import("@/lib/rate-limit");
    const r = [];
    for (let i = 0; i < 5; i++) r.push(await allow([["t1", "user@x.com", 3, 60]]));
    expect(r).toEqual([true, true, true, false, false]);
    expect(await allow([["t1", "other@x.com", 3, 60]])).toBe(true);
  });

  it("every rule must pass", async () => {
    const { allow } = await import("@/lib/rate-limit");
    expect(await allow([["t2a", "ip", 10, 60], ["t2b", "e", 1, 60]])).toBe(true);
    expect(await allow([["t2a", "ip", 10, 60], ["t2b", "e", 1, 60]])).toBe(false);
  });

  it("uses Upstash when configured and falls back when it fails", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://upstash.test");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "t");
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (u: string) => { calls.push(u); return new Response(JSON.stringify([{ result: 99 }, { result: 1 }])); });
    const { allow } = await import("@/lib/rate-limit");
    expect(await allow([["t3", "k", 5, 60]])).toBe(false);          // shared counter says 99 > 5
    expect(calls[0]).toBe("https://upstash.test/pipeline");
    vi.stubGlobal("fetch", async () => { throw new Error("down"); });
    expect(await allow([["t4", "k", 5, 60]])).toBe(true);           // fallback to memory
    vi.unstubAllGlobals();
  });

  it("reads the client IP from x-forwarded-for", async () => {
    const { clientIp } = await import("@/lib/rate-limit");
    expect(await clientIp()).toBe("203.0.113.9");
  });
});
