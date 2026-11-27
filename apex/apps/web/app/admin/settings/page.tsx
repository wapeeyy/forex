import { Check, Minus } from "lucide-react";
import { PageHeader } from "@/components/app/page-parts";
import { AuditTable, type AuditRow } from "@/components/admin/audit-table";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Roles & audit" };

const matrix: [string, boolean, boolean, boolean][] = [
  ["Own profile, accounts, notifications", true, true, true],
  ["View all users & audit log", false, true, true],
  ["Suspend / disable customers", false, true, true],
  ["Suspend / disable administrators", false, false, true],
  ["Grant / revoke admin role", false, false, true],
  ["Grant owner role", false, false, false],
];

export default async function AdminSettings() {
  await requireAdmin();
  const supabase = await createClient();
  const { data } = await supabase.from("audit_logs").select("*").order("id", { ascending: false }).limit(50);
  const Cell = ({ on }: { on: boolean }) => on ? <Check className="mx-auto size-4 text-positive" aria-label="Allowed" /> : <Minus className="mx-auto size-4 text-subtle" aria-label="Not allowed" />;
  return (
    <>
      <PageHeader eyebrow="Administration" title="Roles & audit" description="Permissions are enforced by the database (RLS + privileged functions) and re-checked by the API. This table documents them." />
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[480px] text-sm">
          <thead className="text-[11px] uppercase tracking-[0.12em] text-subtle"><tr className="border-b border-border"><th className="px-5 py-3 text-left font-medium">Permission</th><th className="px-3 py-3 font-medium">Customer</th><th className="px-3 py-3 font-medium">Admin</th><th className="px-3 py-3 font-medium">Owner</th></tr></thead>
          <tbody>{matrix.map(([k, c, a, o]) => (<tr key={k} className="border-b border-border last:border-b-0"><td className="px-5 py-3">{k}</td><td><Cell on={c} /></td><td><Cell on={a} /></td><td><Cell on={o} /></td></tr>))}</tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-subtle">The single owner is created once by the database operator with <code className="num">select bootstrap_owner(&apos;email&apos;)</code>.</p>
      <section className="mt-8 rounded-xl border border-border">
        <h2 className="border-b border-border px-5 py-4 text-sm font-semibold">Audit log (latest 50)</h2>
        <AuditTable rows={(data ?? []) as AuditRow[]} />
      </section>
    </>
  );
}
