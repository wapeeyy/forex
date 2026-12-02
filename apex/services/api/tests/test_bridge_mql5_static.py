"""Static guarantees about the MQL5 bridge files (MetaEditor is Windows-only; they cannot be compiled in CI)."""
import re
from pathlib import Path

from app.routers.agent import Heartbeat

D = Path(__file__).resolve().parents[3] / "bridge" / "mql5"
strip = lambda s: re.sub(r"(?<![:\"])//.*", "", s)   # drop comments, keep "https://"
FILES = {p.name: strip(p.read_text()) for p in D.glob("*.mq*")}
RO = FILES["ApexBridgeReadOnly.mq5"]
COMMON = FILES["ApexBridgeCommon.mqh"]
CTL = FILES["ApexBridgeControl.mq5"]
CMDS = FILES["ApexCommands.mqh"]
HOOK = FILES["ApexEaHook.mqh"]
FORBIDDEN = ["OrderSend", "OrderSendAsync", "CTrade", "Trade.mqh", "PositionClose", "OrderModify", "PositionModify",
             "OrderDelete", "CPositionInfo", "TRADE_ACTION_", "OrderCalcMargin"]


def test_no_trading_functions_anywhere():
    for name, code in FILES.items():
        for f in FORBIDDEN:
            assert f not in code, (name, f)


def test_readonly_never_reports_ea_state_or_processes_commands():
    assert "ApexCommands.mqh" not in RO and "ProcessCommands" not in RO
    assert "g_reportHook = true" not in RO
    assert 'if(!g_reportHook) return "{\\"state\\":null}";' in COMMON


def test_heartbeat_fields_match_api_schema():
    for key in Heartbeat.model_fields:
        assert f'\\"{key}\\"' in COMMON, key
    for key in ["login", "server", "currency", "balance", "equity", "margin", "free_margin", "margin_level", "day_pl",
                "broker_connected", "trade_allowed", "price_open", "price_current", "magic", "hook_active", "entries_allowed"]:
        assert key in COMMON, key


def test_https_enforced_and_token_not_logged():
    for code in (RO, CTL):
        assert 'StringFind(InpApiUrl, "https://")' in code
    for name, code in FILES.items():
        for args in re.findall(r"(?:Print|LogThrottled)\((.*?)\);", code):
            outside = re.sub(r'"(?:[^"\\\\]|\\\\.)*"', '""', args)
            assert "InpAgentToken" not in outside, (name, args)


def test_commands_off_by_default_and_close_all_refused():
    assert "input bool   InpEnableCommands = false;" in CTL
    assert re.search(r'type == "CLOSE_ALL"\)\s*\{\s*Ack\(id, "FAILED", "", "not_supported"', CMDS)


def test_command_safety_order():
    body = CMDS[CMDS.index("void ProcessCommands"):]
    i_seen = body.index("if(seq <= g_lastCmdSeq) continue;")
    i_persist = body.index("GlobalVariableSet(g_cmdSeqGV")
    i_expiry = body.index("if((long)TimeGMT() >= expires)")
    i_ack = body.index('Ack(id, "ACKNOWLEDGED"')
    i_apply = body.index("ApplyMode(mode)")
    i_confirm = body.index('Ack(id, "CONFIRMED", readback')
    assert i_seen < i_persist < i_expiry < i_ack < i_apply < i_confirm


def test_hook_only_gates_entries():
    assert "ApexEntriesAllowed" in HOOK and "ApexHookBeat" in HOOK
    assert "PositionsTotal()" in HOOK   # reads only


def test_owner_ea_unchanged_marker():
    ea = (D.parents[2] / "ea" / "WallStreet_SuperScalp_v1.6.mq5").read_text(errors="ignore")
    assert "ApexEaHook" not in ea and "APEX_" not in ea


def test_risk_sync_keeps_last_values_offline_and_feeds_hook():
    body = CMDS[CMDS.index("void SyncRiskLimits"):]
    assert "if(code != 200) return;" in body
    for gv in ("RISK_MAX_LOT", "RISK_MAX_POS", "RISK_MAX_DD_PCT"):
        assert gv in body and gv in HOOK
