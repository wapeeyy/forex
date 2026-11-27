import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

const tones = {
  info: { cls: "border-info/25 bg-info/[0.06] text-info", Icon: Info },
  success: { cls: "border-positive/25 bg-positive/[0.07] text-positive", Icon: CheckCircle2 },
  warning: { cls: "border-warning/25 bg-warning/[0.07] text-warning", Icon: AlertTriangle },
  error: { cls: "border-negative/30 bg-negative/[0.08] text-negative", Icon: XCircle },
} as const;

export function Alert({ tone = "info", children, className }: { tone?: keyof typeof tones; children: React.ReactNode; className?: string }) {
  const { cls, Icon } = tones[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cn("flex gap-3 rounded-lg border p-3.5 text-[13px] leading-relaxed", cls, className)}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
