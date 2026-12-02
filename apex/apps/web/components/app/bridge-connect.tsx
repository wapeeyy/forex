"use client";
import { useActionState } from "react";
import { Copy, KeyRound } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SubmitButton } from "@/components/ui/form";
import { createBridgeTokenAction, revokeBridgeTokenAction, type TokenState } from "@/lib/actions/app";

export function BridgeConnect({ accountId, activePrefix, lastUsed, disabled }: { accountId: string; activePrefix: string | null; lastUsed: string | null; disabled?: boolean }) {
  const [state, action] = useActionState<TokenState, FormData>(createBridgeTokenAction, {});
  return (
    <div className="mt-4 grid gap-3 rounded-lg border border-border bg-background p-4" data-bridge-connect>
      <p className="flex items-center gap-2 text-sm font-medium"><KeyRound className="size-4" aria-hidden /> APEX Bridge (read-only)</p>
      <p className="text-xs leading-relaxed text-subtle">
        {activePrefix ? <>Active token <span className="num text-muted">{activePrefix}…</span> · last used {lastUsed ? new Date(lastUsed).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "never"}.</> : "No bridge token yet."}{" "}
        The bridge only reports balance, equity, margin and positions. It cannot trade.
      </p>
      {state.token && (
        <Alert tone="warning">
          <p className="font-medium">Copy this token now — it won&apos;t be shown again.</p>
          <div className="mt-2 flex items-center gap-2"><code className="num block min-w-0 flex-1 break-all rounded bg-surface-2 px-2 py-1.5 text-[11px] text-foreground" data-new-token>{state.token}</code>
            <Button type="button" size="icon" variant="ghost" aria-label="Copy token" onClick={() => navigator.clipboard?.writeText(state.token!)}><Copy /></Button></div>
          <p className="mt-2">Paste it into <span className="num">InpAgentToken</span> of ApexBridgeReadOnly in MT5. Any previous token stopped working.</p>
        </Alert>
      )}
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <div className="flex flex-wrap gap-2">
        <form action={action}><input type="hidden" name="id" value={accountId} />
          <SubmitButton size="sm" variant="outline" disabled={disabled} pendingText="Creating…">{activePrefix ? "Rotate token" : "Create bridge token"}</SubmitButton></form>
        {activePrefix && (
          <ConfirmDialog trigger={<Button size="sm" variant="ghost">Revoke</Button>} title="Revoke bridge token?" confirmLabel="Revoke"
            description="The bridge in MT5 stops reporting immediately. Status will show DISCONNECTED." hidden={{ id: accountId }} action={revokeBridgeTokenAction} />
        )}
      </div>
    </div>
  );
}
