"use client";
import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Field, SubmitButton } from "@/components/ui/form";
import { configureManualAction } from "@/lib/actions/manual";
import { initialState } from "@/lib/actions/state";

/** Per-account switch for MANUAL. Turning it on needs the typed phrase; the platform flag and the bridge input must also be on. */
export function ManualSettings({ accountId, login, enabled, maxLot, platformOn }: { accountId: string; login: string; enabled: boolean; maxLot: number; platformOn: boolean }) {
  const [state, action] = useActionState(configureManualAction, initialState);
  const router = useRouter();
  useEffect(() => { if (state.ok) router.refresh(); }, [state, router]);
  const phrase = `ENABLE MANUAL ${login}`;
  return (
    <section className="rounded-xl border border-border p-5 sm:p-7" data-manual-settings>
      <h2 className="text-base font-semibold tracking-tight">MANUAL for this account: <span className={enabled ? "text-positive" : "text-muted"} data-manual-state>{enabled ? "ON" : "OFF"}</span></h2>
      <p className="mb-5 mt-1 text-sm text-muted">Orders run on your own MT5 terminal through the APEX Bridge (input <code>InpEnableTrading=true</code>). Every order needs a stop loss and is capped by your max lot.</p>
      {!platformOn && <Alert tone="warning" className="mb-4">The platform owner hasn&apos;t switched MANUAL on yet. You can prepare your settings now.</Alert>}
      {state.error && <Alert tone="error" className="mb-4">{state.error}</Alert>}
      {state.ok && <Alert tone="success" className="mb-4">{state.message}</Alert>}
      <form action={action} className="grid gap-4">
        <input type="hidden" name="account" value={accountId} />
        <input type="hidden" name="enabled" value={enabled ? "false" : "true"} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Max lot per order" name="maxLot" inputMode="decimal" defaultValue={state.values?.maxLot ?? String(maxLot)} error={state.fieldErrors?.maxLot} />
          {!enabled && <Field label={<>Type <code className="text-foreground">{phrase}</code> to confirm</>} name="confirm" autoComplete="off" defaultValue={state.values?.confirm} error={state.fieldErrors?.confirm} />}
        </div>
        <div><SubmitButton size="sm" variant={enabled ? "outline" : "primary"}>{enabled ? "Turn MANUAL off" : "Turn MANUAL on"}</SubmitButton></div>
      </form>
    </section>
  );
}
