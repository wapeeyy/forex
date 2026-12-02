import { render } from "@testing-library/react";

vi.mock("server-only", () => ({}));

describe("beta invite flag", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

  it("is off by default", async () => {
    const { checkInvite, inviteOnly } = await import("@/lib/beta");
    expect(inviteOnly()).toBe(false);
    expect(checkInvite("")).toBe("");
  });

  it("requires a code when on (the database validates it)", async () => {
    vi.stubEnv("APEX_BETA_INVITE_ONLY", "true");
    const { checkInvite } = await import("@/lib/beta");
    expect(checkInvite("")).toMatch(/invite-only/);
    expect(checkInvite("short")).toMatch(/not valid/);
    expect(checkInvite(" BETA-2026-ABCDEF ")).toBe("");
  });
});

describe("Turnstile", () => {
  it("renders nothing without a site key (local/dev)", async () => {
    const { Turnstile } = await import("@/components/auth/turnstile");
    const { container } = render(<Turnstile />);
    expect(container.querySelector("[data-turnstile]")).toBeNull();
    expect(container.querySelector("input[name=captchaToken]")).toBeNull();
  });
});

describe("Sentry", () => {
  it("is disabled without a DSN and scrubs secrets/PII", async () => {
    const { sentryOptions, scrub } = await import("@/lib/sentry-options");
    expect(sentryOptions.enabled).toBe(false);
    expect(sentryOptions.sendDefaultPii).toBe(false);
    const e = scrub({
      type: undefined,
      request: { url: "https://apex/app?token=abc", cookies: { sb: "x" }, headers: { authorization: "Bearer y" }, data: "pw" },
      user: { id: "u1", email: "a@b.c", ip_address: "1.2.3.4" },
      breadcrumbs: [{ data: { url: "https://api/x?k=1", Authorization: "Bearer z" } }],
    } as never);
    expect(e.request).toEqual({ url: "https://apex/app" });
    expect(e.user).toEqual({ id: "u1" });
    expect(e.breadcrumbs![0].data).toEqual({ url: "https://api/x", Authorization: "[scrubbed]" });
  });
});
