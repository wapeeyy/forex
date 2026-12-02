import { render, screen } from "@testing-library/react";
import { CommandHistory, EaControls } from "@/components/modes/ea-controls";
import { COMMAND_STATUS } from "@/lib/trading/commands";
import type { AccountView, EaCommand } from "@/lib/trading/types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/actions/app", () => ({ requestCommandAction: vi.fn() }));

const acc: AccountView = { id: "a", label: "Main", brokerName: "B", login: "12345678", server: "S", accountType: "DEMO", snapshot: null };
const cmd = (status: EaCommand["status"], o: Partial<EaCommand> = {}): EaCommand => ({
  id: status, seq: 1, type: "PAUSE", status, requested_by: "user", requested_at: "2026-12-02T10:00:00Z", expires_at: "2026-12-02T10:01:00Z",
  acknowledged_at: null, completed_at: null, confirmed_state: null, result_message: null, error_code: null, ...o });

describe("command status wording", () => {
  it("only CONFIRMED says confirmed by EA", () => {
    const confirmed = Object.entries(COMMAND_STATUS).filter(([, v]) => /Confirmed/.test(v.label)).map(([k]) => k);
    expect(confirmed).toEqual(["CONFIRMED"]);
    expect(COMMAND_STATUS.PENDING.label).toMatch(/Requested/);
    expect(COMMAND_STATUS.ACKNOWLEDGED.label).toMatch(/Received/);
  });
  it("history shows requested / received / confirmed distinctly", () => {
    render(<CommandHistory commands={[cmd("PENDING"), cmd("ACKNOWLEDGED", { id: "b", seq: 2 }), cmd("CONFIRMED", { id: "c", seq: 3, confirmed_state: "ea_ack=3;mode=2;entries=off" }), cmd("FAILED", { id: "e", seq: 5, error_code: "ea_no_ack" }), cmd("EXPIRED", { id: "d", seq: 4 })]} />);
    expect(screen.getByText("Requested — waiting for terminal")).toBeInTheDocument();
    expect(screen.getByText("Received by terminal — waiting for EA")).toBeInTheDocument();
    expect(screen.getByText("Confirmed by EA")).toBeInTheDocument();
    expect(screen.getByText("Expired — not executed")).toBeInTheDocument();
    expect(screen.getByText(/EA: ea_ack=3;mode=2;entries=off/)).toBeInTheDocument();
    expect(screen.getByText(/EA did not apply it/)).toBeInTheDocument();
  });
});

describe("EaControls", () => {
  it("warns when the EA hook is not reporting and keeps CLOSE ALL unavailable when the flag is off", () => {
    render(<EaControls account={acc} userActive commands={[]} closeAllEnabled={false} />);
    expect(screen.getByText(/not installed \/ not reporting/)).toBeInTheDocument();
    const close = screen.getByRole("button", { name: /Close all/ });
    expect(close).toBeDisabled(); expect(close).toHaveTextContent("Belum tersedia");
    expect(screen.getByRole("button", { name: "Pause" })).toBeEnabled();
  });
  it("restricted users get no command buttons", () => {
    render(<EaControls account={acc} userActive={false} commands={[]} closeAllEnabled />);
    expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
    expect(screen.getByText(/commands are disabled/)).toBeInTheDocument();
  });
});
