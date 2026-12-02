import type { AccountView } from "@/lib/trading/types";
import { NotAvailableButton } from "./not-available";

/** Phase 4: controls are visible but disabled — no command backend exists yet. */
export function EaControls({ account: _account, userActive: _active }: { account: AccountView; userActive: boolean }) {
  return (
    <>
      <p className="mb-5 mt-1 text-sm text-muted">Commands are not connected yet. Nothing on this page can change the EA.</p>
      <div className="flex flex-wrap gap-2">
        {["Start", "Pause", "Resume", "Safe stop"].map((c) => <NotAvailableButton key={c} variant="outline">{c}</NotAvailableButton>)}
        <NotAvailableButton variant="danger">Close all</NotAvailableButton>
      </div>
    </>
  );
}
