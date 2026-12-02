"""MANUAL: trade commands reach the bridge with their parameters (lines format) and are confirmed only by a terminal result."""
import uuid

import pytest

from apex_agent.bridge_sim import SimState, build_payload

from .conftest import db_exec, integration
from .test_bridge import LOGIN, SERVER, hb, setup_bridge
from .helpers import rpc

pytestmark = integration
H = lambda tok: {"Authorization": f"Agent {tok}"}  # noqa: E731


@pytest.fixture()
def manual_on():
    db_exec("update platform_flags set enabled = true where key = 'manual_trading'")
    try:
        yield
    finally:
        db_exec("update platform_flags set enabled = false where key = 'manual_trading'")


def test_trade_command_end_to_end(client, users, manual_on):
    u, acc, tok = setup_bridge(client, users)
    assert hb(client, tok, build_payload(SimState(LOGIN, SERVER))).status_code == 200
    r = rpc(u, "manual_trading_configure", {"_account": acc["id"], "_enabled": True, "_max_lot": 0.1, "_confirm": f"ENABLE MANUAL {LOGIN}"})
    assert r.status_code == 200, r.text
    r = rpc(u, "request_trade_command", {"_account": acc["id"], "_type": "OPEN_MARKET", "_idempotency_key": f"k-{uuid.uuid4().hex[:12]}",
                                         "_params": {"symbol": "XAUUSD", "side": "SELL", "volume": 0.02, "sl": 2700.5, "tp": 0}})
    assert r.status_code == 200, r.text
    cid, seq = r.json()["id"], r.json()["seq"]
    line = client.get("/v1/agent/commands", params={"format": "lines"}, headers=H(tok)).text.strip()
    assert line == f"CMD|{cid}|{seq}|OPEN_MARKET|{line.split('|')[4]}|XAUUSD|SELL|0.02|2700.5|0|"
    ack = lambda body: client.post(f"/v1/agent/commands/{cid}/ack", json=body, headers=H(tok))  # noqa: E731
    assert ack({"status": "ACKNOWLEDGED"}).status_code == 200
    r = ack({"status": "CONFIRMED", "confirmed_state": "http=200"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "trade_result_required"
    assert ack({"status": "CONFIRMED", "confirmed_state": "order=5551234;price=2650.1;vol=0.02"}).status_code == 200
    assert db_exec("select status from ea_commands where id = %s", cid)[0][0] == "CONFIRMED"


def test_trade_refused_when_platform_flag_off(client, users):
    u, acc, tok = setup_bridge(client, users)
    hb(client, tok, build_payload(SimState(LOGIN, SERVER)))
    rpc(u, "manual_trading_configure", {"_account": acc["id"], "_enabled": True, "_max_lot": 0.1, "_confirm": f"ENABLE MANUAL {LOGIN}"})
    r = rpc(u, "request_trade_command", {"_account": acc["id"], "_type": "OPEN_MARKET", "_idempotency_key": "k-flagoff-1234",
                                         "_params": {"symbol": "XAUUSD", "side": "BUY", "volume": 0.01, "sl": 2600}})
    assert r.status_code in (401, 403) and "platform owner" in r.text


def test_ea_command_lines_unchanged_shape(client, users):
    u, acc, tok = setup_bridge(client, users)
    r = rpc(u, "request_ea_command", {"_account": acc["id"], "_type": "PAUSE", "_idempotency_key": f"p-{uuid.uuid4().hex[:12]}"})
    assert r.status_code == 200, r.text
    parts = client.get("/v1/agent/commands", params={"format": "lines"}, headers=H(tok)).text.strip().split("|")
    assert parts[3] == "PAUSE" and parts[5:] == ["", "", "", "", "", ""]
