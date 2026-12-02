import { captchaWarning, checkCaptchaConfig } from "@/lib/captcha-check";

const reply = (body: object) => (async () => new Response(JSON.stringify(body), { status: 400 })) as unknown as typeof fetch;
const CAPTCHA_ON = reply({ error_code: "captcha_failed", msg: "captcha protection: request disallowed (no captcha response)" });
const CAPTCHA_OFF = reply({});

describe("CAPTCHA config check", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://sb.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("site key + Auth CAPTCHA on → ok", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "0x4AAA");
    expect(await checkCaptchaConfig(CAPTCHA_ON)).toBe("ok");
  });
  it("site key but Auth CAPTCHA off → loud warning", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "0x4AAA");
    const s = await checkCaptchaConfig(CAPTCHA_OFF);
    expect(s).toBe("auth_captcha_off");
    expect(captchaWarning(s)).toMatch(/Supabase Auth CAPTCHA is OFF/);
  });
  it("Auth CAPTCHA on without site key → warning (logins would fail)", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
    expect(captchaWarning(await checkCaptchaConfig(CAPTCHA_ON))).toMatch(/will fail/);
  });
  it("both off → off, no warning", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
    const s = await checkCaptchaConfig(CAPTCHA_OFF);
    expect(s).toBe("off");
    expect(captchaWarning(s)).toBeNull();
  });
  it("network failure → unknown", async () => {
    expect(await checkCaptchaConfig((async () => { throw new Error("down"); }) as unknown as typeof fetch)).toBe("unknown");
  });
});
