"""APEX risk engine — pure functions, no I/O.

Rules
* Effective limit per key = lowest of customer setting and admin ceiling.
* Every configured check returns ok / breach / unknown with value, limit, UNIT and SOURCE.
* Missing, stale or non-finite data → "unknown". Unknown is NEVER treated as zero risk:
  if any configured check is unknown (and none breached) the decision is UNKNOWN, not ALLOW.
* Any breach → BLOCK_NEW_ENTRIES (safe-stop: no new entries; positions, SL/TP and protective management untouched).
* The engine never decides to close positions.
"""
from __future__ import annotations

import math
from datetime import datetime, timezone

STALE_SEC = 15
KEYS = {
    "max_daily_loss_pct": "% of day-start balance",
    "max_drawdown_pct": "% below peak equity",
    "max_positions": "open positions",
    "max_lot": "lots per position",
    "max_exposure_lots": "total open lots",
    "risk_per_trade_pct": "% of balance per trade",
}


def _num(v) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def effective_limits(settings: dict | None, limits: dict | None) -> dict[str, float]:
    out: dict[str, float] = {}
    for k in KEYS:
        vals = [x for x in (_num((settings or {}).get(k)), _num((limits or {}).get(k))) if x is not None and x > 0]
        if vals:
            out[k] = min(vals)
    return out


def _check(key, value, limit, status, note=None):
    c = {"key": key, "unit": KEYS[key], "limit": limit, "value": None if value is None else round(value, 4), "status": status, "source": "bridge snapshot"}
    if note:
        c["note"] = note
    return c


def evaluate(snapshot: dict | None, settings: dict | None, limits: dict | None, now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    eff = effective_limits(settings, limits)
    if not eff:
        return {"decision": "UNKNOWN", "reasons": ["no_risk_profile"], "checks": [], "limits": eff}
    if snapshot is None:
        return {"decision": "UNKNOWN", "reasons": ["no_data"], "checks": [_check(k, None, v, "unknown", "no data received") for k, v in eff.items()], "limits": eff}

    received = snapshot.get("received_at")
    try:
        ts = received if isinstance(received, datetime) else datetime.fromisoformat(str(received).replace("Z", "+00:00"))
        age = (now - ts).total_seconds()
    except (TypeError, ValueError):
        age = None
    if age is None or age > STALE_SEC or age < -5:
        return {"decision": "UNKNOWN", "reasons": ["stale_data"], "checks": [_check(k, None, v, "unknown", "data stale or missing timestamp") for k, v in eff.items()],
                "limits": eff, "data_age_sec": age}

    balance, equity = _num(snapshot.get("balance")), _num(snapshot.get("equity"))
    peak, day_pl = _num(snapshot.get("peak_equity")), _num(snapshot.get("day_pl"))
    positions = snapshot.get("positions") if isinstance(snapshot.get("positions"), list) else None
    checks = []

    if "max_daily_loss_pct" in eff:
        lim = eff["max_daily_loss_pct"]
        if balance is None or equity is None or day_pl is None:
            checks.append(_check("max_daily_loss_pct", None, lim, "unknown", "day P/L not reported"))
        else:
            day_start = balance - day_pl
            if day_start <= 0:
                checks.append(_check("max_daily_loss_pct", None, lim, "unknown", "day-start balance not positive"))
            else:
                loss = max(0.0, (day_start - equity) / day_start * 100)   # realized + floating
                checks.append(_check("max_daily_loss_pct", loss, lim, "breach" if loss >= lim else "ok"))
    if "max_drawdown_pct" in eff:
        lim = eff["max_drawdown_pct"]
        if equity is None or peak is None or peak <= 0:
            checks.append(_check("max_drawdown_pct", None, lim, "unknown", "peak equity unknown"))
        else:
            dd = max(0.0, (peak - equity) / peak * 100)
            checks.append(_check("max_drawdown_pct", dd, lim, "breach" if dd >= lim else "ok"))
    vols = None
    if positions is not None:
        vols = [_num(p.get("volume")) for p in positions]
        if any(v is None or v < 0 for v in vols):
            vols = None
    if "max_positions" in eff:
        lim = eff["max_positions"]
        if positions is None:
            checks.append(_check("max_positions", None, lim, "unknown", "positions not reported"))
        else:   # at the limit = no room for a NEW entry
            checks.append(_check("max_positions", len(positions), lim, "breach" if len(positions) >= lim else "ok"))
    if "max_lot" in eff:
        lim = eff["max_lot"]
        if vols is None:
            checks.append(_check("max_lot", None, lim, "unknown", "position volumes invalid"))
        else:
            biggest = max(vols, default=0.0)
            checks.append(_check("max_lot", biggest, lim, "breach" if biggest > lim else "ok"))
    if "max_exposure_lots" in eff:
        lim = eff["max_exposure_lots"]
        if vols is None:
            checks.append(_check("max_exposure_lots", None, lim, "unknown", "position volumes invalid"))
        else:
            total = sum(vols)
            checks.append(_check("max_exposure_lots", total, lim, "breach" if total >= lim else "ok"))
    if "risk_per_trade_pct" in eff:
        # Money risk needs tick value / contract size per symbol, which the bridge does not send.
        # Enforced by the EA's own risk inputs and the local hook; reported here as unknown.
        no_sl = sum(1 for p in positions or [] if not _num(p.get("sl")))
        checks.append(_check("risk_per_trade_pct", None, eff["risk_per_trade_pct"], "unknown",
                             f"not computable from bridge data (no tick value); {no_sl} position(s) without stop loss"))

    breaches = [c["key"] for c in checks if c["status"] == "breach"]
    unknown = [c["key"] for c in checks if c["status"] == "unknown"]
    if breaches:
        decision, reasons = "BLOCK_NEW_ENTRIES", [f"breach:{k}" for k in breaches]
    elif unknown:
        decision, reasons = "UNKNOWN", [f"unknown:{k}" for k in unknown]
    else:
        decision, reasons = "ALLOW", []
    return {"decision": decision, "reasons": reasons, "checks": checks, "limits": eff, "data_age_sec": age}
