"use client";
import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Field, SubmitButton } from "@/components/ui/form";
import { saveRiskSettingsAction } from "@/lib/actions/app";
import { initialState } from "@/lib/actions/state";
import { RISK_KEYS } from "@/lib/risk";

export function RiskSettingsForm({ accountId, settings, ceilings, readOnly }: { accountId: string; settings: Record<string, number>; ceilings: Record<string, number>; readOnly?: boolean }) {
  const [state, action] = useActionState(saveRiskSettingsAction, initialState);
  return (
    <form action={action} noValidate className="grid gap-5">
      <input type="hidden" name="accountId" value={accountId} /><input type="hidden" name="ceilings" value={JSON.stringify(ceilings)} />
      {state.ok && <Alert tone="success">{state.message}</Alert>}
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <fieldset disabled={readOnly} className="grid gap-5 sm:grid-cols-2">
        {RISK_KEYS.map((k) => (
          <Field key={k.key} name={k.key} label={<>{k.label} <span className="font-normal text-subtle">· {k.unit}</span></>} inputMode="decimal"
            defaultValue={state.values?.[k.key] ?? (settings[k.key] != null ? String(settings[k.key]) : "")} error={state.fieldErrors?.[k.key]}
            hint={ceilings[k.key] != null ? `Admin limit: ${ceilings[k.key]}` : `Allowed ${k.min}–${k.max}. Empty = not set.`} />
        ))}
      </fieldset>
      <div><SubmitButton disabled={readOnly} pendingText="Saving…">Save risk settings</SubmitButton></div>
    </form>
  );
}
