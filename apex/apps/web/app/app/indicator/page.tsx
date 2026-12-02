import { PageHeader } from "@/components/app/page-parts";
import { IndicatorWorkbench } from "@/components/modes/indicator-workbench";
import { requireUser } from "@/lib/auth";

export const metadata = { title: "INDICATOR" };

export default async function IndicatorPage() {
  await requireUser("/app/indicator");
  return (
    <>
      <PageHeader eyebrow="Trading mode" title="INDICATOR" description="EMA, RSI, MACD and support/resistance on a demo price series. Live market data and alerts are not connected yet." />
      <IndicatorWorkbench />
    </>
  );
}
