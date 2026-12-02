import { RISK_KEYS, validateRisk } from "@/lib/risk";

describe("risk form validation (mirrors DB bounds)", () => {
  it("accepts valid values and skips empty ones", () => {
    const r = validateRisk({ max_lot: "0.5", max_positions: "3", max_drawdown_pct: "" });
    expect(r.errors).toEqual({}); expect(r.parsed).toEqual({ max_lot: 0.5, max_positions: 3 });
  });
  it("rejects negative, overflow, non-numeric, fractional counts", () => {
    const r = validateRisk({ max_lot: "-1", max_exposure_lots: "1e400", max_daily_loss_pct: "abc", max_positions: "2.5" });
    expect(Object.keys(r.errors).sort()).toEqual(["max_daily_loss_pct", "max_exposure_lots", "max_lot", "max_positions"]);
  });
  it("enforces admin ceilings", () => {
    expect(validateRisk({ max_lot: "2" }, { max_lot: 1 }).errors.max_lot).toMatch(/admin limit of 1/);
    expect(validateRisk({ max_lot: "1" }, { max_lot: 1 }).errors).toEqual({});
  });
  it("every key has a unit", () => expect(RISK_KEYS.every((k) => k.unit.length > 0)).toBe(true));
});
