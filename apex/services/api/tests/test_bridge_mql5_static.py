"""Static guarantees about the MQL5 read-only bridge (it cannot be compiled in CI — MetaEditor is Windows-only)."""
import re
from pathlib import Path

from app.routers.agent import Heartbeat

SRC = (Path(__file__).resolve().parents[3] / "bridge" / "mql5" / "ApexBridgeReadOnly.mq5").read_text()
CODE = re.sub(r"(?<![:\"])//.*", "", SRC)   # ignore comments (keep "https://")


def test_no_trading_functions():
    forbidden = ["OrderSend", "OrderSendAsync", "CTrade", "Trade.mqh", "PositionClose", "OrderModify", "PositionModify",
                 "OrderDelete", "CPositionInfo", "TRADE_ACTION_"]
    for f in forbidden:
        assert f not in CODE, f


def test_never_reports_ea_state():
    assert '\\"ea\\":{\\"state\\":null}' in CODE


def test_heartbeat_fields_match_api_schema():
    for key in Heartbeat.model_fields:
        if key in ("ea",):
            continue
        assert f'\\"{key}\\"' in CODE or f'"{key}' in CODE, key
    for key in ["login", "server", "currency", "balance", "equity", "margin", "free_margin", "margin_level", "day_pl",
                "broker_connected", "trade_allowed", "price_open", "price_current", "magic"]:
        assert key in CODE, key


def test_https_enforced_and_token_not_logged():
    assert 'StringFind(InpApiUrl, "https://")' in CODE
    for line in CODE.splitlines():
        if "Print(" in line or "LogThrottled(" in line:
            outside_strings = re.sub(r'"(?:[^"\\]|\\.)*"', '""', line)
            assert "InpAgentToken" not in outside_strings, line
