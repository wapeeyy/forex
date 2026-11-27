/**
 * DEMO DATA — simulated values used only to illustrate the interface.
 * Never present these as live broker data. Every component that renders
 * this module must show <DemoLabel />.
 */
export const DEMO = true as const;

export const demoAccount = {
  label: "Demo · XAUUSD",
  balance: 10_000,
  equity: 10_184.6,
  dailyPl: 184.6,
  winRate: 0.64,
  drawdown: 0.021,
  openPositions: 2,
};

/** Deterministic pseudo-random equity curve so builds are reproducible. */
export function demoEquityCurve(points = 48, seed = 7): number[] {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const out: number[] = [];
  let v = 10_000;
  for (let i = 0; i < points; i++) {
    v += (rnd() - 0.42) * 40;
    out.push(Math.round(v * 100) / 100);
  }
  return out;
}
