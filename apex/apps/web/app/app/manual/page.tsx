import { MousePointerClick } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/app/page-parts";

export const metadata = { title: "MANUAL" };

export default function Page() {
  return (
    <>
      <PageHeader eyebrow="Trading mode" title="MANUAL" />
      <EmptyState icon={MousePointerClick} title="Not available yet">Manual order ticket with SL/TP, partial close and breakeven. Order execution stays disabled until the execution layer passes safety tests.</EmptyState>
    </>
  );
}
