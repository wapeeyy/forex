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
from dataclasses import dataclass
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
    positions: list[dict] | None = None     # None = two default demo positions
    hook_active: bool | None = None       # simulates the optional strategy-EA hook
    entries_allowed: bool | None = None
    last_cmd_seq: int = 0                 # persisted by a real bridge (GlobalVariable)

    def __post_init__(self):
        self.rng = random.Random(self.seed)
        self.price = 2650.0
        if self.positions is None:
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
        "ea": {"state": st.ea_state, "hook_active": st.hook_active, "entries_allowed": st.entries_allowed},
        "positions": pos,
    }


# Non-trading commands only. CLOSE_ALL is always refused by this build (it cannot touch positions).
EFFECT = {"START": (True, "RUNNING"), "RESUME": (True, "RUNNING"), "PAUSE": (False, "PAUSED"), "SAFE_STOP": (False, "STOPPED")}


TRADE_TYPES = {"OPEN_MARKET", "CLOSE_POSITION", "MODIFY_SLTP"}


def sim_trade(client: httpx.Client, h: dict, c: dict, st: SimState, trading: bool) -> str:
    """MANUAL, SIMULATED (mirrors ExecTrade in patch 0004): InpEnableTrading off → FAILED; else fake fill → CONFIRMED order=<n>."""
    ack = lambda body: client.post(f"/v1/agent/commands/{c['id']}/ack", headers=h, json=body)  # noqa: E731
    if not trading:
        ack({"status": "FAILED", "error_code": "trading_disabled", "message": "MANUAL is off on this terminal (InpEnableTrading=false)"})
        return "failed_trading_disabled"
    p = c.get("params") or {}
    ack({"status": "EXECUTING"})
    if c["type"] == "OPEN_MARKET":
        ticket = str(900000 + c["seq"])
        st.positions.append({"ticket": ticket, "symbol": p["symbol"], "type": p["side"], "volume": float(p["volume"]), "price_open": st.price,
                             "price_current": st.price, "sl": float(p["sl"]), "tp": float(p.get("tp") or 0), "profit": 0.0, "magic": 888555,
                             "time": datetime.now(timezone.utc).isoformat()})
        state, msg = f"order={ticket};price={st.price:.2f};vol={float(p['volume']):.2f}", f"{p['side']} {float(p['volume']):.2f} {p['symbol']} (simulated fill)"
    else:
        pos = next((x for x in st.positions if str(x["ticket"]) == str(p.get("ticket"))), None)
        if not pos:
            ack({"status": "FAILED", "error_code": "no_position", "message": f"Position {p.get('ticket')} not found"}); return "failed_no_position"
        if c["type"] == "CLOSE_POSITION":
            vol = float(p.get("volume") or 0)
            if 0 < vol < pos["volume"]:
                pos["volume"] = round(pos["volume"] - vol, 2)
            else:
                st.positions.remove(pos)
            state, msg = f"order={pos['ticket']};price={st.price:.2f}", f"Closed {pos['ticket']} (simulated)"
        else:
            pos["sl"], pos["tp"] = float(p["sl"]), float(p.get("tp") or 0)
            state, msg = f"order={pos['ticket']};sl={pos['sl']};tp={pos['tp']}", f"SL/TP updated on {pos['ticket']} (simulated)"
    r = ack({"status": "CONFIRMED", "confirmed_state": state, "message": msg})
    return "confirmed" if r.status_code == 200 else f"confirm_rejected:{r.status_code}"


def process_commands(client: httpx.Client, token: str, st: SimState, now_epoch: float | None = None,
                     crash_after_ack: bool = False, trading: bool = False) -> list[tuple[str, str]]:
    """Poll → (skip expired) → ACKNOWLEDGED → EA hook applies → CONFIRMED with ea_ack=<seq> (no hook → FAILED ea_no_ack).
    Mirrors ApexCommands.mqh. Returns [(command_id, outcome)]."""
    h = {"Authorization": f"Agent {token}"}
    r = client.get("/v1/agent/commands", params={"after_seq": st.last_cmd_seq}, headers=h)
    r.raise_for_status()
    out = []
    now_epoch = now_epoch if now_epoch is not None else time.time()
    for c in r.json()["data"]:
        st.last_cmd_seq = max(st.last_cmd_seq, c["seq"])          # never process the same seq twice
        if c["expires_epoch"] <= now_epoch:
            out.append((c["id"], "skipped_expired")); continue
        a = client.post(f"/v1/agent/commands/{c['id']}/ack", json={"status": "ACKNOWLEDGED"}, headers=h)
        if a.status_code != 200:
            out.append((c["id"], f"ack_rejected:{a.json()['error']['code']}")); continue
        if crash_after_ack:
            out.append((c["id"], "crashed")); return out
        if c["type"] in TRADE_TYPES:
            out.append((c["id"], sim_trade(client, h, c, st, trading))); continue
        if c["type"] not in EFFECT:
            client.post(f"/v1/agent/commands/{c['id']}/ack", headers=h, json={
                "status": "FAILED", "error_code": "not_supported", "message": "This bridge build cannot change positions"})
            out.append((c["id"], "failed_not_supported")); continue
        if not st.hook_active:     # no strategy-EA hook → nobody applies it → never CONFIRMED (mirrors ea_no_ack timeout)
            client.post(f"/v1/agent/commands/{c['id']}/ack", headers=h, json={
                "status": "FAILED", "error_code": "ea_no_ack", "message": "The strategy EA did not apply the command"})
            out.append((c["id"], "failed_ea_no_ack")); continue
        st.entries_allowed, st.ea_state = EFFECT[c["type"]]          # the hook applied it and wrote ACK_SEQ
        mode = {"RUNNING": 1, "PAUSED": 2, "STOPPED": 3}[st.ea_state]
        readback = f"ea_ack={c['seq']};mode={mode};entries={'on' if st.entries_allowed else 'off'}"
        cf = client.post(f"/v1/agent/commands/{c['id']}/ack", headers=h, json={"status": "CONFIRMED", "confirmed_state": readback})
        out.append((c["id"], "confirmed" if cf.status_code == 200 else f"confirm_rejected:{cf.status_code}"))
    return out


def send(client: httpx.Client, token: str, payload: dict) -> httpx.Response:
    return client.post("/v1/agent/heartbeat", json=payload, headers={"Authorization": f"Agent {token}"})


def sim_candles(symbol: str, tf: str, n: int = 120, seed: int = 11, end: int | None = None, start_price: float = 2650.0) -> list[dict]:
    """Deterministic SIMULATED bars (random walk) for tests — what a real bridge sends via CopyRates."""
    step = {"M5": 300, "M15": 900, "H1": 3600, "H4": 14400}[tf]
    end = end or int(time.time()) // step * step
    rng, p, out = random.Random(f"{seed}{symbol}{tf}"), start_price, []
    for i in range(n):
        o = p; c = max(0.01, o + rng.uniform(-3, 3)); h = max(o, c) + rng.uniform(0, 1.5); lo = min(o, c) - rng.uniform(0, 1.5)
        out.append({"t": end - (n - 1 - i) * step, "o": round(o, 2), "h": round(h, 2), "l": round(lo, 2), "c": round(c, 2), "v": rng.randint(50, 500)})
        p = c
    return out


def send_candles(c: httpx.Client, token: str, symbols: list[str]) -> None:
    for sym in symbols:
        for tf in ("M5", "M15", "H1", "H4"):
            r = c.post("/v1/agent/candles", json={"symbol": sym, "timeframe": tf, "bars": sim_candles(sym, tf)},
                       headers={"Authorization": f"Agent {token}"})
            print(f"[sim] candles {sym} {tf} → {r.status_code}")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--url", required=True); ap.add_argument("--token", required=True)
    ap.add_argument("--login", required=True); ap.add_argument("--server", required=True)
    ap.add_argument("--interval", type=float, default=5); ap.add_argument("--count", type=int, default=0, help="0 = forever")
    ap.add_argument("--ea-state", choices=["RUNNING", "PAUSED", "STOPPED", "ERROR"], default=None)
    ap.add_argument("--broker-down", action="store_true")
    ap.add_argument("--commands", action="store_true", help="also poll and process non-trading commands")
    ap.add_argument("--hook", action="store_true", help="simulate a strategy EA with ApexEaHook (acks commands); without it commands end FAILED ea_no_ack")
    ap.add_argument("--trading", action="store_true", help="with --commands: simulate InpEnableTrading=true (fake fills for MANUAL)")
    ap.add_argument("--candles", default="", help="comma-separated symbols: also send SIMULATED candles (INDICATOR)")
    ap.add_argument("--state-file", default=".bridge_sim_seq.json", help="persists seq so restarts don't replay")
    a = ap.parse_args(argv)
    sf = Path(a.state_file)
    saved = json.loads(sf.read_text()) if sf.exists() else {}
    seq = saved.get("seq", 0)
    st = SimState(a.login, a.server, seq=seq, ea_state=a.ea_state, broker_connected=not a.broker_down,
                  hook_active=True if a.hook else None, entries_allowed=True if a.hook else None,
                  last_cmd_seq=saved.get("last_cmd_seq", 0), positions=saved.get("positions"))
    with httpx.Client(base_url=a.url, timeout=5) as c:
        n = 0
        if a.candles:
            send_candles(c, a.token, [x for x in a.candles.split(",") if x])
        while True:
            if a.commands:
                for cid, outcome in process_commands(c, a.token, st, trading=a.trading):
                    print(f"[sim] command {cid}: {outcome}")
            r = send(c, a.token, build_payload(st))
            sf.write_text(json.dumps({"seq": st.seq, "last_cmd_seq": st.last_cmd_seq, "positions": st.positions}))
            print(f"[sim] seq={st.seq} → {r.status_code} {r.text[:120]}")
            n += 1
            if a.count and n >= a.count:
                return 0 if r.status_code == 200 else 1
            time.sleep(a.interval)


if __name__ == "__main__":
    raise SystemExit(main())
