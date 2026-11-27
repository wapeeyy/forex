import { Badge } from "@/components/ui/badge";
import { displayStateTone, type DisplayEaState } from "@/lib/status";
import { cn } from "@/lib/utils";

export function StatusBadge({ state, className }: { state: DisplayEaState; className?: string }) {
  const tone = displayStateTone[state];
  return (
    <Badge variant={tone} className={className} data-state={state}>
      <span
        className={cn(
          "size-1.5 rounded-full bg-current",
          state === "RUNNING" && "animate-pulse",
        )}
        aria-hidden
      />
      {state}
    </Badge>
  );
}
