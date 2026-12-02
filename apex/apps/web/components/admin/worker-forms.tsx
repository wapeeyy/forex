"use client";
import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Field, SelectField, SubmitButton } from "@/components/ui/form";
import { createWorkerAction, type WorkerTokenState } from "@/lib/actions/admin";

export function CreateWorkerForm() {
  const [state, action] = useActionState<WorkerTokenState, FormData>(createWorkerAction, {});
  return (
    <form action={action} className="grid gap-4">
      {state.token && <Alert tone="warning"><p className="font-medium">Worker token — shown once. Set it as APEX_WORKER_TOKEN on the VPS.</p><code className="num mt-2 block break-all text-[11px] text-foreground" data-worker-token>{state.token}</code></Alert>}
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <div className="grid gap-4 sm:grid-cols-4">
        <Field label="Name" name="name" placeholder="vps-sg-01" />
        <Field label="Region" name="region" placeholder="Singapore" />
        <SelectField label="Type" name="os" options={[{ value: "sim", label: "Simulation" }, { value: "windows", label: "Windows VPS" }]} />
        <Field label="Capacity (terminals)" name="capacity" inputMode="numeric" defaultValue="8" />
      </div>
      <div><SubmitButton size="sm" variant="outline">Register worker</SubmitButton></div>
    </form>
  );
}
