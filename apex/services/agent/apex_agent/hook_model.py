"""Reference model of ApexEaHook.mqh + the bridge's EA-ack wait (ApexCommands.mqh CheckEaAcks).

MQL5 cannot run in CI, so the decision logic is mirrored here 1:1 and unit-tested; a static test keeps the two in
sync (same GlobalVariable names, same order of checks). Terminal GlobalVariables are a plain dict.
"""
from __future__ import annotations

from dataclasses import dataclass, field

RUNNING, PAUSED, STOPPED = 1, 2, 3


@dataclass
class Terminal:
    gv: dict[str, float] = field(default_factory=dict)
    now: float = 1_000_000.0
    own_pending_orders: int = 0


@dataclass
class Hook:
    t: Terminal
    control: bool = True
    tester: bool = False
    stale_sec: int = 30
    mode: int = RUNNING
    applied_seq: int = 0
    ack_due: bool = False

    def init(self):
        self.mode = int(self.t.gv.get("MODE", RUNNING))
        self.applied_seq = int(self.t.gv.get("ACK_SEQ", 0))

    def tick(self):
        if not self.control or self.tester:
            return
        g = self.t.gv
        if self.ack_due and (self.mode != STOPPED or self.t.own_pending_orders == 0):
            g["ACK_MODE"] = self.mode
            g["ACK_SEQ"] = self.applied_seq
            self.ack_due = False
        req = int(g.get("REQ_SEQ", 0))
        if req > self.applied_seq and int(g.get("REQ_MODE", 0)) in (1, 2, 3):
            self.mode, self.applied_seq, self.ack_due = int(g["REQ_MODE"]), req, True
            g["MODE"] = self.mode
            g["ENTRIES"] = 1 if self.mode == RUNNING else 0
        g["HOOK_TS"] = self.t.now
        g["EA_STATE"] = self.mode

    def entries_allowed(self) -> tuple[bool, str]:
        if not self.control or self.tester:
            return True, ""
        self.tick()
        g = self.t.gv
        if self.mode == PAUSED:
            return False, "APEX: PAUSED - tiada entri baru"
        if self.mode == STOPPED:
            return False, "APEX: SAFE_STOP - tiada entri baru"
        if int(g.get("REQ_SEQ", 0)) > self.applied_seq and int(g.get("REQ_MODE", 1)) != RUNNING:
            return False, "APEX: arahan henti sedang diterima"
        if g.get("ENTRIES", 1) < 0.5:
            return False, "APEX: entri dimatikan oleh bridge"
        if "BRIDGE_TS" not in g:
            return False, "APEX fail-safe: bridge APEX tidak dijumpai"
        if self.t.now - g["BRIDGE_TS"] > max(10, self.stale_sec):
            return False, "APEX fail-safe: tiada sambungan APEX"
        return True, ""


@dataclass
class Bridge:
    t: Terminal
    ack_timeout: int = 30
    waiting: list[dict] = field(default_factory=list)
    acks: list[tuple[str, str, str]] = field(default_factory=list)    # (id, status, state/error)

    def heartbeat_ok(self):
        self.t.gv["BRIDGE_TS"] = self.t.now

    def command(self, cid: str, seq: int, mode: int, expires: float):
        if mode != RUNNING:
            self.t.gv["ENTRIES"] = 0
        self.t.gv["REQ_MODE"] = mode
        self.t.gv["REQ_SEQ"] = seq
        self.waiting.append({"id": cid, "seq": seq, "mode": mode, "until": min(expires - 2, self.t.now + max(10, self.ack_timeout))})

    def check_acks(self):
        ack_seq, ack_mode = int(self.t.gv.get("ACK_SEQ", 0)), int(self.t.gv.get("ACK_MODE", 0))
        for w in list(self.waiting):
            if ack_seq == w["seq"] and ack_mode == w["mode"]:
                entries = "on" if self.t.gv.get("ENTRIES", 0) > 0.5 else "off"
                self.acks.append((w["id"], "CONFIRMED", f"ea_ack={w['seq']};mode={ack_mode};entries={entries}"))
            elif ack_seq > w["seq"]:
                self.acks.append((w["id"], "FAILED", "superseded"))
            elif self.t.now >= w["until"]:
                self.acks.append((w["id"], "FAILED", "ea_no_ack"))
            else:
                continue
            self.waiting.remove(w)
