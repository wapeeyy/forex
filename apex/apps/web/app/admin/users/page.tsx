import Link from "next/link";
import { Search, Users } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/app/page-parts";
import { AccountStatusPill } from "@/components/admin/status-pill";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Users" };
const PAGE = 20;

interface Row { id: string; email: string; full_name: string; account_status: "ACTIVE" | "PENDING_VERIFICATION" | "SUSPENDED" | "DISABLED"; roles: string[]; created_at: string; total_count: number }

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  await requireAdmin();
  const { q = "", page = "1" } = await searchParams;
  const p = Math.max(1, Number.parseInt(page, 10) || 1);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_list_users", { _search: q || null, _limit: PAGE, _offset: (p - 1) * PAGE });
  const rows = (data ?? []) as Row[];
  const total = rows[0]?.total_count ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const qs = (n: number) => `/admin/users?${new URLSearchParams({ ...(q ? { q } : {}), page: String(n) })}`;

  return (
    <>
      <PageHeader eyebrow="Administration" title="Users" description={`${total} user${total === 1 ? "" : "s"}`} />
      <form className="mb-6 flex gap-2" role="search">
        <Input name="q" defaultValue={q} placeholder="Search name or email" aria-label="Search users" />
        <Button type="submit" variant="outline" aria-label="Search"><Search /></Button>
      </form>
      {error && <Alert tone="error" className="mb-6">Couldn&apos;t load users.</Alert>}
      {rows.length ? (
        <ul className="rounded-xl border border-border">
          {rows.map((r) => (
            <li key={r.id} className="border-b border-border last:border-b-0">
              <Link href={`/admin/users/${r.id}`} className="flex flex-col gap-2 px-5 py-4 transition-colors hover:bg-surface sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0"><p className="truncate font-medium">{r.full_name || "—"}</p><p className="truncate text-sm text-muted">{r.email}</p></div>
                <div className="flex flex-wrap items-center gap-2">
                  {r.roles.filter((x) => x !== "customer").map((x) => <Badge key={x} variant="accent">{x}</Badge>)}
                  <AccountStatusPill status={r.account_status} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={Users} title={q ? "No users match your search" : "No users yet"} />
      )}
      {pages > 1 && (
        <nav className="mt-6 flex items-center justify-between text-sm" aria-label="Pagination">
          <Button asChild variant="outline" size="sm" disabled={p <= 1}><Link href={qs(Math.max(1, p - 1))} aria-disabled={p <= 1}>Previous</Link></Button>
          <span className="text-muted">Page {p} of {pages}</span>
          <Button asChild variant="outline" size="sm"><Link href={qs(Math.min(pages, p + 1))} aria-disabled={p >= pages}>Next</Link></Button>
        </nav>
      )}
    </>
  );
}
