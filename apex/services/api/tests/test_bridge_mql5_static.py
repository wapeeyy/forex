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


def test_no_trading_functions_outside_the_manual_executor():
    """Only ExecTrade in ApexCommands.mqh may trade (MANUAL, patch 0004 — owner-approved). Read-only bridge, common
    telemetry and the EA hook stay trade-free."""
    for name, code in FILES.items():
        body = code
        if name == "ApexCommands.mqh":
            body = code[:code.index("void ExecTrade")] + code[code.index("void ProcessCommands"):]
        for f in FORBIDDEN:
            if name == "ApexCommands.mqh" and f in ("CTrade", "Trade.mqh") and f in code[:code.index("void ExecTrade")]:
                continue   # the include + RetcodeText(CTrade &t) helper sit just above ExecTrade
            assert f not in body, (name, f)


def test_manual_trading_gated_and_off_by_default():
    assert "input bool   InpEnableTrading = false;" in CTL and "InpEnableTrading" not in RO
    pc = CMDS[CMDS.index("void ProcessCommands"):]
    gate = pc.index('if(!InpEnableTrading) { Ack(id, "FAILED", "", "trading_disabled"')
    assert gate < pc.index("ExecTrade(") and pc.count("ExecTrade(") == 1
    assert pc.index('GlobalVariableSet(g_cmdSeqGV, (double)g_lastCmdSeq);') < pc.index("ExecTrade(")   # seq persisted before acting
    ex = CMDS[CMDS.index("void ExecTrade"):CMDS.index("void ProcessCommands")]
    assert 'if(sl <= 0) { Ack(id, "FAILED", "", "sl_required"' in ex
    assert 'Ack(id, "CONFIRMED", "order=" +' in ex and ex.count('"CONFIRMED"') == 3     # open, close, modify — all with order=
    assert "t.SetExpertMagicNumber(APEX_MANUAL_MAGIC);" in CMDS and "#define APEX_MANUAL_MAGIC 888555" in CMDS
    assert 'RISK_MAX_LOT' in ex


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
    i_req = body.index("RequestMode(mode, seq)")
    i_wait = body.index("WaitAdd(id, seq, mode")
    assert i_seen < i_persist < i_expiry < i_ack < i_req < i_wait
    assert '"CONFIRMED"' not in body                        # the poll loop itself never confirms


def test_confirmed_only_after_ea_ack():
    body = CMDS[CMDS.index("void CheckEaAcks"):CMDS.index("string RetcodeText")]
    assert body.count('"CONFIRMED"') == 1
    assert CMDS.count('"CONFIRMED"') == 1 + CMDS[CMDS.index("void ExecTrade"):CMDS.index("void ProcessCommands")].count('"CONFIRMED"')
    i_match = body.index("if(ackSeq == g_waitSeq[i] && ackMode == g_waitMode[i])")
    assert i_match < body.index('"CONFIRMED"')
    assert '"ea_ack=" + IntegerToString(g_waitSeq[i])' in body
    assert '"ea_no_ack"' in body and '"superseded"' in body
    req = CMDS[CMDS.index("void RequestMode"):CMDS.index("string g_waitId")]
    assert 'if(mode != 1) GlobalVariableSet(ApexGV("ENTRIES"), 0);' in req
    assert req.index('"REQ_MODE"') < req.index('"REQ_SEQ"')   # seq written last


def test_bridge_ts_only_when_commands_can_reach_the_ea():
    assert 'if(g_commandsOn) GlobalVariableSet(ApexGV("BRIDGE_TS")' in COMMON
    assert "g_commandsOn = InpEnableCommands;" in CTL and "g_commandsOn" not in RO


def test_hook_only_gates_entries():
    for fn in ("bool ApexEntriesAllowed(double newLots, string &why)", "void ApexHookTick()", "bool ApexHookInit(string eaId, ulong magic)",
               "bool ApexSafeStopActive()"):
        assert fn in HOOK, fn
    assert "PositionsTotal()" in HOOK and "OrdersTotal()" in HOOK   # reads only


def test_owner_ea_includes_hook_owner_approved():
    """Owner approved patches 0001+0002: the EA includes the hook; the hook itself still has no trading calls."""
    ea = (D.parents[2] / "ea" / "WallStreet_SuperScalp_v1.6.mq5").read_text(errors="ignore")
    assert "#include <Apex\\ApexEaHook.mqh>" in ea and "ApexEntriesAllowed(lot, why)" in ea


def test_risk_sync_keeps_last_values_offline_and_feeds_hook():
    body = CMDS[CMDS.index("void SyncRiskLimits"):]
    assert "if(code != 200) return;" in body
    for gv in ("RISK_MAX_LOT", "RISK_MAX_POS", "RISK_MAX_DD_PCT"):
        assert gv in body and gv in HOOK
