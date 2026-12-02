"use client";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LOT_MIN, LOT_STEP, riskReward, validateTicket, type Ticket } from "@/lib/manual";
import { cn } from "@/lib/utils";
import { NotAvailableButton } from "./not-available";

const SYMBOLS = ["XAUUSD", "EURUSD", "GBPUSD", "USDJPY"];
const num = (s: string) => (s.trim() === "" ? Number.NaN : Number(s));
const opt = (s: string) => (s.trim() === "" ? null : Number(s));

/** Layout + validation for a manual order. No order is ever sent — execution is not enabled. */
export function OrderTicket({ maxLot }: { maxLot?: number }) {
  const [f, setF] = useState({ symbol: "XAUUSD", side: "BUY" as "BUY" | "SELL", lots: "0.01", entry: "", sl: "", tp: "" });
  const [touched, setTouched] = useState(false);
  const t: Ticket = { symbol: f.symbol, side: f.side, lots: num(f.lots), entry: num(f.entry), sl: opt(f.sl), tp: opt(f.tp) };
  const errors = validateTicket(t, maxLot);
  const rr = Object.keys(errors).length ? null : riskReward(t);
  const show = (k: keyof Ticket) => touched && errors[k];

  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); setTouched(true); }} className="grid gap-5" data-order-ticket>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Side">
        {(["BUY", "SELL"] as const).map((s) => (
          <button key={s} type="button" role="radio" aria-checked={f.side === s} onClick={() => setF({ ...f, side: s })}
            className={cn("h-11 rounded-md border text-sm font-semibold tracking-wider", f.side === s ? (s === "BUY" ? "border-positive/60 bg-positive/10 text-positive" : "border-negative/60 bg-negative/10 text-negative") : "border-border-strong text-muted")}>{s}</button>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2"><Label htmlFor="m-symbol">Symbol</Label>
          <select id="m-symbol" value={f.symbol} onChange={(e) => setF({ ...f, symbol: e.target.value })} className="h-11 rounded-md border border-border-strong bg-background px-3 text-[15px]">
            {SYMBOLS.map((s) => <option key={s}>{s}</option>)}</select></div>
        {([["lots", "Lot size", `Min ${LOT_MIN}, step ${LOT_STEP}`], ["entry", "Planned entry price", "Used for validation and R:R only"], ["sl", "Stop loss", "Optional — strongly recommended"], ["tp", "Take profit", "Optional"]] as const).map(([k, label, hint]) => (
          <div key={k} className="grid gap-2"><Label htmlFor={`m-${k}`}>{label}</Label>
            <Input id={`m-${k}`} inputMode="decimal" value={f[k]} aria-invalid={!!show(k)} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
            {show(k) ? <p className="text-xs text-negative" role="alert">{errors[k]}</p> : <p className="text-xs text-subtle">{hint}</p>}</div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border">
        <div className="bg-background p-3"><p className="text-[11px] uppercase tracking-[0.14em] text-subtle">Risk : reward</p><p className="num mt-1 text-lg" data-rr>{rr == null ? "—" : `1 : ${rr}`}</p></div>
        <div className="bg-background p-3"><p className="text-[11px] uppercase tracking-[0.14em] text-subtle">Stop loss set</p><p className={cn("mt-1 text-sm", t.sl == null && "text-warning")}>{t.sl == null ? "No — risk unbounded" : "Yes"}</p></div>
      </div>
      {touched && !Object.keys(errors).length && <Alert tone="success">Ticket is valid. Order sending is not available — nothing was sent.</Alert>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="h-10 rounded-md border border-border-strong px-4 text-sm hover:bg-surface-2">Check ticket</button>
        <NotAvailableButton variant={f.side === "BUY" ? "primary" : "danger"}>Place {f.side}</NotAvailableButton>
      </div>
    </form>
  );
}
