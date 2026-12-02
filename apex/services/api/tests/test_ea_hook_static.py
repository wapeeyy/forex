"""Static guarantees for the strategy-EA side: hook logic, the reusable template and the strategy EA (patches 0001+0002 applied).
MetaEditor is not available in CI — these checks complement a manual compile + demo test."""
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[4]          # repo root (contains apex/ and ea/)
HOOK_RAW = (ROOT / "apex" / "bridge" / "mql5" / "ApexEaHook.mqh").read_text()
EA_PATH = ROOT / "ea" / "WallStreet_SuperScalp_v1.6.mq5"
TEMPLATE = ROOT / "ea" / "templates" / "ApexEA_Template.mq5"

ENTRY = re.compile(r"\b(OrderSend|OrderSendAsync|trade\.(?:Buy|Sell|BuyLimit|SellLimit|BuyStop|SellStop|OrderOpen|PositionOpen))\s*\(")
FUNC = re.compile(r"^[A-Za-z_][\w<>&\* \t]*[ \t]+\**([A-Za-z_]\w*)\s*\([^;\n]*$", re.M)


def strip(s: str) -> str:
    s = re.sub(r"(?<![:\"])//.*", "", s)
    return re.sub(r'"(?:[^"\\]|\\.)*"', '""', s)


def functions(code: str) -> dict[str, str]:
    """Top-level function name → body (column-0 definitions, as in these files)."""
    starts = [(m.start(), m.group(1)) for m in FUNC.finditer(code) if not code[m.start():].startswith(("input", "#", "return", "else"))]
    out = {}
    for i, (pos, name) in enumerate(starts):
        end = starts[i + 1][0] if i + 1 < len(starts) else len(code)
        out.setdefault(name, "")
        out[name] += code[pos:end]
    return out


def ungated_entries(code: str) -> list[str]:
    """Entry calls whose enclosing function does not call ApexEntriesAllowed (and return on failure) BEFORE the call."""
    bad = []
    for name, body in functions(strip(code)).items():
        for m in ENTRY.finditer(body):
            before = body[: m.start()]
            g = before.rfind("ApexEntriesAllowed(")
            if g < 0 or not re.search(r"if\s*\(\s*!ApexEntriesAllowed\([^)]*\)\)\s*\{?[^}]*?return\s+false", before[g - 10:], re.S):
                bad.append(f"{name}: {m.group(0)}")
    return bad


def test_hook_has_no_trading_calls():
    code = strip(HOOK_RAW)
    for f in ["OrderSend", "CTrade", "PositionClose", "OrderDelete", "TRADE_ACTION_", "PositionModify", "OrderModify"]:
        assert f not in code, f


def test_hook_gate_checks_pause_safe_stop_pending_request_and_stale_bridge_in_order():
    body = HOOK_RAW[HOOK_RAW.index("bool ApexEntriesAllowed(double newLots, string &why)"):]
    body = body[: body.index("\n  }\n")]
    keys = ["g_apexMode == 2", "g_apexMode == 3", 'ApexGVGet("REQ_SEQ", 0) > g_apexAppliedSeq', 'ApexGVGet("ENTRIES", 1) < 0.5',
            "age < 0", "age > lim", "ApexLocalRiskOk(newLots, why)"]
    idx = [body.index(k) for k in keys]
    assert idx == sorted(idx)
    assert "MathMax(10, InpApexStaleSec)" in body and "ApexHookLog(why); return false;" in body


def test_hook_acks_only_after_apply_and_safe_stop_waits_for_pending_orders():
    tick = HOOK_RAW[HOOK_RAW.index("void ApexHookTick()"):HOOK_RAW.index("bool ApexSafeStopActive()")]
    assert tick.index("if(g_apexAckDue)") < tick.index('"ACK_SEQ"') < tick.index("long reqSeq")   # ack of an EARLIER apply
    assert "(g_apexMode != 3) || ApexOwnPendingOrders() == 0" in tick
    assert tick.index('"ACK_MODE"') < tick.index('"ACK_SEQ"')
    assert "input bool InpApexControl  = true;" in HOOK_RAW


# ---------------- template ----------------
def test_template_wires_hook_and_gates_every_entry():
    raw = TEMPLATE.read_text()
    code = strip(raw)
    assert "#include <Apex\\ApexEaHook.mqh>" in raw
    f = functions(code)
    assert "ApexHookInit(" in f["OnInit"] and "EventSetTimer(" in f["OnInit"]
    for fn in ("OnTick", "OnTimer"):
        assert "ApexHookTick();" in f[fn] and "if(ApexSafeStopActive()) CancelOwnPendingOrders();" in f[fn]
    assert len(ENTRY.findall(code)) == 4 and ungated_entries(raw) == []
    assert "trade.OrderDelete" in f["CancelOwnPendingOrders"] and "PositionClose" not in code
    assert "UseWebPanel" not in raw and "WebRequest" not in raw
    for inp in ("InpLot", "InpRiskPct", "InpStopLossPts", "InpTakeProfitPts", "InpMagic"):
        assert f"input " in raw and inp in raw
    assert raw.count("YOUR STRATEGY HERE") >= 3 and raw.count("APEX: JANGAN buang") >= 8


def test_gate_detector_catches_an_ungated_entry():
    bad = "bool X()\n{\n   return trade.Buy(0.1, _Symbol);\n}\n"
    assert ungated_entries(bad) == ["X: trade.Buy("]


# ---------------- existing EA ----------------
def test_ea_defaults_and_header():
    ea = EA_PATH.read_text()
    assert "input bool     UseTelegram         = false;" in ea and "UseWebPanel" not in ea
    assert "Paatik Apex EA v1.6 - (c) Paatik Worldwide" in ea and "berdasarkan WallStreet Ultra" not in ea


def test_ea_includes_hook_and_gates_every_entry():
    """Patches 0001 + 0002 are applied (owner-approved): hook wired, every entry gated, legacy panel gone."""
    raw = EA_PATH.read_text()
    f = functions(strip(raw))
    assert "#include <Apex\\ApexEaHook.mqh>" in raw and '#define APEX_EA_ID "PAATIK_APEX_SCALP_16"' in raw
    assert "ApexHookInit(APEX_EA_ID, MagicScalp);" in f["OnInit"]
    assert "ApexHookTick();" in f["OnTick"] and "ApexHookTick();" in f["OnTimer"]
    assert f["OnTick"].index("ApexHookTick();") < f["OnTick"].index("DayRollover();")
    assert "if(ApexSafeStopActive()) pendingDir = 0;" in f["OnTick"]
    entries = ENTRY.findall(strip(raw))
    assert entries and ungated_entries(raw) == [], ungated_entries(raw)
    assert "ApexEntriesAllowed(lot, why)" in f["OpenScalpLayer"]


def test_ea_legacy_web_panel_and_web_pause_removed():
    ea = EA_PATH.read_text()
    for s in ("/api/ea/sync", "WebOpen", "WebClose", "WebExec", "WebSync", "UseWebPanel", "WebAllowTrade",
              "webPaused", "WebGV(", "Auto-entri dijeda dari web"):
        assert s not in ea, s
    # only a one-time cleanup of the stale GlobalVariable remains (delete, never read)
    assert '_WEB_PAUSE");' in ea and "GlobalVariableGet(" not in ea[ea.index("_WEB_PAUSE") - 200: ea.index("_WEB_PAUSE")]


def test_ea_protective_management_identical_to_pre_patch():
    """CloseAll / basket management must be byte-identical to the version before the patches (commit 19933cc)."""
    try:
        old = subprocess.run(["git", "show", "19933cc:ea/WallStreet_SuperScalp_v1.6.mq5"], cwd=ROOT,
                             capture_output=True, text=True, check=True).stdout
    except (subprocess.CalledProcessError, FileNotFoundError):
        pytest.skip("git history not available")
    f, o = functions(strip(EA_PATH.read_text())), functions(strip(old))
    for fn in ("CloseAll", "ManageScalpBasket", "CloseBasket", "SendClose", "SendModify", "CheckDailyLimits"):
        assert f[fn] == o[fn], fn


def test_patch3_licence_gate_is_inert_until_enforced(tmp_path):
    """Proposed patch 0003 (not applied): licence only blocks when the bridge sets LIC_ENF; hook stays trade-free."""
    patch = ROOT / "ea" / "patches" / "0003-hook-ea-licence-gate.patch"
    d = tmp_path / "r"
    (d / "apex" / "bridge").mkdir(parents=True)
    shutil.copytree(ROOT / "apex" / "bridge" / "mql5", d / "apex" / "bridge" / "mql5")
    subprocess.run(["git", "apply", str(patch)], cwd=d, check=True)
    hook = (d / "apex/bridge/mql5/ApexEaHook.mqh").read_text()
    gate = hook[hook.index("bool ApexEntriesAllowed(double newLots, string &why)"):]
    assert gate.index('ApexGVGet("LIC_ENF", 0) > 0.5') < gate.index("ApexLocalRiskOk(newLots, why)")
    assert not re.search(r"OrderSend|CTrade|OrderDelete|PositionClose|TRADE_ACTION_", strip(hook))
    cmds = (d / "apex/bridge/mql5/ApexCommands.mqh").read_text()
    assert "/v1/agent/license?format=lines&ea=" in cmds and "SyncLicences();" in (d / "apex/bridge/mql5/ApexBridgeControl.mq5").read_text()
