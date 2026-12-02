"use client";
import { useActionState } from "react";
import { Trash2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, SelectField, SubmitButton } from "@/components/ui/form";
import { createAlertAction, deleteAlertAction } from "@/lib/actions/alerts";
import { initialState } from "@/lib/actions/state";

export interface AlertRow { id: string; symbol: string; direction: "ABOVE" | "BELOW"; price: number; note: string | null; active: boolean; triggeredAt: string | null; triggeredPrice: number | null }

/** Price alerts: checked against the candles your terminal sends; you get an in-app notification when price reaches the level. */
export function PriceAlerts({ accountId, symbol, alerts }: { accountId: string; symbol: string; alerts: AlertRow[] }) {
  const [state, action] = useActionState(createAlertAction, initialState);
  return (
    <section className="rounded-xl border border-border p-5 sm:p-7" data-alerts>
      <h2 className="text-base font-semibold tracking-tight">Price alerts</h2>
      <p className="mb-6 mt-1 text-sm text-muted">Checked every time your terminal sends prices. You get an in-app notification once, when price reaches the level.</p>
      <form action={action} className="grid gap-4">
        <input type="hidden" name="account" value={accountId} />
        {state.error && <Alert tone="error">{state.error}</Alert>}
        {state.ok && <Alert tone="success">{state.message}</Alert>}
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="Symbol" name="symbol" defaultValue={state.values?.symbol ?? symbol} error={state.fieldErrors?.symbol} />
          <SelectField label="When price is" name="direction" defaultValue={state.values?.direction ?? "ABOVE"} error={state.fieldErrors?.direction}
            options={[{ value: "ABOVE", label: "At or above" }, { value: "BELOW", label: "At or below" }]} />
          <Field label="Price" name="price" inputMode="decimal" defaultValue={state.values?.price} error={state.fieldErrors?.price} />
          <Field label="Note (optional)" name="note" defaultValue={state.values?.note} error={state.fieldErrors?.note} />
        </div>
        <div><SubmitButton size="sm">Create price alert</SubmitButton></div>
      </form>
      {alerts.length > 0 && (
        <ul className="mt-6 divide-y divide-border border-t border-border text-sm">
          {alerts.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3 py-3" data-alert={a.active ? "active" : "triggered"}>
              <span>
                <span className="font-medium">{a.symbol}</span> {a.direction === "ABOVE" ? "≥" : "≤"} <span className="num">{a.price}</span>
                {a.note && <span className="text-subtle"> · {a.note}</span>}
                <span className={`ml-2 rounded px-1.5 py-0.5 text-[10px] uppercase tracking-wider ${a.active ? "bg-surface-2 text-muted" : "bg-positive/15 text-positive"}`}>
                  {a.active ? "Waiting" : `Reached ${a.triggeredPrice ?? ""}`}
                </span>
              </span>
              <form action={deleteAlertAction}><input type="hidden" name="id" value={a.id} />
                <Button type="submit" variant="ghost" size="sm" aria-label={`Delete alert ${a.symbol} ${a.price}`}><Trash2 aria-hidden /></Button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
