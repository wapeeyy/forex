import { Badge } from "@/components/ui/badge";

const tone = { ACTIVE: "positive", PENDING_VERIFICATION: "info", SUSPENDED: "warning", DISABLED: "negative" } as const;
export function AccountStatusPill({ status }: { status: keyof typeof tone }) {
  return <Badge variant={tone[status]}>{status.replace("_", " ")}</Badge>;
}
