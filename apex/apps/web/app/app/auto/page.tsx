import { Bot } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/app/page-parts";

export const metadata = { title: "AUTO" };

export default function Page() {
  return (
    <>
      <PageHeader eyebrow="Trading mode" title="AUTO" />
      <EmptyState icon={Bot} title="Not available yet">Run the owner's expert advisor on your MT5 account with confirmed execution state. Built in Phase 4, connected in Phases 5–6.</EmptyState>
    </>
  );
}
