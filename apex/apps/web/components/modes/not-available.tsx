import { Lock } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";

/** A control whose backend does not exist yet. Always disabled; says so explicitly. */
export function NotAvailableButton({ children, ...props }: ButtonProps) {
  return (
    <Button type="button" disabled aria-disabled="true" data-not-available title="Belum tersedia" {...props}>
      <Lock aria-hidden /> {children} <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-muted">Belum tersedia</span>
    </Button>
  );
}
