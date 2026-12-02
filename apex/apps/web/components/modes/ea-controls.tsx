"use client";
import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requestCommandAction, type CommandState } from "@/lib/actions/app";
import { COMMAND_HELP, COMMAND_STATUS, newIdempotencyKey } from "@/lib/trading/commands";
import type { AccountView, EaCommand } from "@/lib/trading/types";
import { NotAvailableButton } from "./not-available";

type Cmd = "START" | "PAUSE" | "RESUME" | "SAFE_STOP" | "CLOSE_ALL";

function CommandDialog({ accountId, type, label, login, danger }: { accountId: string; type: Cmd; label: string; login: string; danger?: boolean }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState("");
  const [typed, setTyped] = useState("");
  const [state, action, pending] = useActionState<CommandState, FormData>(requestCommandAction, {});
  const router = useRouter();
  useEffect(() => { if (state.ok) router.refresh(); }, [state.ok, state.commandId, router]);
  const needTyped = type === "CLOSE_ALL";
  const expected = `CLOSE ALL ${login}`;
  return (
    <Dialog.Root open={open} onOpenChange={(o) => { setOpen(o); if (o) { setKey(newIdempotencyKey()); setTyped(""); } }}>
      <Dialog.Trigger asChild><Button variant={danger ? "danger" : "outline"} data-command={type}>{label}</Button></Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-surface p-6">
          <Dialog.Title className="text-lg font-semibold tracking-tight">{label}?</Dialog.Title>
          <Dialog.Description className="mt-2 text-sm leading-relaxed text-muted">{COMMAND_HELP[type]} The command expires after 60 seconds if the terminal does not pick it up.</Dialog.Description>
          {state.ok ? (
            <div className="mt-5 grid gap-4"><Alert tone="info">{state.message}</Alert>
              <Dialog.Close asChild><Button>Close</Button></Dialog.Close></div>
          ) : (
            <form action={action} className="mt-5 grid gap-4">
              <input type="hidden" name="accountId" value={accountId} /><input type="hidden" name="type" value={type} />
              <input type="hidden" name="idempotencyKey" value={key} />
              {needTyped && (
                <div className="grid gap-2"><label htmlFor="confirm" className="text-[13px]">Type <span className="num text-foreground">{expected}</span> to confirm</label>
                  <Input id="confirm" name="confirm" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} /></div>
              )}
              {state.error && <Alert tone="error">{state.error}</Alert>}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Dialog.Close asChild><Button type="button" variant="outline">Cancel</Button></Dialog.Close>
                <Button type="submit" variant={danger ? "danger" : "primary"} disabled={pending || (needTyped && typed !== expected)}>{pending ? "Sending…" : `Request ${label.toLowerCase()}`}</Button>
              </div>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function CommandHistory({ commands }: { commands: EaCommand[] }) {
  if (!commands.length) return <p className="py-6 text-center text-sm text-subtle">No commands yet.</p>;
  return (
    <ul className="divide-y divide-border rounded-lg border border-border" aria-label="Command history">
      {commands.map((c) => {
        const s = COMMAND_STATUS[c.status];
        return (
          <li key={c.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3" data-command-status={c.status}>
            <div className="min-w-0">
              <p className="text-sm font-medium">#{c.seq} {c.type.replace("_", " ")} {c.requested_by !== "user" && <span className="text-xs text-subtle">· by {c.requested_by.replace("_", " ")}</span>}</p>
              <p className="num mt-0.5 text-[11px] text-subtle">{new Date(c.requested_at).toISOString().slice(11, 19)} UTC{c.confirmed_state ? ` · EA: ${c.confirmed_state}` : ""}{c.error_code ? ` · ${c.error_code === "ea_no_ack" ? "EA did not apply it (hook missing or EA stopped)" : c.error_code}` : ""}</p>
            </div>
            <Badge variant={s.tone}>{s.label}</Badge>
          </li>
        );
      })}
    </ul>
  );
}

export function EaControls({ account, userActive, commands, closeAllEnabled }: { account: AccountView; userActive: boolean; commands: EaCommand[]; closeAllEnabled: boolean }) {
  const router = useRouter();
  const open = commands.some((c) => !COMMAND_STATUS[c.status].final);
  useEffect(() => { if (!open) return; const t = setInterval(() => router.refresh(), 4000); return () => clearInterval(t); }, [open, router]);
  const hook = account.snapshot?.hookActive;
  return (
    <div className="grid gap-5">
      <p className="mt-1 text-sm text-muted">A request is not a result: the EA state changes only after the terminal confirms. PAUSE and SAFE STOP block new entries only — open positions keep their protection.</p>
      {hook !== true && (
        <Alert tone="warning">EA hook: <strong>not installed / not reporting</strong>. Commands will set the terminal flag, but the strategy EA does not obey it until the owner-approved hook is added. EA state stays UNKNOWN.</Alert>
      )}
      {!userActive ? <Alert tone="warning">Your account is restricted — commands are disabled.</Alert> : (
        <div className="flex flex-wrap gap-2">
          <CommandDialog accountId={account.id} login={account.login} type="START" label="Start" />
          <CommandDialog accountId={account.id} login={account.login} type="PAUSE" label="Pause" />
          <CommandDialog accountId={account.id} login={account.login} type="RESUME" label="Resume" />
          <CommandDialog accountId={account.id} login={account.login} type="SAFE_STOP" label="Safe stop" />
          {closeAllEnabled ? <CommandDialog accountId={account.id} login={account.login} type="CLOSE_ALL" label="Close all" danger />
            : <NotAvailableButton variant="danger" title="Requires owner approval">Close all</NotAvailableButton>}
        </div>
      )}
      <div><p className="mb-2 text-xs font-medium uppercase tracking-[0.12em] text-subtle">Recent commands</p><CommandHistory commands={commands} /></div>
    </div>
  );
}
