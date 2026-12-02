import { Server } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/app/page-parts";
import { CreateWorkerForm } from "@/components/admin/worker-forms";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { requireAdmin } from "@/lib/auth";
import { assignAccountAction, setWorkerStatusAction } from "@/lib/actions/admin";
import { createClient } from "@/lib/supabase/server";
import { ageLabel } from "@/lib/trading/metrics";

export const metadata = { title: "Workers" };

function health(last: string | null, now: number) {
  if (!last) return "NEVER_SEEN";
  const age = (now - Date.parse(last)) / 1000;
  return age <= 30 ? "HEALTHY" : age <= 60 ? "STALE" : "DISCONNECTED";
}

export default async function WorkersPage() {
  await requireAdmin();
  const supabase = await createClient();
  const [{ data: workers }, { data: asg }, { data: accounts }] = await Promise.all([
    supabase.from("execution_workers").select("id,name,region,os,capacity_max,status,token_prefix,last_heartbeat_at,cpu_pct,ram_pct,disk_free_gb,agent_version").order("name"),
    supabase.from("worker_assignments").select("*"),
    supabase.from("broker_accounts").select("id,account_label,account_number_reference"),
  ]);
  const now = Date.now();
  const assigned = new Set((asg ?? []).map((a) => a.broker_account_id));
  const free = (accounts ?? []).filter((a) => !assigned.has(a.id));
  return (
    <>
      <PageHeader eyebrow="Administration" title="Execution workers" description="VPS supervisors that keep one MT5 terminal per account running. Simulation only — no VPS has been provisioned." />
      <Alert tone="info" className="mb-6">Workers report health only. They have no command or trading path — commands stay with each terminal&apos;s bridge.</Alert>
      {(workers ?? []).length === 0 ? <EmptyState icon={Server} title="No workers registered" /> : (
        <div className="grid gap-4">
          {(workers ?? []).map((w) => {
            const h = health(w.last_heartbeat_at, now);
            const mine = (asg ?? []).filter((a) => a.worker_id === w.id);
            return (
              <section key={w.id} className="rounded-xl border border-border" data-worker={w.name} data-health={h}>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
                  <div><p className="font-medium">{w.name} <span className="text-xs text-subtle">· {w.region} · {w.os}</span></p>
                    <p className="text-xs text-subtle">token {w.token_prefix}… · last heartbeat {ageLabel(w.last_heartbeat_at, now)}</p></div>
                  <div className="flex gap-2"><Badge variant={w.status === "ACTIVE" ? "positive" : w.status === "DRAINING" ? "warning" : "negative"}>{w.status}</Badge>
                    <Badge variant={h === "HEALTHY" ? "positive" : h === "STALE" ? "warning" : "negative"}>{h.replace("_", " ")}</Badge></div>
                </div>
                <dl className="grid grid-cols-2 gap-px bg-border sm:grid-cols-4">
                  {[["Capacity", `${mine.length} / ${w.capacity_max}`], ["CPU", w.cpu_pct == null ? "—" : `${w.cpu_pct}%`], ["RAM", w.ram_pct == null ? "—" : `${w.ram_pct}%`], ["Disk free", w.disk_free_gb == null ? "—" : `${w.disk_free_gb} GB`]]
                    .map(([k, v]) => <div key={k} className="bg-background p-3"><dt className="text-[11px] uppercase tracking-[0.12em] text-subtle">{k}</dt><dd className="num mt-1 text-sm">{v}</dd></div>)}
                </dl>
                <ul className="divide-y divide-border">
                  {mine.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-sm">
                      <span className="num text-xs text-muted">{a.terminal_ref} · restarts {a.restarts}{a.last_error ? ` · ${a.last_error}` : ""}</span>
                      <Badge>{h === "HEALTHY" ? a.status : "UNKNOWN"}</Badge>
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap items-end gap-2 border-t border-border px-5 py-3">
                  {w.status === "ACTIVE" && free.length > 0 && (
                    <form action={assignAccountAction} className="flex flex-wrap items-center gap-2">
                      <input type="hidden" name="workerId" value={w.id} />
                      <select name="accountId" className="h-8 rounded-md border border-border-strong bg-background px-2 text-sm">{free.map((a) => <option key={a.id} value={a.id}>{a.account_label} · {a.account_number_reference}</option>)}</select>
                      <Button size="sm" variant="outline">Assign</Button>
                    </form>
                  )}
                  {w.status !== "DISABLED" && (
                    <ConfirmDialog trigger={<Button size="sm" variant="danger">Disable</Button>} title={`Disable ${w.name}?`} confirmLabel="Disable worker"
                      description="Its heartbeats are rejected and its supervisor stops all terminals it runs. Use for compromise or decommissioning."
                      hidden={{ workerId: w.id, status: "DISABLED" }} action={setWorkerStatusAction} />
                  )}
                  {(["ACTIVE", "DRAINING"] as const).filter((s) => s !== w.status).map((s) => (
                    <form key={s} action={setWorkerStatusAction}><input type="hidden" name="workerId" value={w.id} /><input type="hidden" name="status" value={s} />
                      <Button size="sm" variant="ghost">{s === "ACTIVE" ? "Activate" : "Drain"}</Button></form>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
      <section className="mt-8 rounded-xl border border-border p-5 sm:p-7"><h2 className="mb-4 text-base font-semibold tracking-tight">Register worker</h2><CreateWorkerForm /></section>
    </>
  );
}
