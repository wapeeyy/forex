"use client";
import { useActionState, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, SelectField, SubmitButton } from "@/components/ui/form";
import { initialState } from "@/lib/actions/state";
import { createBrokerAccountAction, deleteBrokerAccountAction, updateBrokerAccountAction, updateProfileAction } from "@/lib/actions/app";
import { changePasswordAction, signOutEverywhereAction } from "@/lib/actions/auth";
import type { Profile } from "@/lib/auth";

const TIMEZONES = ["Asia/Kuala_Lumpur", "Asia/Singapore", "Asia/Jakarta", "Asia/Bangkok", "Asia/Dubai", "Asia/Tokyo", "Asia/Hong_Kong", "Europe/London", "Europe/Berlin", "America/New_York", "Australia/Sydney", "UTC"];

export function ProfileForm({ profile, email, readOnly }: { profile: Profile; email: string; readOnly?: boolean }) {
  const [state, action] = useActionState(updateProfileAction, initialState);
  const v = state.values;
  const tz = TIMEZONES.includes(profile.timezone) ? TIMEZONES : [profile.timezone, ...TIMEZONES];
  return (
    <form action={action} className="grid gap-5" noValidate>
      {state.ok && <Alert tone="success">{state.message}</Alert>}
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {readOnly && <Alert tone="warning">Your account is suspended, so your profile is read-only.</Alert>}
      <fieldset disabled={readOnly} className="grid gap-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Full name" name="fullName" autoComplete="name" defaultValue={v?.fullName ?? profile.full_name} error={state.fieldErrors?.fullName} />
        <Field label="Display name" name="displayName" defaultValue={v?.displayName ?? profile.display_name ?? ""} error={state.fieldErrors?.displayName} hint="Shown in the app. Optional." />
        <Field label="Email" name="emailRO" value={email} readOnly disabled hint="Email changes are not available yet." />
        <Field label="Phone (optional)" name="phone" type="tel" autoComplete="tel" placeholder="+60123456789" defaultValue={v?.phone ?? profile.phone_number ?? ""} error={state.fieldErrors?.phone} />
        <Field label="Country code" name="country" maxLength={2} placeholder="MY" defaultValue={v?.country ?? profile.country ?? ""} error={state.fieldErrors?.country} />
        <SelectField label="Timezone" name="timezone" defaultValue={v?.timezone ?? profile.timezone} options={tz.map((t) => ({ value: t, label: t }))} error={state.fieldErrors?.timezone} />
        <Field className="sm:col-span-2" label="Avatar URL (optional)" name="avatarUrl" type="url" placeholder="https://…" defaultValue={v?.avatarUrl ?? profile.avatar_url ?? ""} error={state.fieldErrors?.avatarUrl} />
      </div>
      <div><SubmitButton pendingText="Saving…" disabled={readOnly}>Save profile</SubmitButton></div>
      </fieldset>
    </form>
  );
}

export function ChangePasswordForm() {
  const [state, action] = useActionState(changePasswordAction, initialState);
  return (
    <form action={action} className="grid gap-5" noValidate key={state.ok ? "done" : "form"}>
      {state.ok && <Alert tone="success">{state.message}</Alert>}
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <Field label="Current password" name="current" type="password" autoComplete="current-password" error={state.fieldErrors?.current} />
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="New password" name="password" type="password" autoComplete="new-password" error={state.fieldErrors?.password} hint="12+ characters with upper, lower case and a number." />
        <Field label="Confirm new password" name="confirm" type="password" autoComplete="new-password" error={state.fieldErrors?.confirm} />
      </div>
      <div><SubmitButton pendingText="Updating…">Update password</SubmitButton></div>
    </form>
  );
}

export function SignOutEverywhere() {
  return (
    <ConfirmDialog
      trigger={<Button variant="danger">Sign out of all devices</Button>}
      title="Sign out everywhere?"
      description="This ends every APEX session on all your devices, including this one."
      confirmLabel="Sign out everywhere"
      action={async () => { await signOutEverywhereAction(); }}
    />
  );
}

export interface BrokerAccount {
  id: string; broker_name: string; account_label: string; account_number_reference: string;
  account_type: "DEMO" | "LIVE"; server_name: string; platform: string; connection_status: string; created_at: string;
}

function AccountFields({ v, errors, isNew, disabled }: { v?: Record<string, string>; errors?: Record<string, string | undefined>; isNew: boolean; disabled?: boolean }) {
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Field label="Broker" name="brokerName" placeholder="e.g. Vantage" defaultValue={v?.brokerName} error={errors?.brokerName} disabled={disabled} />
      <Field label="Label" name="label" placeholder="e.g. Gold scalper" defaultValue={v?.label} error={errors?.label} disabled={disabled} />
      {isNew && <Field label="MT5 login number" name="number" inputMode="numeric" autoComplete="off" placeholder="12345678" defaultValue={v?.number} error={errors?.number} disabled={disabled} hint="Login number only — never your password." />}
      <Field label="MT5 server" name="server" autoComplete="off" placeholder="VantageInternational-Demo" defaultValue={v?.server} error={errors?.server} disabled={disabled} />
      <SelectField label="Account type" name="type" defaultValue={v?.type ?? "DEMO"} error={errors?.type} disabled={disabled}
        options={[{ value: "DEMO", label: "Demo" }, { value: "LIVE", label: "Live" }]} />
    </div>
  );
}

export function AddBrokerAccountForm({ disabled }: { disabled?: boolean }) {
  const [state, action] = useActionState(createBrokerAccountAction, initialState);
  return (
    <form action={action} className="grid gap-5" noValidate key={state.ok ? `ok-${Date.now()}` : "form"}>
      {state.ok && <Alert tone="success">{state.message}</Alert>}
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <AccountFields v={state.ok ? undefined : state.values} errors={state.fieldErrors} isNew disabled={disabled} />
      <div><SubmitButton pendingText="Adding…" disabled={disabled}>Add account</SubmitButton></div>
    </form>
  );
}

export function BrokerAccountRow({ account, readOnly, bridge }: { account: BrokerAccount; readOnly?: boolean; bridge?: React.ReactNode }) {
  const [editing, setEditing] = useState(false);
  const [state, action] = useActionState(updateBrokerAccountAction, initialState);
  const a = account;
  return (
    <li className="border-b border-border p-5 last:border-b-0 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium">{a.account_label}</p>
            <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold tracking-wider ${a.account_type === "LIVE" ? "border-accent/50 text-[#ff6b75]" : "border-border-strong text-muted"}`}>{a.account_type}</span>
          </div>
          <p className="mt-1 text-sm text-muted">{a.broker_name} · <span className="num">{a.account_number_reference}</span> · {a.server_name}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border-strong px-2.5 py-1 text-[10.5px] font-medium uppercase tracking-[0.12em] text-muted" data-connection={a.connection_status}>
            <span className="size-1.5 rounded-full bg-current" aria-hidden />{a.connection_status.replace("_", " ")}
          </span>
          {!readOnly && (
            <>
              <Button variant="ghost" size="icon" aria-label={`Edit ${a.account_label}`} onClick={() => setEditing((e) => !e)}><Pencil /></Button>
              <ConfirmDialog
                trigger={<Button variant="ghost" size="icon" aria-label={`Remove ${a.account_label}`}><Trash2 /></Button>}
                title="Remove this trading account?"
                description={<>This removes <strong className="text-foreground">{a.account_label}</strong> ({a.account_number_reference}) from APEX. Nothing changes at your broker.</>}
                confirmLabel="Remove account"
                hidden={{ id: a.id }}
                action={deleteBrokerAccountAction}
              />
            </>
          )}
        </div>
      </div>
      {bridge}
      {editing && (
        <form action={async (fd) => { await action(fd); }} className="mt-5 grid gap-5 rounded-lg border border-border bg-background p-4" noValidate>
          <input type="hidden" name="id" value={a.id} />
          {state.ok && <Alert tone="success">{state.message}</Alert>}
          {state.error && <Alert tone="error">{state.error}</Alert>}
          <AccountFields isNew={false} errors={state.fieldErrors}
            v={state.values ?? { brokerName: a.broker_name, label: a.account_label, server: a.server_name, type: a.account_type }} />
          <div className="flex gap-2"><SubmitButton size="sm" pendingText="Saving…">Save changes</SubmitButton>
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>Close</Button></div>
        </form>
      )}
    </li>
  );
}
