"use client";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DEFAULT_SETTINGS, ema, macd, pivotLevels, rsi, trend, validateIndicatorSettings, type IndicatorSettings } from "@/lib/indicators";

const W = 720, H = 260, PAD = 8;

function scaleY(min: number, max: number, h: number) { return (v: number) => PAD + (1 - (v - min) / (max - min || 1)) * (h - PAD * 2); }
const line = (vals: (number | null)[], x: (i: number) => number, y: (v: number) => number) =>
  vals.map((v, i) => (v == null ? "" : `${vals[i - 1] == null ? "M" : "L"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`)).join(" ");

const FIELDS: [keyof IndicatorSettings, string][] = [
  ["emaFast", "EMA fast"], ["emaSlow", "EMA slow"], ["rsiPeriod", "RSI period"], ["rsiOverbought", "RSI overbought"],
  ["rsiOversold", "RSI oversold"], ["macdFast", "MACD fast"], ["macdSlow", "MACD slow"], ["macdSignal", "MACD signal"],
];

export interface WorkbenchCandle { t: number; o: number; h: number; l: number; c: number }

/** Live candles from the customer's own MT5 terminal (never demo data). */
export function IndicatorWorkbench({ candles, symbol, timeframe, updatedLabel, digits }: {
  candles: WorkbenchCandle[]; symbol: string; timeframe: string; updatedLabel: string; digits: number;
}) {
  const [draft, setDraft] = useState<Record<string, string>>(Object.fromEntries(Object.entries(DEFAULT_SETTINGS).map(([k, v]) => [k, String(v)])));
  const [applied, setApplied] = useState<IndicatorSettings>(DEFAULT_SETTINGS);
  const parsed = Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, v.trim() === "" ? Number.NaN : Number(v)])) as unknown as IndicatorSettings;
  const errors = validateIndicatorSettings(parsed);

  const closes = candles.map((c) => c.c);
  const f = ema(closes, applied.emaFast), s = ema(closes, applied.emaSlow);
  const r = rsi(closes, applied.rsiPeriod);
  const m = macd(closes, applied.macdFast, applied.macdSlow, applied.macdSignal);
  const lv = pivotLevels(candles.map((c) => c.h), candles.map((c) => c.l));
  const last = closes.length - 1;
  const tr = trend(f[last], s[last]);
  const lastRsi = r[last];

  const min = Math.min(...candles.map((c) => c.l)), max = Math.max(...candles.map((c) => c.h));
  const x = (i: number) => PAD + (i / (candles.length - 1)) * (W - PAD * 2);
  const y = scaleY(min, max, H);
  const cw = Math.max(1.5, (W - PAD * 2) / candles.length - 1.5);
  const ry = scaleY(0, 100, 90);
  const hv = m.hist.filter((v): v is number => v != null), hmax = Math.max(...hv.map(Math.abs), 0.0001);
  const my = scaleY(-hmax, hmax, 90);

  return (
    <div className="grid gap-6">
      <section className="overflow-hidden rounded-xl border border-border" data-chart>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5">
          <p className="text-sm font-medium">{symbol} · {timeframe} <span className="text-subtle">· {candles.length} bars</span></p>
          <span className="inline-flex items-center gap-1.5 text-xs text-muted" data-source="terminal"><span className="size-1.5 rounded-full bg-positive" aria-hidden />Live from your MT5 terminal · {updatedLabel}</span>
        </div>
        <div className="px-1 pt-3">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-56 w-full sm:h-72" role="img" aria-label={`${symbol} ${timeframe} price chart with EMA and support/resistance`}>
            {lv.resistance.map((v, i) => <line key={`r${i}`} x1={0} x2={W} y1={y(v)} y2={y(v)} stroke="var(--negative)" strokeOpacity=".35" strokeDasharray="4 6" />)}
            {lv.support.map((v, i) => <line key={`s${i}`} x1={0} x2={W} y1={y(v)} y2={y(v)} stroke="var(--positive)" strokeOpacity=".35" strokeDasharray="4 6" />)}
            {candles.map((c, i) => {
              const up = c.c >= c.o;
              return <g key={i} stroke={up ? "var(--positive)" : "var(--negative)"} fill={up ? "var(--positive)" : "var(--negative)"}>
                <line x1={x(i)} x2={x(i)} y1={y(c.h)} y2={y(c.l)} strokeWidth="1" />
                <rect x={x(i) - cw / 2} width={cw} y={y(Math.max(c.o, c.c))} height={Math.max(1, Math.abs(y(c.o) - y(c.c)))} />
              </g>;
            })}
            <path d={line(f, x, y)} fill="none" stroke="#f5f5f5" strokeWidth="1.5" />
            <path d={line(s, x, y)} fill="none" stroke="var(--accent)" strokeWidth="1.5" />
          </svg>
        </div>
        <div className="grid border-t border-border sm:grid-cols-2">
          <div className="px-1 py-2 sm:border-r sm:border-border">
            <p className="px-3 text-[11px] uppercase tracking-[0.12em] text-subtle">RSI ({applied.rsiPeriod})</p>
            <svg viewBox={`0 0 ${W} 90`} className="h-20 w-full" aria-label="RSI">
              <line x1={0} x2={W} y1={ry(applied.rsiOverbought)} y2={ry(applied.rsiOverbought)} stroke="var(--border-strong)" strokeDasharray="3 5" />
              <line x1={0} x2={W} y1={ry(applied.rsiOversold)} y2={ry(applied.rsiOversold)} stroke="var(--border-strong)" strokeDasharray="3 5" />
              <path d={line(r, x, ry)} fill="none" stroke="var(--info)" strokeWidth="1.5" />
            </svg>
          </div>
          <div className="px-1 py-2">
            <p className="px-3 text-[11px] uppercase tracking-[0.12em] text-subtle">MACD ({applied.macdFast},{applied.macdSlow},{applied.macdSignal})</p>
            <svg viewBox={`0 0 ${W} 90`} className="h-20 w-full" aria-label="MACD">
              {m.hist.map((v, i) => v == null ? null : <rect key={i} x={x(i) - cw / 2} width={cw} y={Math.min(my(0), my(v))} height={Math.abs(my(v) - my(0))} fill={v >= 0 ? "var(--positive)" : "var(--negative)"} opacity=".6" />)}
              <path d={line(m.line, x, my)} fill="none" stroke="#f5f5f5" strokeWidth="1.2" />
              <path d={line(m.signal, x, my)} fill="none" stroke="var(--accent)" strokeWidth="1.2" />
            </svg>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border lg:grid-cols-4" aria-label="Indicator summary">
        {[
          ["Trend (EMA)", tr === "UP" ? "Up" : tr === "DOWN" ? "Down" : "Flat"],
          ["RSI", lastRsi == null ? "—" : `${lastRsi.toFixed(1)}${lastRsi >= applied.rsiOverbought ? " · overbought" : lastRsi <= applied.rsiOversold ? " · oversold" : ""}`],
          ["Resistance", lv.resistance.length ? lv.resistance.map((v) => v.toFixed(digits)).join(" · ") : "—"],
          ["Support", lv.support.length ? lv.support.map((v) => v.toFixed(digits)).join(" · ") : "—"],
        ].map(([k, v]) => <div key={k} className="bg-background p-4"><p className="text-[11px] uppercase tracking-[0.14em] text-subtle">{k}</p><p className="num mt-1.5 text-sm" data-summary={k}>{v}</p></div>)}
        <p className="col-span-2 bg-background px-4 pb-3 text-[11px] text-subtle lg:col-span-4">Calculated from your terminal&apos;s candles. Not a trading signal and not advice.</p>
      </section>

      <section className="rounded-xl border border-border p-5 sm:p-7">
        <h2 className="text-base font-semibold tracking-tight">Indicator settings</h2>
        <p className="mb-6 mt-1 text-sm text-muted">Changes apply to this chart on this device only.</p>
        <form noValidate onSubmit={(e) => { e.preventDefault(); if (!Object.keys(errors).length) setApplied(parsed); }} className="grid gap-5">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {FIELDS.map(([k, label]) => (
              <div key={k} className="grid gap-2">
                <Label htmlFor={`i-${k}`}>{label}</Label>
                <Input id={`i-${k}`} inputMode="numeric" value={draft[k]} aria-invalid={!!errors[k]} onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))} />
                {errors[k] && <p className="text-xs text-negative" role="alert">{errors[k]}</p>}
              </div>
            ))}
          </div>
          {Object.keys(errors).length > 0 && <Alert tone="error">Fix the highlighted settings to apply them.</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={Object.keys(errors).length > 0}>Apply to chart</Button>
          </div>
        </form>
      </section>
    </div>
  );
}
