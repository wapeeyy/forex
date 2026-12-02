"""APEX worker supervisor (Phase 8).

Runs on a VPS. Every tick it:
  1. sends a heartbeat (CPU/RAM/disk + status of its terminals) with its Worker token,
  2. receives the list of assigned broker accounts,
  3. makes reality match: one terminal per assignment (start missing, restart dead with backoff,
     give up after MAX_RESTARTS → FAILED), stop terminals that are no longer assigned,
  4. never runs more terminals than capacity_max, even if the server lists more.

It has NO command or trading path. Commands go to the ApexBridge EA inside each terminal,
which has its own per-account token, idempotency and expiry (Phase 6) — so a supervisor
crash or reconnect cannot execute anything twice.

Drivers:
  SimulatedTerminalDriver — in-memory, used by tests (and safe to run anywhere).
  WindowsTerminalDriver   — UNTESTED skeleton for MT5 portable terminals on Windows. It refuses to
                            run unless explicitly configured. It never handles broker credentials.
"""
from __future__ import annotations

import os
import shutil
import time
from dataclasses import dataclass, field
from typing import Protocol

import httpx

AGENT_VERSION = "sup-1.0"
MAX_RESTARTS = 5
BACKOFF_SEC = [0, 5, 15, 30, 60]


class TerminalDriver(Protocol):
    def start(self, terminal_ref: str, account_id: str) -> None: ...
    def is_alive(self, terminal_ref: str) -> bool: ...
    def stop(self, terminal_ref: str) -> None: ...
    def running(self) -> list[str]: ...


@dataclass
class SimulatedTerminalDriver:
    """In-memory terminals. `crash(ref)` simulates a terminal dying. `disk` survives crashes (like a portable folder)."""
    alive: dict[str, str] = field(default_factory=dict)      # ref -> account
    starts: dict[str, int] = field(default_factory=dict)
    disk: dict[str, dict] = field(default_factory=dict)      # ref -> persisted bridge state (e.g. last_cmd_seq)
    fail_start: set[str] = field(default_factory=set)

    def start(self, terminal_ref, account_id):
        self.starts[terminal_ref] = self.starts.get(terminal_ref, 0) + 1
        if terminal_ref in self.fail_start:
            raise RuntimeError("terminal failed to start")
        self.alive[terminal_ref] = account_id
        self.disk.setdefault(terminal_ref, {"account": account_id})

    def is_alive(self, terminal_ref):
        return terminal_ref in self.alive

    def stop(self, terminal_ref):
        self.alive.pop(terminal_ref, None)

    def running(self):
        return list(self.alive)

    def crash(self, terminal_ref):
        self.alive.pop(terminal_ref, None)


class WindowsTerminalDriver:   # pragma: no cover — UNTESTED: needs a Windows VPS with MT5 installed
    """Starts `terminal64.exe /portable` from C:\\apex\\terminals\\<terminal_ref>\\ (one folder per account).
    The terminal must already be logged in by the customer (no credentials pass through APEX)."""

    def __init__(self, root: str | None = None):
        if os.name != "nt" or os.environ.get("APEX_ALLOW_REAL_TERMINALS") != "1":
            raise RuntimeError("WindowsTerminalDriver is disabled: requires Windows and APEX_ALLOW_REAL_TERMINALS=1 (owner approval)")
        import subprocess  # noqa: F401  (imported here so tests never touch it)
        self.root = root or r"C:\apex\terminals"
        self.procs: dict[str, object] = {}

    def start(self, terminal_ref, account_id):
        import subprocess
        exe = os.path.join(self.root, terminal_ref, "terminal64.exe")
        if not os.path.exists(exe):
            raise RuntimeError(f"terminal folder missing for {terminal_ref}")
        self.procs[terminal_ref] = subprocess.Popen([exe, "/portable"], cwd=os.path.dirname(exe))

    def is_alive(self, terminal_ref):
        p = self.procs.get(terminal_ref)
        return p is not None and p.poll() is None

    def stop(self, terminal_ref):
        p = self.procs.pop(terminal_ref, None)
        if p is not None:
            p.terminate()

    def running(self):
        return [r for r in self.procs if self.is_alive(r)]


def system_metrics() -> dict:
    """CPU/RAM/disk using psutil when available, /proc otherwise. Never raises."""
    try:
        import psutil  # type: ignore
        return {"cpu_pct": float(psutil.cpu_percent(interval=None)), "ram_pct": float(psutil.virtual_memory().percent),
                "disk_free_gb": round(psutil.disk_usage("/").free / 1e9, 1)}
    except Exception:
        pass
    cpu = ram = 0.0
    try:
        load1 = os.getloadavg()[0]
        cpu = min(100.0, round(load1 / (os.cpu_count() or 1) * 100, 1))
        info = dict(line.split(":", 1) for line in open("/proc/meminfo"))
        total = float(info["MemTotal"].split()[0]); avail = float(info["MemAvailable"].split()[0])
        ram = round((1 - avail / total) * 100, 1)
    except Exception:
        pass
    return {"cpu_pct": cpu, "ram_pct": ram, "disk_free_gb": round(shutil.disk_usage("/").free / 1e9, 1)}


@dataclass
class TermState:
    account_id: str
    status: str = "STARTING"
    restarts: int = 0
    next_try: float = 0.0
    error: str | None = None
    started_once: bool = False


class Supervisor:
    def __init__(self, client: httpx.Client, token: str, driver: TerminalDriver, clock=time.monotonic, metrics=system_metrics):
        self.client, self.token, self.driver, self.clock, self.metrics = client, token, driver, clock, metrics
        self.terms: dict[str, TermState] = {}
        self.capacity = 0
        self.last_error: str | None = None

    def _report(self) -> list[dict]:
        return [{"terminal_ref": r, "status": t.status, "restarts": t.restarts, "error": t.error} for r, t in self.terms.items()]

    def tick(self) -> dict | None:
        try:
            r = self.client.post("/v1/worker/heartbeat", headers={"Authorization": f"Worker {self.token}"},
                                 json={"agent_version": AGENT_VERSION, **self.metrics(), "terminals": self._report()})
        except httpx.HTTPError as e:
            # Cloud unreachable: keep existing terminals running exactly as they are (bridges keep local safety).
            self.last_error = f"network: {e.__class__.__name__}"
            self._supervise(None)
            return None
        if r.status_code != 200:
            self.last_error = f"HTTP {r.status_code}"
            if r.status_code in (401, 403):      # revoked/disabled worker: stop everything it runs
                for ref in list(self.terms):
                    self.driver.stop(ref)
                    self.terms[ref].status = "STOPPED"
            return None
        data = r.json()["data"]
        self.capacity = data["capacity_max"]
        self._supervise(data["assignments"] if data["status"] != "DISABLED" else [])
        return data

    def _supervise(self, assignments: list[dict] | None):
        now = self.clock()
        if assignments is not None:
            wanted = {a["terminal_ref"]: a["broker_account_id"] for a in assignments[: self.capacity]}   # capacity guard
            for ref in list(self.terms):
                if ref not in wanted:
                    self.driver.stop(ref)
                    del self.terms[ref]
            for ref, acc in wanted.items():
                self.terms.setdefault(ref, TermState(acc))
        for ref, t in self.terms.items():
            if t.status == "FAILED":
                continue
            if self.driver.is_alive(ref):
                t.status, t.error = "RUNNING", None
                continue
            if now < t.next_try:
                continue
            if t.restarts >= MAX_RESTARTS:
                t.status, t.error = "FAILED", f"gave up after {MAX_RESTARTS} restarts"
                continue
            if t.started_once:
                t.restarts += 1          # every start after the first is a restart
            t.started_once = True
            try:
                self.driver.start(ref, t.account_id)
                t.status = "RUNNING" if self.driver.is_alive(ref) else "STARTING"
                t.error = None
            except Exception as e:   # noqa: BLE001 — report, never crash the supervisor
                t.status, t.error = "STARTING", str(e)[:300]
            t.next_try = now + BACKOFF_SEC[min(t.restarts, len(BACKOFF_SEC) - 1)]


def main() -> int:   # pragma: no cover
    import argparse
    ap = argparse.ArgumentParser(description="APEX worker supervisor")
    ap.add_argument("--url", required=True)
    ap.add_argument("--interval", type=float, default=10)
    ap.add_argument("--simulate", action="store_true", help="use the in-memory driver (no MT5)")
    a = ap.parse_args()
    token = os.environ.get("APEX_WORKER_TOKEN", "")
    if not token.startswith("apxw_"):
        print("Set APEX_WORKER_TOKEN (environment variable, never a file in the repo).")
        return 2
    driver: TerminalDriver = SimulatedTerminalDriver() if a.simulate else WindowsTerminalDriver()
    with httpx.Client(base_url=a.url, timeout=10) as c:
        sup = Supervisor(c, token, driver)
        while True:
            d = sup.tick()
            print(f"[supervisor] terminals={ {r: t.status for r, t in sup.terms.items()} } error={sup.last_error} ok={d is not None}")
            time.sleep(a.interval)


if __name__ == "__main__":   # pragma: no cover
    raise SystemExit(main())
