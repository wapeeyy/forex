/** Pure indicator maths (no I/O). Inputs are closing prices oldest → newest. */
export function sma(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    out.push(i >= period - 1 ? sum / period : null);
  }
  return out;
}

/** EMA seeded with the SMA of the first `period` values (standard MT5/TradingView behaviour). */
export function ema(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (period < 1 || values.length < period) return out;
  const k = 2 / (period + 1);
  let prev = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) { prev = values[i] * k + prev * (1 - k); out[i] = prev; }
  return out;
}

/** RSI with Wilder smoothing. */
export function rsi(values: number[], period = 14): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (values.length <= period) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) { const d = values[i] - values[i - 1]; if (d >= 0) gain += d; else loss -= d; }
  gain /= period; loss /= period;
  const val = (g: number, l: number) => (l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l));
  out[period] = val(gain, loss);
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = val(gain, loss);
  }
  return out;
}

export function macd(values: number[], fast = 12, slow = 26, signal = 9) {
  const f = ema(values, fast), s = ema(values, slow);
  const line = values.map((_, i) => (f[i] != null && s[i] != null ? (f[i] as number) - (s[i] as number) : null));
  const firstIdx = line.findIndex((v) => v != null);
  const sig: (number | null)[] = new Array(values.length).fill(null);
  if (firstIdx >= 0) {
    const e = ema(line.slice(firstIdx) as number[], signal);
    e.forEach((v, j) => (sig[firstIdx + j] = v));
  }
  const hist = line.map((v, i) => (v != null && sig[i] != null ? v - (sig[i] as number) : null));
  return { line, signal: sig, hist };
}

/** Swing-pivot support/resistance: a high/low that is the extreme of `width` bars on both sides. */
export function pivotLevels(highs: number[], lows: number[], width = 3, max = 3) {
  const res: number[] = [], sup: number[] = [];
  for (let i = width; i < highs.length - width; i++) {
    const hi = highs.slice(i - width, i + width + 1), lo = lows.slice(i - width, i + width + 1);
    if (highs[i] === Math.max(...hi)) res.push(highs[i]);
    if (lows[i] === Math.min(...lo)) sup.push(lows[i]);
  }
  return { resistance: res.slice(-max), support: sup.slice(-max) };
}

export type Trend = "UP" | "DOWN" | "FLAT";
export function trend(fastEma: number | null, slowEma: number | null, tolerance = 0.0002): Trend {
  if (fastEma == null || slowEma == null) return "FLAT";
  const d = (fastEma - slowEma) / slowEma;
  return d > tolerance ? "UP" : d < -tolerance ? "DOWN" : "FLAT";
}

export interface IndicatorSettings { emaFast: number; emaSlow: number; rsiPeriod: number; rsiOverbought: number; rsiOversold: number; macdFast: number; macdSlow: number; macdSignal: number }
export const DEFAULT_SETTINGS: IndicatorSettings = { emaFast: 21, emaSlow: 50, rsiPeriod: 14, rsiOverbought: 70, rsiOversold: 30, macdFast: 12, macdSlow: 26, macdSignal: 9 };

export function validateIndicatorSettings(s: IndicatorSettings): Partial<Record<keyof IndicatorSettings, string>> {
  const e: Partial<Record<keyof IndicatorSettings, string>> = {};
  const int = (k: keyof IndicatorSettings, min: number, max: number) => {
    const v = s[k];
    if (!Number.isInteger(v) || v < min || v > max) e[k] = `Whole number ${min}–${max}`;
  };
  int("emaFast", 2, 200); int("emaSlow", 3, 400); int("rsiPeriod", 2, 100);
  int("rsiOverbought", 51, 99); int("rsiOversold", 1, 49);
  int("macdFast", 2, 100); int("macdSlow", 3, 200); int("macdSignal", 2, 100);
  if (!e.emaFast && !e.emaSlow && s.emaFast >= s.emaSlow) e.emaSlow = "Slow EMA must be longer than fast EMA";
  if (!e.macdFast && !e.macdSlow && s.macdFast >= s.macdSlow) e.macdSlow = "Slow period must be longer than fast period";
  return e;
}

/** Deterministic demo candles (labelled demo wherever shown). */
export function demoCandles(n = 120, seed = 5, start = 2650) {
  let x = seed;
  const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647);
  const out: { o: number; h: number; l: number; c: number }[] = [];
  let p = start;
  for (let i = 0; i < n; i++) {
    const o = p, c = o + (rnd() - 0.48) * 4.2;
    const h = Math.max(o, c) + rnd() * 1.6, l = Math.min(o, c) - rnd() * 1.6;
    out.push({ o: +o.toFixed(2), h: +h.toFixed(2), l: +l.toFixed(2), c: +c.toFixed(2) });
    p = c;
  }
  return out;
}
