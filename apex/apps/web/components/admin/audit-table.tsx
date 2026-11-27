export interface AuditRow { id: number; action: string; resource_type: string; resource_id: string | null; actor_user_id: string | null; metadata: Record<string, unknown>; created_at: string }

export function AuditTable({ rows }: { rows: AuditRow[] }) {
  if (!rows.length) return <p className="px-5 py-10 text-center text-sm text-subtle">No audit events yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead className="text-[11px] uppercase tracking-[0.12em] text-subtle">
          <tr className="border-b border-border"><th className="px-5 py-3 font-medium">Time</th><th className="px-5 py-3 font-medium">Action</th><th className="px-5 py-3 font-medium">Resource</th><th className="px-5 py-3 font-medium">Details</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-border last:border-b-0">
              <td className="num whitespace-nowrap px-5 py-3 text-xs text-muted">{new Date(r.created_at).toISOString().replace("T", " ").slice(0, 19)}</td>
              <td className="px-5 py-3 font-medium">{r.action}</td>
              <td className="num px-5 py-3 text-xs text-muted">{r.resource_type}/{r.resource_id?.slice(0, 8)}</td>
              <td className="num max-w-[220px] truncate px-5 py-3 text-xs text-subtle">{Object.keys(r.metadata ?? {}).length ? JSON.stringify(r.metadata) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
