import { deriveDisplayState, HEARTBEAT_LOST_MS, HEARTBEAT_STALE_MS } from "@/lib/status";

const NOW = Date.parse("2026-01-01T00:00:00Z");
const at = (msAgo: number) => new Date(NOW - msAgo).toISOString();

describe("deriveDisplayState — never falsely RUNNING", () => {
  it("UNKNOWN when there is no heartbeat at all", () => {
    expect(deriveDisplayState(null, NOW)).toBe("UNKNOWN");
    expect(deriveDisplayState({ reportedState: null, lastHeartbeatAt: null, brokerConnected: null }, NOW)).toBe("UNKNOWN");
  });

  it("RUNNING only with a fresh heartbeat and confirmed broker connection", () => {
    expect(deriveDisplayState({ reportedState: "RUNNING", lastHeartbeatAt: at(2000), brokerConnected: true }, NOW)).toBe("RUNNING");
  });

  it("UNKNOWN when the heartbeat is stale", () => {
    expect(deriveDisplayState({ reportedState: "RUNNING", lastHeartbeatAt: at(HEARTBEAT_STALE_MS + 1), brokerConnected: true }, NOW)).toBe("UNKNOWN");
  });

  it("DISCONNECTED when the heartbeat is lost", () => {
    expect(deriveDisplayState({ reportedState: "RUNNING", lastHeartbeatAt: at(HEARTBEAT_LOST_MS + 1), brokerConnected: true }, NOW)).toBe("DISCONNECTED");
  });

  it("DISCONNECTED when the terminal reports broker disconnection", () => {
    expect(deriveDisplayState({ reportedState: "RUNNING", lastHeartbeatAt: at(1000), brokerConnected: false }, NOW)).toBe("DISCONNECTED");
  });

  it("UNKNOWN for RUNNING when broker state is not reported", () => {
    expect(deriveDisplayState({ reportedState: "RUNNING", lastHeartbeatAt: at(1000), brokerConnected: null }, NOW)).toBe("UNKNOWN");
  });

  it("UNKNOWN for invalid or future timestamps", () => {
    expect(deriveDisplayState({ reportedState: "RUNNING", lastHeartbeatAt: "nonsense", brokerConnected: true }, NOW)).toBe("UNKNOWN");
    expect(deriveDisplayState({ reportedState: "RUNNING", lastHeartbeatAt: at(-60_000), brokerConnected: true }, NOW)).toBe("UNKNOWN");
  });

  it("passes through PAUSED / STOPPED from a fresh heartbeat", () => {
    expect(deriveDisplayState({ reportedState: "PAUSED", lastHeartbeatAt: at(500), brokerConnected: true }, NOW)).toBe("PAUSED");
    expect(deriveDisplayState({ reportedState: "STOPPED", lastHeartbeatAt: at(500), brokerConnected: true }, NOW)).toBe("STOPPED");
  });
});
