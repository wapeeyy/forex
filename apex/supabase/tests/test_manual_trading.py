"""MANUAL mode: three locks (platform flag, per-account opt-in, bridge input), mandatory SL, lot caps, risk block,
terminal freshness, and CONFIRMED only with the terminal's trade result."""
import json
import uuid

import pytest
from psycopg import errors

from conftest import as_user
from test_phase5_bridge import acct, ingest, token

OPEN = {"symbol": "XAUUSD", "side": "BUY", "volume": 0.01, "sl": 2600, "tp": 2700}


@pytest.fixture()
def flag_on(db):
    db.execute("update platform_flags set enabled = true where key = 'manual_trading'")
    try:
        yield
    finally:
        db.execute("update platform_flags set enabled = false where key = 'manual_trading'")


def setup(db, make_user, enable=True, max_lot=0.05):
    a = make_user(); acc = acct(db, a["id"]); tok = token(db, a["id"], acc)
    assert ingest(db, tok)["ok"]                                    # terminal reported just now
    if enable:
        with as_user(db, a["id"]) as cur:
            cur.execute("select manual_trading_configure(%s, true, %s::numeric, 'ENABLE MANUAL 70000001')", (acc, max_lot))
    return a, acc, tok


def trade(db, uid, acc, typ="OPEN_MARKET", params=None):
    with as_user(db, uid) as cur:
        cur.execute("select (request_trade_command(%s, %s, %s, %s::jsonb)).*", (acc, typ, f"t-{uuid.uuid4().hex[:12]}", json.dumps(params or OPEN)))
        cols = [d.name for d in cur.description]
        return dict(zip(cols, cur.fetchone()))


def test_platform_flag_off_refuses(db, make_user):
    a, acc, _ = setup(db, make_user)
    with pytest.raises(errors.InsufficientPrivilege, match="platform owner"):
        trade(db, a["id"], acc)


def test_account_must_opt_in_with_typed_phrase(db, make_user, flag_on):
    a, acc, _ = setup(db, make_user, enable=False)
    with pytest.raises(errors.InsufficientPrivilege, match="not enabled for this account"):
        trade(db, a["id"], acc)
    with as_user(db, a["id"]) as cur:
        with pytest.raises(errors.InvalidParameterValue):
            cur.execute("select manual_trading_configure(%s, true, 0.1, 'enable manual')", (acc,))


def test_open_market_queued_with_validated_params(db, make_user, flag_on):
    a, acc, _ = setup(db, make_user)
    c = trade(db, a["id"], acc, params={**OPEN, "symbol": "XAUUSD.sc", "extra": "ignored"})
    assert c["type"] == "OPEN_MARKET" and c["status"] == "PENDING"
    # broker symbols are case-sensitive (Vantage cent "XAUUSD.sc") — kept exactly as sent
    assert c["params"] == {"symbol": "XAUUSD.sc", "side": "BUY", "volume": 0.01, "sl": 2600, "tp": 2700}


@pytest.mark.parametrize("bad,msg", [
    ({"sl": None}, "stop loss is required"), ({"sl": 0}, "stop loss is required"), ({"volume": 0.06}, "exceeds your max lot"),
    ({"volume": 0}, "greater than 0"), ({"side": "HOLD"}, "BUY or SELL"), ({"symbol": "XAU USD"}, "invalid symbol"),
])
def test_open_market_validation(db, make_user, flag_on, bad, msg):
    a, acc, _ = setup(db, make_user)
    with pytest.raises(errors.InvalidParameterValue, match=msg):
        trade(db, a["id"], acc, params={**OPEN, **bad})


def test_risk_block_and_stale_terminal_refuse(db, make_user, flag_on):
    a, acc, _ = setup(db, make_user)
    db.execute("insert into risk_evaluations (broker_account_id, evaluated_at, decision, reasons, checks) values (%s, now(), 'BLOCK_NEW_ENTRIES', '[]', '[]') "
               "on conflict (broker_account_id) do update set decision = 'BLOCK_NEW_ENTRIES'", (acc,))
    with pytest.raises(errors.InsufficientPrivilege, match="blocking new entries"):
        trade(db, a["id"], acc)
    trade(db, a["id"], acc, "CLOSE_POSITION", {"ticket": "123"})       # closing is still allowed under a risk block
    db.execute("update account_state set received_at = now() - interval '5 minutes' where broker_account_id = %s", (acc,))
    with pytest.raises(errors.ObjectNotInPrerequisiteState, match="terminal offline"):
        trade(db, a["id"], acc, "CLOSE_POSITION", {"ticket": "123"})


def test_other_users_account_refused(db, make_user, flag_on):
    _, acc, _ = setup(db, make_user)
    b = make_user()
    with pytest.raises(errors.InsufficientPrivilege):
        trade(db, b["id"], acc)


def ack(db, tok, cid, status, state=None):
    with as_user(db, None, role="service_role") as cur:
        cur.execute("select bridge_ack_command(encode(extensions.digest(%s,'sha256'),'hex'), %s, %s, 'msg', %s, null)", (tok, cid, status, state))
        return cur.fetchone()[0]


def test_confirmed_requires_terminal_trade_result(db, make_user, flag_on):
    a, acc, tok = setup(db, make_user)
    c = trade(db, a["id"], acc)
    assert ack(db, tok, str(c["id"]), "ACKNOWLEDGED")["ok"]
    assert ack(db, tok, str(c["id"]), "CONFIRMED", "http=200")["code"] == "trade_result_required"
    assert ack(db, tok, str(c["id"]), "CONFIRMED", f"ea_ack={c['seq']}")["code"] == "trade_result_required"
    assert ack(db, tok, str(c["id"]), "CONFIRMED", "order=987654;price=2650.12;vol=0.01")["ok"]
    with as_user(db, a["id"]) as cur:
        cur.execute("select count(*) from notifications where title = 'OPEN MARKET done'"); assert cur.fetchone()[0] == 1


def test_ea_commands_still_need_ea_ack(db, make_user, flag_on):
    a, acc, tok = setup(db, make_user)
    with as_user(db, a["id"]) as cur:
        cur.execute("select (request_ea_command(%s, 'PAUSE', %s)).id::text", (acc, f"p-{uuid.uuid4().hex[:12]}")); cid = cur.fetchone()[0]
    ack(db, tok, cid, "ACKNOWLEDGED")
    assert ack(db, tok, cid, "CONFIRMED", "order=1")["code"] == "ea_ack_required"


def test_settings_private_and_not_writable_directly(db, make_user):
    a, acc, _ = setup(db, make_user)
    b = make_user()
    with as_user(db, b["id"]) as cur:
        cur.execute("select count(*) from manual_trading_settings"); assert cur.fetchone()[0] == 0
    with as_user(db, a["id"]) as cur:
        with pytest.raises(errors.InsufficientPrivilege):
            cur.execute("update manual_trading_settings set max_lot = 50")
