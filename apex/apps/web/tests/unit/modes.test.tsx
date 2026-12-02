import { vi } from "vitest";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/actions/manual", () => ({ tradeAction: vi.fn(async () => ({})), configureManualAction: vi.fn(async () => ({})) }));
import { fireEvent, render, screen } from "@testing-library/react";
import { ema, macd, pivotLevels, rsi, sma, trend, validateIndicatorSettings, DEFAULT_SETTINGS } from "@/lib/indicators";
import { riskReward, validateTicket } from "@/lib/manual";
import { EA_PARAMS, validateEaParams } from "@/lib/ea-catalog";
import { NotAvailableButton } from "@/components/modes/not-available";
import { OrderTicket } from "@/components/modes/order-ticket";
import { IndicatorWorkbench } from "@/components/modes/indicator-workbench";
import { EaConfigForm } from "@/components/modes/ea-config-form";

describe("indicator maths", () => {
  it("SMA and EMA (SMA-seeded) match hand calculations", () => {
    expect(sma([1, 2, 3, 4, 5], 3)).toEqual([null, null, 2, 3, 4]);
    const e = ema([1, 2, 3, 4, 5], 3); // k = 0.5, seed 2 → 3 → 4
    expect(e).toEqual([null, null, 2, 3, 4]);
  });
  it("RSI is 100 for a pure up-move, 0 for a pure down-move, 50 when flat", () => {
    const up = Array.from({ length: 20 }, (_, i) => i);
    expect(rsi(up, 14)[19]).toBe(100);
    expect(rsi(up.slice().reverse(), 14)[19]).toBe(0);
    expect(rsi(new Array(20).fill(5), 14)[19]).toBe(50);
    expect(rsi([1, 2], 14).every((v) => v === null)).toBe(true);
  });
  it("MACD histogram = line − signal and is null until warmed up", () => {
    const v = Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i / 4) * 3);
    const m = macd(v, 12, 26, 9);
    expect(m.line[24]).toBeNull();
    const i = 59;
    expect(m.hist[i]).toBeCloseTo((m.line[i] as number) - (m.signal[i] as number), 10);
  });
  it("pivot levels and trend", () => {
    const highs = [1, 2, 5, 2, 1, 2, 1], lows = [3, 2, 1, 2, 3, 2, 3];
    expect(pivotLevels(highs, lows, 2)).toEqual({ resistance: [5], support: [1] });
    expect(trend(101, 100)).toBe("UP"); expect(trend(99, 100)).toBe("DOWN"); expect(trend(null, 1)).toBe("FLAT");
  });
  it("settings validation", () => {
    expect(validateIndicatorSettings(DEFAULT_SETTINGS)).toEqual({});
    const e = validateIndicatorSettings({ ...DEFAULT_SETTINGS, emaFast: 60, emaSlow: 50, rsiPeriod: 1.5, rsiOverbought: 40, macdSlow: Number.NaN });
    expect(Object.keys(e).sort()).toEqual(["emaSlow", "macdSlow", "rsiOverbought", "rsiPeriod"]);
  });
});

describe("manual ticket", () => {
  const t = { symbol: "XAUUSD", side: "BUY" as const, lots: 0.1, entry: 2650, sl: 2640, tp: 2670 };
  it("valid ticket and R:R", () => { expect(validateTicket(t)).toEqual({}); expect(riskReward(t)).toBe(2); });
  it("rejects wrong-side SL/TP, bad lots, negative prices", () => {
    expect(validateTicket({ ...t, sl: 2660, tp: 2640 })).toMatchObject({ sl: expect.any(String), tp: expect.any(String) });
    expect(validateTicket({ ...t, side: "SELL" }).sl).toMatch(/above/);
    expect(validateTicket({ ...t, lots: 0.015 }).lots).toMatch(/steps/);
    expect(validateTicket({ ...t, lots: 0 }).lots).toMatch(/Minimum/);
    expect(validateTicket({ ...t, lots: 5 }, 1).lots).toMatch(/Maximum 1/);
    expect(validateTicket({ ...t, entry: -1 }).entry).toBeTruthy();
  });
  it("missing SL → R:R unknown (not zero risk)", () => expect(riskReward({ ...t, sl: null })).toBeNull());
});

describe("EA parameters", () => {
  const defaults = Object.fromEntries(EA_PARAMS.map((p) => [p.key, p.default]));
  it("defaults are valid", () => expect(validateEaParams(defaults)).toEqual({}));
  it("rejects out-of-range, wrong type and unknown keys", () => {
    const e = validateEaParams({ ...defaults, RiskPerBasketPct: 50, TradeStartMY_H: 7.5, UseRiskLot: "yes", SecretSignalParam: 1 });
    expect(Object.keys(e).sort()).toEqual(["RiskPerBasketPct", "SecretSignalParam", "TradeStartMY_H", "UseRiskLot"]);
  });
  it("only curated, customer-facing inputs are exposed", () => {
    expect(EA_PARAMS.every((p) => ["Risk & lot", "Daily & weekly limits", "Schedule (Malaysia time)"].includes(p.group))).toBe(true);
  });
});

describe("mode UIs", () => {
  it("NotAvailableButton is disabled and says Belum tersedia", () => {
    render(<NotAvailableButton>Place BUY</NotAvailableButton>);
    const b = screen.getByRole("button");
    expect(b).toBeDisabled(); expect(b).toHaveTextContent("Belum tersedia");
  });
  it("order ticket: SL required, review then confirm, disabled when MANUAL is off", () => {
    const { unmount } = render(<OrderTicket enabled={false} maxLot={0.1} />);
    expect(screen.getByRole("button", { name: /Review BUY order/ })).toBeDisabled();
    expect(screen.getByText(/MANUAL is off for this account/)).toBeInTheDocument();
    unmount();
    render(<OrderTicket accountId="00000000-0000-0000-0000-000000000000" enabled maxLot={0.1} symbols={["XAUUSD"]} />);
    fireEvent.change(screen.getByLabelText("Current price (reference)"), { target: { value: "2650" } });
    fireEvent.click(screen.getByRole("button", { name: /Review BUY order/ }));
    expect(screen.getByText("A stop loss is required")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Confirm BUY/ })).toBeNull();
    fireEvent.change(screen.getByLabelText("Stop loss"), { target: { value: "2640" } });
    fireEvent.change(screen.getByLabelText("Take profit"), { target: { value: "2680" } });
    fireEvent.change(screen.getByLabelText("Lot size"), { target: { value: "0.2" } });
    fireEvent.click(screen.getByRole("button", { name: /Review BUY order/ }));
    expect(screen.getByText("Maximum 0.1 lots")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Lot size"), { target: { value: "0.05" } });
    expect(screen.getByText("1 : 3")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Review BUY order/ }));
    expect(screen.getByText(/BUY 0.05 XAUUSD/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm BUY" })).toBeEnabled();
  });
  it("indicator workbench shows live terminal candles (never demo) and blocks invalid settings", () => {
    const candles = Array.from({ length: 60 }, (_, i) => ({ t: 1_800_000_000_000 + i * 900_000, o: 2000 + i, h: 2003 + i, l: 1998 + i, c: 2001 + i }));
    render(<IndicatorWorkbench candles={candles} symbol="XAUUSD" timeframe="M15" updatedLabel="updated 5s ago" digits={2} />);
    expect(screen.getByText(/Live from your MT5 terminal · updated 5s ago/)).toBeInTheDocument();
    expect(screen.queryByText(/Demo data/)).toBeNull();
    expect(screen.getByText(/XAUUSD · M15/)).toBeInTheDocument();
    expect(screen.getByText("Up")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("EMA fast"), { target: { value: "80" } });
    expect(screen.getByText("Slow EMA must be longer than fast EMA")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply to chart" })).toBeDisabled();
  });
  it("EA config form validates locally and cannot save", () => {
    render(<EaConfigForm />);
    fireEvent.change(screen.getByLabelText(/Risk per basket/), { target: { value: "99" } });
    expect(screen.getByText("Maximum 20")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save to EA/ })).toBeDisabled();
  });
});
