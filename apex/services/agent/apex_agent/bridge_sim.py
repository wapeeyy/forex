"""SIMULATED MT5 bridge — for development and tests only.

Sends the same heartbeat a real APEX Bridge would send, with source="simulator" so every screen
labels it "Simulated bridge — not live". It never talks to a broker and has no trading code.

Usage:
  python -m apex_agent.bridge_sim --url http://localhost:8000 --token apxb_... --login 51234567 \
      --server VantageInternational-Demo [--interval 5] [--count 1] [--ea-state RUNNING] [--broker-down]
"""
from __future__ import annotations

import argparse
import json
import random
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

import httpx


@dataclass
class SimState:
    login: str
    server: str
    seq: int = 0
    balance: float = 10_000.0
    ea_state: str | None = None
    broker_connected: bool = True
    seed: int = 7
    positions: list[dict] = field(default_factory=list)

    def __post_init__(self):
        self.rng = random.Random(self.seed)
        self.price = 2650.0
        if not self.positions:
            self.positions = [
                {"ticket": "910001", "symbol": "XAUUSD", "type": "BUY", "volume": 0.05, "price_open": 2648.4, "sl": 2638.0, "tp": 2670.0, "magic": 888444},
                {"ticket": "910002", "symbol": "XAUUSD", "type": "BUY", "volume": 0.07, "price_open": 2645.9, "sl": 2638.0, "tp": 2670.0, "magic": 888444},
            ]


def build_payload(st: SimState, now: datetime | None = None) -> dict:
    """Advance the simulated market one step and return a schema_version 1 heartbeat."""
    now = now or datetime.now(timezone.utc)
    st.seq += 1
    st.price = round(st.price + st.rng.uniform(-1.2, 1.25), 2)
    pos = []
    for p in st.positions:
        diff = (st.price - p["price_open"]) if p["type"] == "BUY" else (p["price_open"] - st.price)
        pos.append({**p, "price_current": st.price, "profit": round(diff * p["volume"] * 100, 2), "time": now.isoformat()})
    floating = sum(p["profit"] for p in pos)
    margin = round(sum(p["volume"] for p in pos) * st.price * 100 / 500, 2)
    equity = round(st.balance + floating, 2)
    return {
        "schema_version": 1, "source": "simulator", "bridge_version": "sim-1", "seq": st.seq,
        "sent_at": now.isoformat(), "terminal_time": now.isoformat(),
        "terminal": {"connected": True, "broker_connected": st.broker_connected, "trade_allowed": False, "build": 0},
        "account": {"login": st.login, "server": st.server, "currency": "USD", "leverage": 500, "balance": st.balance,
                    "equity": equity, "margin": margin, "free_margin": round(equity - margin, 2),
                    "margin_level": round(equity / margin * 100, 2) if margin else None, "day_pl": round(floating * 0.4, 2)},
        "ea": {"state": st.ea_state},
        "positions": pos,
    }


def send(client: httpx.Client, token: str, payload: dict) -> httpx.Response:
    return client.post("/v1/agent/heartbeat", json=payload, headers={"Authorization": f"Agent {token}"})


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--url", required=True); ap.add_argument("--token", required=True)
    ap.add_argument("--login", required=True); ap.add_argument("--server", required=True)
    ap.add_argument("--interval", type=float, default=5); ap.add_argument("--count", type=int, default=0, help="0 = forever")
    ap.add_argument("--ea-state", choices=["RUNNING", "PAUSED", "STOPPED", "ERROR"], default=None)
    ap.add_argument("--broker-down", action="store_true")
    ap.add_argument("--state-file", default=".bridge_sim_seq.json", help="persists seq so restarts don't replay")
    a = ap.parse_args(argv)
    sf = Path(a.state_file)
    seq = json.loads(sf.read_text()).get("seq", 0) if sf.exists() else 0
    st = SimState(a.login, a.server, seq=seq, ea_state=a.ea_state, broker_connected=not a.broker_down)
    with httpx.Client(base_url=a.url, timeout=5) as c:
        n = 0
        while True:
            r = send(c, a.token, build_payload(st))
            sf.write_text(json.dumps({"seq": st.seq}))
            print(f"[sim] seq={st.seq} → {r.status_code} {r.text[:120]}")
            n += 1
            if a.count and n >= a.count:
                return 0 if r.status_code == 200 else 1
            time.sleep(a.interval)


if __name__ == "__main__":
    raise SystemExit(main())
