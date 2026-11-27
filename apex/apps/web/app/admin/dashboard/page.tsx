import Link from "next/link";
import { PageHeader } from "@/components/app/page-parts";
import { AuditTable, type AuditRow } from "@/components/admin/audit-table";
import { Button } from "@/components/ui/button";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Admin overview" };
const STATUSES = ["ACTIVE", "PENDING_VERIFICATION", "SUSPENDED", "DISABLED"] as const;

export default async function AdminDashboard() {
  await requireAdmin();
  const supabase = await createClient();
  const counts = await Promise.all(STATUSES.map((s) => supabase.from("profiles").select("id", { count: "exact", head: true }).eq("account_status", s)));
  const [{ count: accounts }, { data: audit }] = await Promise.all([
    supabase.from("broker_accounts").select("id", { count: "exact", head: true }),
    supabase.from("audit_logs").select("*").order("id", { ascending: false }).limit(8),
  ]);
  return (
    <>
      <PageHeader eyebrow="Administration" title="Overview" actions={<Button asChild variant="outline"><Link href="/admin/users">Manage users</Link></Button>} />
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border lg:grid-cols-5">
        {STATUSES.map((s, i) => (
          <div key={s} className="bg-background p-4 sm:p-5"><p className="text-[11px] uppercase tracking-[0.14em] text-subtle">{s.replace("_", " ")}</p><p className="num mt-2 text-2xl">{counts[i].count ?? 0}</p></div>
        ))}
        <div className="bg-background p-4 sm:p-5"><p className="text-[11px] uppercase tracking-[0.14em] text-subtle">MT5 accounts</p><p className="num mt-2 text-2xl">{accounts ?? 0}</p></div>
      </div>
      <section className="mt-8 rounded-xl border border-border">
        <h2 className="border-b border-border px-5 py-4 text-sm font-semibold">Recent audit events</h2>
        <AuditTable rows={(audit ?? []) as AuditRow[]} />
      </section>
    </>
  );
}
