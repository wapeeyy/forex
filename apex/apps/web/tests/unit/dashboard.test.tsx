import { render, screen, within } from "@testing-library/react";
import { AccountPanel } from "@/components/dashboard/account-panel";
import { PositionsList } from "@/components/dashboard/positions";
import { ActivityFeed } from "@/components/dashboard/activity";
import { demoAccounts, demoActivity } from "@/lib/trading/demo";
import { freshness, positionStats, snapshotDisplayState, snapshotStats, money, signed } from "@/lib/trading/metrics";
import type { AccountSnapshot, AccountView } from "@/lib/trading/types";

const NOW = Date.parse("2026-12-02T10:00:00Z");
const ago = (s: number) => new Date(NOW - s * 1000).toISOString();
const base: AccountView = { id: "a1", label: "Main", brokerName: "Vantage", login: "12345678", server: "V-Demo", accountType: "DEMO", snapshot: null };
const snap = (o: Partial<AccountSnapshot> = {}): AccountSnapshot => ({
  source: "bridge", receivedAt: ago(2), terminalTime: null, terminalConnected: true, brokerConnected: true, tradeAllowed: true, eaState: "RUNNING",
  currency: "USD", balance: 1000, equity: 1010, margin: 50, freeMargin: 960, marginLevel: null, dayPl: 10, positions: [], ...o,
});

describe("display state rules on the dashboard", () => {
  it("RUNNING only for a fresh, broker-connected bridge heartbeat", () => {
    expect(snapshotDisplayState(snap(), NOW)).toBe("RUNNING");
  });
  it("stale heartbeat → UNKNOWN, lost → DISCONNECTED, broker down → DISCONNECTED", () => {
    expect(snapshotDisplayState(snap({ receivedAt: ago(20) }), NOW)).toBe("UNKNOWN");
    expect(snapshotDisplayState(snap({ receivedAt: ago(120) }), NOW)).toBe("DISCONNECTED");
    expect(snapshotDisplayState(snap({ brokerConnected: false }), NOW)).toBe("DISCONNECTED");
  });
  it("demo data never shows RUNNING even if it says so", () => {
    expect(snapshotDisplayState(demoAccounts(NOW)[0].snapshot, NOW)).toBe("UNKNOWN");
  });
  it("no snapshot → UNKNOWN and freshness none", () => {
    expect(snapshotDisplayState(null, NOW)).toBe("UNKNOWN");
    expect(freshness(null, NOW)).toBe("none");
  });
});

describe("AccountPanel", () => {
  it("no data → empty state, no numbers, EA UNKNOWN", () => {
    const { container } = render(<AccountPanel account={base} now={NOW} />);
    expect(screen.getByText("Waiting for first heartbeat")).toBeInTheDocument();
    expect(container.querySelector("[data-metric]")).toBeNull();
    expect(container.querySelector("[data-state]")?.getAttribute("data-state")).toBe("UNKNOWN");
  });
  it("demo snapshot is labelled 'Demo data — not live' and not RUNNING", () => {
    const { container } = render(<AccountPanel account={demoAccounts(NOW)[0]} now={NOW} />);
    expect(screen.getAllByText(/Demo data — not live/).length).toBeGreaterThan(0);
    expect(container.querySelector("[data-display-state]")?.getAttribute("data-display-state")).toBe("UNKNOWN");
    expect(screen.queryByText("RUNNING")).toBeNull();
  });
  it("simulator data carries its own label", () => {
    render(<AccountPanel account={{ ...base, snapshot: snap({ source: "simulator" }) }} now={NOW} />);
    expect(screen.getByText(/Simulated bridge — not live/)).toBeInTheDocument();
  });
  it("stale bridge data warns and does not show RUNNING", () => {
    render(<AccountPanel account={{ ...base, snapshot: snap({ receivedAt: ago(30) }) }} now={NOW} />);
    expect(screen.getByText(/Data is stale/)).toBeInTheDocument();
    expect(screen.queryByText("RUNNING")).toBeNull();
    expect(screen.getByText("UNKNOWN")).toBeInTheDocument();
  });
  it("lost connection shows DISCONNECTED", () => {
    render(<AccountPanel account={{ ...base, snapshot: snap({ receivedAt: ago(600) }) }} now={NOW} />);
    expect(screen.getByText(/Connection lost/)).toBeInTheDocument();
    expect(screen.getByText("DISCONNECTED")).toBeInTheDocument();
  });
  it("renders balance, equity, margin, free margin from the snapshot", () => {
    const { container } = render(<AccountPanel account={{ ...base, snapshot: snap() }} now={NOW} />);
    const m = (l: string) => container.querySelector(`[data-metric="${l}"]`)!;
    expect(within(m("Balance") as HTMLElement).getByText("1,000.00 USD")).toBeInTheDocument();
    expect(within(m("Free margin") as HTMLElement).getByText("960.00 USD")).toBeInTheDocument();
    expect(within(m("Margin") as HTMLElement).getByText("Level 2020%")).toBeInTheDocument();
  });
});

describe("metrics", () => {
  it("aggregates positions and ignores non-finite values", () => {
    const p = demoAccounts(NOW)[0].snapshot!.positions;
    expect(positionStats(p)).toMatchObject({ openPositions: 3, totalLots: 0.15, buyLots: 0.12, sellLots: 0.03, floatingPl: 124.6, winning: 3 });
    expect(positionStats([{ ...p[0], profit: Number.NaN, volume: Number.POSITIVE_INFINITY }]).floatingPl).toBe(0);
  });
  it("margin level null when no margin used", () => expect(snapshotStats(snap({ margin: 0 })).marginLevel).toBeNull());
  it("formats money and missing values", () => {
    expect(money(-12.5, "USD")).toBe("−12.50 USD");
    expect(money(null)).toBe("—");
    expect(signed(null)).toBe("—");
  });
});

describe("lists", () => {
  it("positions empty state", () => {
    render(<PositionsList positions={[]} />);
    expect(screen.getByText("No open positions.")).toBeInTheDocument();
  });
  it("activity empty state and items", () => {
    const { rerender } = render(<ActivityFeed items={[]} now={NOW} />);
    expect(screen.getByText("No activity yet.")).toBeInTheDocument();
    rerender(<ActivityFeed items={demoActivity(NOW)} now={NOW} />);
    expect(screen.getByText("Position opened (demo)")).toBeInTheDocument();
  });
});
