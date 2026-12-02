"use client";
import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Field, SubmitButton } from "@/components/ui/form";
import { submitIbAction } from "@/lib/actions/app";
import { initialState } from "@/lib/actions/state";

export function IbForm({ disabled }: { disabled?: boolean }) {
  const [state, action] = useActionState(submitIbAction, initialState);
  if (state.ok) return <Alert tone="success">{state.message}</Alert>;
  return (
    <form action={action} noValidate className="grid gap-4">
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <fieldset disabled={disabled} className="grid gap-4 sm:grid-cols-2">
        <Field label="Broker" name="broker" placeholder="e.g. XM" defaultValue={state.values?.broker} error={state.fieldErrors?.broker} />
        <Field label="MT5 login opened under the APEX IB link" name="account" inputMode="numeric" defaultValue={state.values?.account} error={state.fieldErrors?.account} />
      </fieldset>
      <div><SubmitButton size="sm" variant="outline" disabled={disabled}>Request IB verification</SubmitButton></div>
    </form>
  );
}
