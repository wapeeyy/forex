import { safeNext, validateBrokerAccount, validateEmail, validateLogin, validatePassword, validateProfile, validateRegister, validateNewPassword } from "@/lib/validation";

const good = { fullName: "Aisyah Rahman", email: "aisyah@example.com", password: "Str0ngPassword!", confirm: "Str0ngPassword!", terms: true };

describe("registration validation", () => {
  it("accepts a valid registration", () => expect(validateRegister(good)).toEqual({}));
  it.each(["", "plain", "a@b", "a b@c.com", "@x.com"])("rejects invalid email %j", (email) => {
    expect(validateRegister({ ...good, email }).email).toBeTruthy();
  });
  it.each([["short1A", "12 characters"], ["alllowercase123", "uppercase"], ["ALLUPPERCASE123", "lowercase"], ["NoDigitsInThisOne", "number"]])(
    "rejects weak password %j", (password, rule) => {
      expect(validateRegister({ ...good, password, confirm: password }).password).toMatch(rule);
    });
  it("rejects passwords over 72 bytes", () => expect(validatePassword("Aa1" + "x".repeat(80))).toMatch(/72/));
  it("rejects mismatched confirmation", () => expect(validateRegister({ ...good, confirm: "Str0ngPassword?" }).confirm).toMatch(/match/));
  it("requires terms acceptance and name", () => {
    const e = validateRegister({ ...good, terms: false, fullName: "  " });
    expect(e.terms).toBeTruthy();
    expect(e.fullName).toBeTruthy();
  });
});

describe("login & reset validation", () => {
  it("requires email and password", () => expect(Object.keys(validateLogin({ email: "", password: "" }))).toEqual(["email", "password"]));
  it("validates new password pair", () => {
    expect(validateNewPassword("Str0ngPassword!", "Str0ngPassword!")).toEqual({});
    expect(validateNewPassword("Str0ngPassword!", "x").confirm).toBeTruthy();
  });
  it("email helper", () => { expect(validateEmail("ok@apex.app")).toBeUndefined(); expect(validateEmail("nope")).toBeTruthy(); });
});

describe("profile & broker validation", () => {
  const p = { fullName: "A", displayName: "", phone: "", country: "", timezone: "Asia/Kuala_Lumpur", avatarUrl: "" };
  it("accepts minimal profile", () => expect(validateProfile(p)).toEqual({}));
  it("rejects bad phone, country, avatar, tz", () => {
    const e = validateProfile({ ...p, phone: "0123", country: "Malaysia", avatarUrl: "http://x.y/a.png", timezone: "Mars/Base" }, () => false);
    expect(Object.keys(e).sort()).toEqual(["avatarUrl", "country", "phone", "timezone"]);
  });
  const b = { brokerName: "Vantage", label: "Main", number: "12345678", type: "DEMO", server: "VantageInternational-Demo" };
  it("accepts valid MT5 metadata", () => expect(validateBrokerAccount(b, true)).toEqual({}));
  it("rejects non-numeric login, bad type and injected server names", () => {
    const e = validateBrokerAccount({ ...b, number: "12ab", type: "REAL", server: "x;drop table" }, true);
    expect(Object.keys(e).sort()).toEqual(["number", "server", "type"]);
  });
  it("does not require login number on edit", () => expect(validateBrokerAccount({ ...b, number: "" }, false)).toEqual({}));
});

describe("safeNext (open redirect protection)", () => {
  it.each([["/app/accounts", "/app/accounts"], ["https://evil.com", "/app/dashboard"], ["//evil.com", "/app/dashboard"], ["/\\evil.com", "/app/dashboard"], [null, "/app/dashboard"]])(
    "%j → %j", (input, out) => expect(safeNext(input as string | null)).toBe(out));
});
