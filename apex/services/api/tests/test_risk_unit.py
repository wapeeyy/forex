"""Risk engine unit tests — limits, negatives, overflow, stale/incomplete data (never zero risk)."""
import math
from datetime import datetime, timedelta, timezone

from app.risk import effective_limits, evaluate

NOW = datetime(2026, 12, 2, 10, 0, tzinfo=timezone.utc)


def snap(age=2, **o):
    s = {"received_at": (NOW - timedelta(seconds=age)).isoformat(), "balance": 10_000, "equity": 9_900, "peak_equity": 10_200,
         "day_pl": -50, "positions": [{"volume": 0.1, "sl": 2600}, {"volume": 0.2, "sl": None}]}
    s.update(o)
    return s


def by(r, k):
    return next(c for c in r["checks"] if c["key"] == k)


def test_effective_limit_is_lowest_and_ignores_invalid():
    assert effective_limits({"max_lot": 2}, {"max_lot": 1}) == {"max_lot": 1}
    assert effective_limits({"max_lot": -5, "max_positions": float("nan")}, {}) == {}
    assert effective_limits({"max_lot": "x"}, {"max_lot": 0.5}) == {"max_lot": 0.5}


def test_no_profile_no_data_and_stale_are_unknown_not_allow():
    assert evaluate(snap(), {}, {}, NOW)["decision"] == "UNKNOWN"
    r = evaluate(None, {"max_lot": 1}, {}, NOW)
    assert r["decision"] == "UNKNOWN" and r["reasons"] == ["no_data"]
    r = evaluate(snap(age=30), {"max_lot": 1}, {}, NOW)
    assert r["decision"] == "UNKNOWN" and r["reasons"] == ["stale_data"] and by(r, "max_lot")["value"] is None
    assert evaluate(snap(received_at="garbage"), {"max_lot": 1}, {}, NOW)["decision"] == "UNKNOWN"
    assert evaluate(snap(age=-60), {"max_lot": 1}, {}, NOW)["decision"] == "UNKNOWN"


def test_all_ok_allows():
    r = evaluate(snap(), {"max_lot": 1, "max_positions": 5, "max_exposure_lots": 2, "max_drawdown_pct": 10, "max_daily_loss_pct": 5}, {}, NOW)
    assert r["decision"] == "ALLOW", r
    assert by(r, "max_drawdown_pct")["unit"] == "% below peak equity"
    assert by(r, "max_daily_loss_pct")["value"] == round((10_050 - 9_900) / 10_050 * 100, 4)


def test_each_breach_blocks_new_entries():
    assert evaluate(snap(), {"max_lot": 0.15}, {}, NOW)["reasons"] == ["breach:max_lot"]
    assert evaluate(snap(), {"max_positions": 2}, {}, NOW)["reasons"] == ["breach:max_positions"]   # at limit
    assert evaluate(snap(), {"max_exposure_lots": 0.3}, {}, NOW)["reasons"] == ["breach:max_exposure_lots"]
    assert evaluate(snap(equity=9_000), {"max_drawdown_pct": 10}, {}, NOW)["decision"] == "BLOCK_NEW_ENTRIES"
    assert evaluate(snap(equity=9_500, day_pl=0), {"max_daily_loss_pct": 5}, {}, NOW)["decision"] == "BLOCK_NEW_ENTRIES"


def test_incomplete_data_is_unknown():
    r = evaluate(snap(day_pl=None), {"max_daily_loss_pct": 5}, {}, NOW)
    assert r["decision"] == "UNKNOWN" and by(r, "max_daily_loss_pct")["status"] == "unknown"
    assert evaluate(snap(equity=float("nan")), {"max_drawdown_pct": 5}, {}, NOW)["decision"] == "UNKNOWN"
    assert evaluate(snap(peak_equity=None), {"max_drawdown_pct": 5}, {}, NOW)["decision"] == "UNKNOWN"
    assert evaluate(snap(positions=None), {"max_positions": 5}, {}, NOW)["decision"] == "UNKNOWN"
    assert evaluate(snap(positions=[{"volume": -1}]), {"max_lot": 5}, {}, NOW)["decision"] == "UNKNOWN"
    assert evaluate(snap(positions=[{"volume": "abc"}]), {"max_exposure_lots": 5}, {}, NOW)["decision"] == "UNKNOWN"


def test_breach_wins_over_unknown_and_risk_per_trade_is_honest():
    r = evaluate(snap(day_pl=None), {"max_lot": 0.1, "max_daily_loss_pct": 5, "risk_per_trade_pct": 1}, {}, NOW)
    assert r["decision"] == "BLOCK_NEW_ENTRIES"
    rpt = by(r, "risk_per_trade_pct")
    assert rpt["status"] == "unknown" and "1 position(s) without stop loss" in rpt["note"]


def test_overflow_values_do_not_crash():
    r = evaluate(snap(equity=1e308, peak_equity=1e308, balance=1e308), {"max_drawdown_pct": 5}, {}, NOW)
    assert r["decision"] in ("ALLOW", "UNKNOWN", "BLOCK_NEW_ENTRIES")
    r = evaluate(snap(equity=float("inf")), {"max_drawdown_pct": 5}, {}, NOW)
    assert r["decision"] == "UNKNOWN"
    assert not any(isinstance(c["value"], float) and math.isinf(c["value"]) for c in r["checks"])


def test_negative_day_start_is_unknown():
    assert evaluate(snap(balance=100, day_pl=500), {"max_daily_loss_pct": 5}, {}, NOW)["decision"] == "UNKNOWN"
