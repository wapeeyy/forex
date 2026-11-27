import { FlaskConical } from "lucide-react";
import { cn } from "@/lib/utils";

/** Mandatory marker for any simulated / mock data. */
export function DemoLabel({ className, text = "Demo data — not live" }: { className?: string; text?: string }) {
  return (
    <span
      role="note"
      data-demo-label
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-warning/30 bg-warning/10 px-2.5 py-1 text-[10.5px] font-medium uppercase tracking-[0.14em] text-warning",
        className,
      )}
    >
      <FlaskConical className="size-3" aria-hidden />
      {text}
    </span>
  );
}
