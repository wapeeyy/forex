import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/app/page-parts";
import { AccountStatusPill } from "@/components/admin/status-pill";
import { AdminRoleAction, StatusActions } from "@/components/admin/user-actions";
import { AuditTable, type AuditRow } from "@/components/admin/audit-table";
import { Badge } from "@/components/ui/badge";
import { RiskLimitsForm } from "@/components/admin/risk-limits";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "User" };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function UserDetail({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireAdmin();
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const supabase = await createClient();
  const [{ data }, { data: audit }, { data: accs }] = await Promise.all([
    supabase.rpc("admin_get_user", { _user: id }),
    supabase.from("audit_logs").select("*").eq("resource_id", id).order("id", { ascending: false }).limit(20),
    supabase.from("broker_accounts").select("id,account_label,account_number_reference,risk_profiles(admin_limits)").eq("user_id", id),
  ]);
  const u = data?.[0];
  if (!u) notFound();
  const roles: string[] = u.roles ?? [];
  const isOwner = roles.includes("owner"), isAdmin = roles.includes("admin");
  const self = u.id === me.userId;
  const canChangeStatus = !self && !isOwner && (!isAdmin || me.isOwner);
  const fmt = (d?: string | null) => (d ? new Date(d).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "—");

  const facts = [
    ["Email", u.email], ["Email verified", fmt(u.email_verified_at)], ["Last sign-in", fmt(u.last_sign_in_at)],
    ["Registered", fmt(u.created_at)], ["Country / timezone", `${u.country ?? "—"} · ${u.timezone}`], ["MT5 accounts", String(u.broker_account_count)],
  ];
  return (
    <>
      <Link href="/admin/users" className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted hover:text-foreground"><ArrowLeft className="size-4" /> Users</Link>
      <PageHeader title={u.full_name || u.email} actions={<div className="flex flex-wrap gap-2">{roles.map((r) => <Badge key={r} variant={r === "customer" ? "neutral" : "accent"}>{r}</Badge>)}<AccountStatusPill status={u.account_status} /></div>} />
      <dl className="grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2">
        {facts.map(([k, v]) => (<div key={k} className="bg-background p-4 sm:p-5"><dt className="text-[11px] uppercase tracking-[0.14em] text-subtle">{k}</dt><dd className="mt-1.5 break-words text-sm">{v}</dd></div>))}
      </dl>
      {u.status_reason && <p className="mt-4 text-sm text-muted">Status reason: <span className="text-foreground">{u.status_reason}</span></p>}

      <section className="mt-8 grid gap-6 rounded-xl border border-border p-5 sm:p-7">
        <div>
          <h2 className="text-base font-semibold tracking-tight">Account status</h2>
          <p className="mb-4 mt-1 text-sm text-muted">{canChangeStatus ? "Changes take effect immediately and are recorded in the audit log." : self ? "You can't change your own status." : isOwner ? "The owner account can't be changed." : "Only the owner can change an administrator's status."}</p>
          {canChangeStatus && <StatusActions userId={u.id} status={u.account_status} name={u.full_name || u.email} />}
        </div>
        {me.isOwner && !self && !isOwner && (
          <div className="border-t border-border pt-6">
            <h2 className="text-base font-semibold tracking-tight">Administrator role</h2>
            <p className="mb-4 mt-1 text-sm text-muted">Owner only. The owner role itself can never be granted from the app.</p>
            <AdminRoleAction userId={u.id} isAdmin={isAdmin} name={u.full_name || u.email} />
          </div>
        )}
      </section>
      {(accs ?? []).length > 0 && (
        <section className="mt-8 grid gap-4 rounded-xl border border-border p-5 sm:p-7">
          <div><h2 className="text-base font-semibold tracking-tight">Risk ceilings</h2>
            <p className="mt-1 text-sm text-muted">Customers can never exceed these. Empty = no ceiling. Changes are audited.</p></div>
          {(accs ?? []).map((a) => {
            const rp = Array.isArray(a.risk_profiles) ? a.risk_profiles[0] : a.risk_profiles;
            return <RiskLimitsForm key={a.id} userId={u.id} accountId={a.id} label={`${a.account_label} · ${a.account_number_reference}`} limits={(rp?.admin_limits ?? {}) as Record<string, number>} />;
          })}
        </section>
      )}
      <section className="mt-8 rounded-xl border border-border">
        <h2 className="border-b border-border px-5 py-4 text-sm font-semibold">Audit trail</h2>
        <AuditTable rows={(audit ?? []) as AuditRow[]} />
      </section>
    </>
  );
}
