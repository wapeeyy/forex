import Link from "next/link";
import { cn } from "@/lib/utils";
import type { AccountView } from "@/lib/trading/types";

export function AccountPicker({ accounts, selected, basePath }: { accounts: AccountView[]; selected?: string; basePath: string }) {
  if (accounts.length < 2) return null;
  return (
    <nav aria-label="Trading account" className="mb-6 flex gap-2 overflow-x-auto pb-1">
      {accounts.map((a) => (
        <Link key={a.id} href={`${basePath}?account=${a.id}`} aria-current={a.id === selected ? "page" : undefined}
          className={cn("shrink-0 rounded-lg border px-3 py-2 text-sm", a.id === selected ? "border-border-strong bg-surface-2" : "border-border text-muted hover:text-foreground")}>
          {a.label} <span className="num text-xs text-subtle">{a.login}</span>
        </Link>
      ))}
    </nav>
  );
}
