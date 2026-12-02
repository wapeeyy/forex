import { afterEach, describe, expect, it, vi } from "vitest";
import { publicOrigin } from "@/lib/supabase/env";

describe("publicOrigin (redirects behind a reverse proxy)", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("uses NEXT_PUBLIC_SITE_URL, not the internal address the server sees", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://apextrading.my");
    expect(publicOrigin("https://localhost:3000")).toBe("https://apextrading.my");
  });
  it("falls back to the request origin when unset or invalid", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    expect(publicOrigin("http://localhost:3000")).toBe("http://localhost:3000");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "not a url");
    expect(publicOrigin("http://localhost:3000")).toBe("http://localhost:3000");
  });
});
