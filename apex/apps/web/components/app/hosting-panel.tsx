"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Cloud, Lock } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hostingKeyAction, requestHostingAction, stopHostingAction } from "@/lib/actions/hosting";
import { encryptForWorker } from "@/lib/hosting-crypto";

export interface Template { id: string; name: string; servers: string[]; note: string | null }
export interface Hosting { status: string; message: string | null; template_id: string; server_name: string }

const LABEL: Record<string, string> = {
  PENDING: "Waiting for the APEX server", PROVISIONING: "Starting your MT5 on APEX…", RUNNING: "Running on APEX",
  LOGIN_FAILED: "Login failed", BROKER_UNSUPPORTED: "Broker not supported yet", FAILED: "Problem", STOP_REQUESTED: "Stopping…", STOPPED: "Stopped",
};
const ACTIVE = new Set(["PENDING", "PROVISIONING", "RUNNING", "STOP_REQUESTED"]);

/** "Host on APEX": APEX runs this account's MT5 + EA on its server. The password is encrypted in this browser. */
export function HostingPanel({ accountId, login, server, templates, hosting, disabled }: {
  accountId: string; login: string; server: string; templates: Template[]; hosting: Hosting | null; disabled?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [tpl, setTpl] = useState(templates.find((t) => t.servers.includes(server))?.id ?? templates[0]?.id ?? "OTHER");
  const [srv, setSrv] = useState(server);
  const [pw, setPw] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const t = templates.find((x) => x.id === tpl);
  const active = hosting && ACTIVE.has(hosting.status);

  const submit = () => start(async () => {
    setErr(null);
    if (!pw) { setErr("Enter your MT5 trading password."); return; }
    const k = await hostingKeyAction();
    if (!k.available || !k.public_key || !k.worker_id) { setErr("No hosting capacity right now. Try again later."); return; }
    let ciphertext: string;
    try { ciphertext = await encryptForWorker(k.public_key, { account_id: accountId, login, password: pw }); }
    catch { setErr("Your browser couldn't encrypt the password. Update the browser and try again."); return; }
    setPw("");
    const r = await requestHostingAction({ account: accountId, worker: k.worker_id, template: tpl, server: srv, ciphertext });
    if (r.error) { setErr(r.error); return; }
    setOpen(false); router.refresh();
  });
  const stop = () => start(async () => { const r = await stopHostingAction(accountId); if (r.error) setErr(r.error); else router.refresh(); });

  return (
    <div className="mt-4 rounded-lg border border-border p-4" data-hosting={hosting?.status ?? "NONE"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="inline-flex items-center gap-2 text-sm font-medium"><Cloud className="size-4" aria-hidden /> Host on APEX
          {hosting && <span className={`rounded px-1.5 py-0.5 text-[10px] uppercase tracking-wider ${hosting.status === "RUNNING" ? "bg-positive/15 text-positive" : ACTIVE.has(hosting.status) ? "bg-surface-2 text-muted" : "bg-negative/15 text-negative"}`} data-hosting-status>{LABEL[hosting.status] ?? hosting.status}</span>}
        </p>
        {active
          ? <Button size="sm" variant="outline" onClick={stop} disabled={busy || disabled || hosting?.status === "STOP_REQUESTED"}>Stop hosting</Button>
          : !open && <Button size="sm" onClick={() => setOpen(true)} disabled={disabled}>{hosting ? "Try again" : "Host my MT5 on APEX"}</Button>}
      </div>
      {!open && <p className="mt-1 text-xs text-subtle">{hosting?.message ?? "No VPS needed: APEX runs MT5 and the EA for this account on its own server, 24/7."}</p>}
      {open && (
        <div className="mt-4 grid gap-4">
          <Alert tone="info"><span className="inline-flex items-center gap-1.5 font-medium"><Lock className="size-3.5" aria-hidden /> Your password is encrypted on this device.</span>{" "}
            Only the APEX MT5 server can decrypt it, to log your terminal in. APEX staff, the website and the database cannot read it. You can stop hosting at any time.</Alert>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="grid gap-2"><Label htmlFor={`h-b-${accountId}`}>Broker</Label>
              <select id={`h-b-${accountId}`} value={tpl} onChange={(e) => setTpl(e.target.value)} className="h-11 rounded-md border border-border-strong bg-background px-3 text-[15px]">
                {templates.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
              {t?.note && <p className="text-xs text-subtle">{t.note}</p>}</div>
            <div className="grid gap-2"><Label htmlFor={`h-s-${accountId}`}>MT5 server</Label>
              <Input id={`h-s-${accountId}`} list={`h-sl-${accountId}`} value={srv} onChange={(e) => setSrv(e.target.value)} />
              <datalist id={`h-sl-${accountId}`}>{t?.servers.map((s) => <option key={s} value={s} />)}</datalist></div>
            <div className="grid gap-2"><Label htmlFor={`h-p-${accountId}`}>MT5 trading password (login {login})</Label>
              <Input id={`h-p-${accountId}`} type="password" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
          </div>
          {err && <Alert tone="error">{err}</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button onClick={submit} disabled={busy} aria-busy={busy}>Encrypt &amp; start hosting</Button>
            <Button variant="outline" onClick={() => { setOpen(false); setPw(""); }}>Cancel</Button>
          </div>
        </div>
      )}
      {!open && err && <Alert tone="error" className="mt-3">{err}</Alert>}
    </div>
  );
}
