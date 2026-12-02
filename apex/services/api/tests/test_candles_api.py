"""INDICATOR: POST /v1/agent/candles — real bars from the customer's terminal, owner-only reads, alerts."""
from .conftest import db_exec, integration
from .helpers import bridge_token, new_account

pytestmark = integration

H = lambda tok: {"Authorization": f"Agent {tok}"}  # noqa: E731


def bars(n=3, base=1.1, t0=1_800_000_000):
    return [{"t": t0 + i * 300, "o": base, "h": base + 0.001, "l": base - 0.001, "c": base + 0.0005, "v": 5} for i in range(n)]


def test_candles_stored_for_token_account_only(client, users):
    u = users(); acc = new_account(client, u); tok = bridge_token(u, acc["id"])
    r = client.post("/v1/agent/candles", json={"symbol": "EURUSD", "timeframe": "H1", "bars": bars()}, headers=H(tok))
    assert r.status_code == 200 and r.json()["data"]["stored"] == 3
    assert db_exec("select count(*) from market_candles where broker_account_id = %s", acc["id"])[0][0] == 3


def test_candles_validation(client, users):
    u = users(); acc = new_account(client, u); tok = bridge_token(u, acc["id"])
    post = lambda body: client.post("/v1/agent/candles", json=body, headers=H(tok))  # noqa: E731
    assert post({"symbol": "EURUSD", "timeframe": "M1", "bars": bars()}).status_code == 422
    assert post({"symbol": "EUR USD", "timeframe": "H1", "bars": bars()}).status_code == 422
    assert post({"symbol": "EURUSD", "timeframe": "H1", "bars": []}).status_code == 422
    assert post({"symbol": "EURUSD", "timeframe": "H1", "bars": bars(n=501)}).status_code == 422
    bad = bars(n=1); bad[0]["c"] = 9.9
    assert post({"symbol": "EURUSD", "timeframe": "H1", "bars": bad}).json()["error"]["code"] == "bad_bar"
    assert post({"symbol": "EURUSD", "timeframe": "H1", "bars": bars(), "extra": 1}).status_code == 422


def test_candles_require_valid_token(client):
    body = {"symbol": "EURUSD", "timeframe": "H1", "bars": bars()}
    assert client.post("/v1/agent/candles", json=body).status_code == 401
    assert client.post("/v1/agent/candles", json=body, headers=H("apxb_" + "z" * 64)).status_code == 401


def test_alert_triggers_notification_through_api(client, users):
    u = users(); acc = new_account(client, u); tok = bridge_token(u, acc["id"])
    db_exec("insert into price_alerts (user_id, broker_account_id, symbol, direction, price) values (%s,%s,'EURUSD','ABOVE',1.2)", u["id"], acc["id"])
    client.post("/v1/agent/candles", json={"symbol": "EURUSD", "timeframe": "M5", "bars": bars(base=1.2005)}, headers=H(tok))
    assert db_exec("select active from price_alerts where broker_account_id = %s", acc["id"])[0][0] is False
    assert db_exec("select count(*) from notifications where user_id = %s and title = 'EURUSD price alert'", u["id"])[0][0] == 1
