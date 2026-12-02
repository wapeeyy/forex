"""Repo-wide guards (run in CI). Fail if the legacy remote-trade path comes back, if any strategy EA is not
under APEX control, or if a deployable copy of the old Cloudflare panel reappears."""
import re
import subprocess
from pathlib import Path

import pytest

from .test_ea_hook_static import ENTRY, functions, strip, ungated_entries

ROOT = Path(__file__).resolve().parents[4]
CODE_EXT = {".mq5", ".mqh", ".mq4", ".js", ".mjs", ".ts", ".tsx", ".py", ".toml", ".json", ".sh", ".yml", ".yaml", ".sql"}
LEGACY = re.compile(r"/api/ea/sync|\bWebExec\b|\bWebSync\b|\bUseWebPanel\b|\bWebKey\b|\bWebURL\b|\bWebAllowTrade\b|x-ea-key|\bgetUpdates\b", re.I)


def tracked() -> list[Path]:
    try:
        out = subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.split()
        return [ROOT / p for p in out]
    except (subprocess.CalledProcessError, FileNotFoundError):
        return [p for p in ROOT.rglob("*") if p.is_file() and ".git" not in p.parts and "node_modules" not in p.parts]


def live_code() -> list[Path]:
    """Code files outside archive/ and outside test folders (tests may name the forbidden strings)."""
    out = []
    for p in tracked():
        rel = p.relative_to(ROOT).parts
        if rel[0] == "archive" or "tests" in rel or "node_modules" in rel or p.suffix.lower() not in CODE_EXT:
            continue
        if p.name in ("package-lock.json",) or not p.exists():
            continue
        out.append(p)
    return out


def strategy_eas() -> list[Path]:
    return [p for p in tracked() if p.suffix == ".mq5" and p.relative_to(ROOT).parts[0] == "ea" and p.exists()]


def test_no_legacy_trade_path_outside_archive():
    hits = []
    for p in live_code():
        for i, line in enumerate(p.read_text(errors="ignore").splitlines(), 1):
            if LEGACY.search(line):
                hits.append(f"{p.relative_to(ROOT)}:{i}: {line.strip()[:100]}")
    assert hits == [], "legacy remote-trade path found:\n" + "\n".join(hits)


def test_legacy_cloudflare_panel_cannot_be_deployed():
    files = [p.relative_to(ROOT) for p in tracked()]
    assert not [f for f in files if f.name in ("wrangler.toml", "wrangler.json", "wrangler.jsonc")], "wrangler config must not exist"
    for f in files:
        if f.name == "package.json":
            assert "wrangler" not in (ROOT / f).read_text(), f"{f} references wrangler"
    w = (ROOT / "archive/legacy-cloudflare-panel/src/worker.js").read_text()
    assert 'if (path === "/api/ea/sync") return new Response(' in w and "status: 410" in w
    assert "hub.eaSync(" not in w and "hub.addCmd(" not in w
    assert "DO NOT DEPLOY" in (ROOT / "archive/legacy-cloudflare-panel/README.md").read_text()
    for wf in (ROOT / ".github/workflows").glob("*.yml"):
        assert "wrangler" not in wf.read_text().lower(), f"{wf.name} deploys the legacy worker"


def test_there_is_at_least_one_strategy_ea():
    assert strategy_eas(), "no EA found under ea/"


@pytest.mark.parametrize("ea", strategy_eas(), ids=lambda p: str(p.relative_to(ROOT)))
def test_every_ea_obeys_apex(ea: Path):
    raw = ea.read_text(errors="ignore")
    code = strip(raw)
    f = functions(code)
    assert "#include <Apex\\ApexEaHook.mqh>" in raw, "hook not included"
    assert "ApexHookInit(" in f.get("OnInit", ""), "ApexHookInit missing in OnInit"
    assert "ApexHookTick();" in f.get("OnTick", ""), "ApexHookTick missing in OnTick"
    assert "ApexHookTick();" in f.get("OnTimer", ""), "ApexHookTick missing in OnTimer (ack/fail-safe need a timer)"
    assert "EventSetTimer" in code or "EventSetMillisecondTimer" in code, "no timer: hook can't ack when the market is quiet"
    assert "ApexSafeStopActive()" in code, "SAFE_STOP not handled (cancel own pending orders / delayed entries)"
    assert ENTRY.findall(code), "EA has no entry call?"
    assert ungated_entries(raw) == [], f"ungated entries: {ungated_entries(raw)}"
    assert "InpApexControl" not in re.sub(r"//.*", "", raw).replace("if(InpApexControl", ""), "EA must not override InpApexControl"


@pytest.mark.parametrize("ea", strategy_eas(), ids=lambda p: str(p.relative_to(ROOT)))
def test_eas_that_place_pending_orders_cancel_them_on_safe_stop(ea: Path):
    code = strip(ea.read_text(errors="ignore"))
    if re.search(r"trade\.(BuyLimit|SellLimit|BuyStop|SellStop|OrderOpen)\s*\(|TRADE_ACTION_PENDING", code):
        assert re.search(r"if\s*\(\s*ApexSafeStopActive\(\)\s*\)\s*CancelOwnPendingOrders\(\)", code)
        assert "OrderDelete(" in f_body(code, "CancelOwnPendingOrders")


def f_body(code: str, name: str) -> str:
    return functions(code).get(name, "")


def test_new_eas_come_from_the_template():
    """Every EA under ea/ (besides the template and the original v1.6) must keep the template's APEX markers."""
    for ea in strategy_eas():
        if ea.name in ("ApexEA_Template.mq5", "WallStreet_SuperScalp_v1.6.mq5"):
            continue
        raw = ea.read_text(errors="ignore")
        assert raw.count("APEX: JANGAN buang") >= 5, f"{ea.name}: create new EAs from ea/templates/ApexEA_Template.mq5"
    assert (ROOT / "ea/templates/README.md").exists()


def test_env_examples_hold_placeholders_only():
    placeholder = re.compile(r"^(|false|true|disabled|development|\d+|https?://(localhost|YOUR-PROJECT)[^\s]*|your-[a-z-]+)$")
    for ex in [p for p in tracked() if p.name.startswith(".env") and p.exists()]:
        assert ex.name.endswith(".example"), f"{ex}: only .env*.example files may be committed"
        for i, line in enumerate(ex.read_text().splitlines(), 1):
            line = line.split("#", 1)[0].strip()
            if "=" not in line:
                continue
            k, v = line.split("=", 1)
            assert placeholder.match(v.strip()), f"{ex.relative_to(ROOT)}:{i} {k} has a non-placeholder value"
            if k.startswith("NEXT_PUBLIC_"):
                assert not re.search(r"SERVICE|SECRET|PRIVATE|TOKEN|PASSWORD", k), f"{k}: secrets must never be NEXT_PUBLIC_"


def test_deploy_kit_keeps_live_off_and_secrets_server_side():
    import yaml
    dep = ROOT / "apex/deploy"
    c = yaml.safe_load((dep / "docker-compose.yml").read_text())["services"]
    assert c["api"]["environment"]["APEX_LIVE_TRADING_ENABLED"] == "false"
    assert c["api"]["environment"]["APEX_ENV"] == "production" and c["api"]["environment"]["APEX_PAYMENTS_MODE"] == "disabled"
    web = {**c["web"]["environment"], **c["web"]["build"]["args"]}
    assert not any(re.search(r"SERVICE|SECRET|JWT", k) for k in web), "web container/bundle must not get server secrets"
    assert set(c["caddy"]["ports"]) >= {"80:80", "443:443"} and "ports" not in c["web"] and "ports" not in c["api"]
    # WORKDIR /app collides with the Next.js /app route (every page redirected to /login) — keep it elsewhere.
    assert "WORKDIR /app\n" not in (ROOT / "apex/apps/web/Dockerfile").read_text()
    sh = (dep / "deploy.sh").read_text()
    assert "REFUSED: live trading must stay OFF" in sh
    db = (dep / "db.sh").read_text()
    assert "live_trading" not in db and "position_commands" not in db.replace("never touches live-trading or command flags", "")
