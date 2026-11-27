import { LineChart } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/app/page-parts";

export const metadata = { title: "INDICATOR" };

export default function Page() {
  return (
    <>
      <PageHeader eyebrow="Trading mode" title="INDICATOR" />
      <EmptyState icon={LineChart} title="Not available yet">Charts, RSI/EMA/MACD, support & resistance and alerts. Built in Phase 4.</EmptyState>
    </>
  );
}
