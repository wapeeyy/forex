"""INDICATOR: candles from the bridge are private to the account owner; price alerts fire once and notify."""
import json

import pytest
from psycopg import errors

from conftest import as_user
from test_phase5_bridge import acct, token


def bars(base=2000.0, n=3, t0=1_800_000_000, step=300):
    return [{"t": t0 + i * step, "o": base + i, "h": base + i + 2, "l": base + i - 2, "c": base + i + 1, "v": 10 + i} for i in range(n)]


def ingest_candles(db, tok, symbol="XAUUSD", tf="M5", rows=None):
    with as_user(db, None, role="service_role") as cur:
        cur.execute("select bridge_ingest_candles(encode(extensions.digest(%s,'sha256'),'hex'), %s, %s, %s::jsonb)",
                    (tok, symbol, tf, json.dumps(rows if rows is not None else bars())))
        return cur.fetchone()[0]


def test_candles_private_to_owner_and_upserted(db, make_user):
    a, b = make_user(), make_user()
    acc = acct(db, a["id"]); tok = token(db, a["id"], acc)
    assert ingest_candles(db, tok)["stored"] == 3
    assert ingest_candles(db, tok, rows=bars(base=2001.0))["stored"] == 3        # same timestamps → update, no duplicates
    with as_user(db, a["id"]) as cur:
        cur.execute("select count(*), max(c) from market_candles where broker_account_id = %s", (acc,))
        assert cur.fetchone() == (3, 2004.0)
    with as_user(db, b["id"]) as cur:
        cur.execute("select count(*) from market_candles"); assert cur.fetchone()[0] == 0


def test_customers_cannot_write_candles_or_call_ingest(db, make_user):
    a = make_user(); acc = acct(db, a["id"]); tok = token(db, a["id"], acc)
    with as_user(db, a["id"]) as cur:
        with pytest.raises(errors.InsufficientPrivilege):
            cur.execute("insert into market_candles (broker_account_id, symbol, timeframe, t, o, h, l, c) values (%s,'X','M5',now(),1,1,1,1)", (acc,))
    with as_user(db, a["id"]) as cur:
        with pytest.raises(errors.InsufficientPrivilege):
            cur.execute("select bridge_ingest_candles('x','X','M5','[]')")


def test_ingest_rejects_bad_token_timeframe_and_oversize(db, make_user):
    a = make_user(); acc = acct(db, a["id"]); tok = token(db, a["id"], acc)
    assert ingest_candles(db, "apxb_wrong")["code"] == "invalid_token"
    assert ingest_candles(db, tok, rows=bars(n=501))["code"] == "bad_payload"
    with pytest.raises(errors.CheckViolation):
        ingest_candles(db, tok, tf="M1")


def test_keeps_newest_500_bars(db, make_user):
    a = make_user(); acc = acct(db, a["id"]); tok = token(db, a["id"], acc)
    ingest_candles(db, tok, rows=bars(n=400)); ingest_candles(db, tok, rows=bars(n=400, t0=1_800_000_000 + 400 * 300))
    with as_user(db, a["id"]) as cur:
        cur.execute("select count(*), min(t) from market_candles where broker_account_id = %s", (acc,))
        n, oldest = cur.fetchone()
        assert n == 500 and int(oldest.timestamp()) == 1_800_000_000 + 300 * 300


def test_price_alert_fires_once_and_notifies(db, make_user):
    a, b = make_user(), make_user()
    acc = acct(db, a["id"]); tok = token(db, a["id"], acc)
    with as_user(db, a["id"]) as cur:
        cur.execute("select price_alerts_create(%s,'XAUUSD','ABOVE',2010,'breakout')::text", (acc,)); above = cur.fetchone()[0]
        cur.execute("select price_alerts_create(%s,'XAUUSD','BELOW',1990)::text", (acc,)); below = cur.fetchone()[0]
    with as_user(db, b["id"]) as cur:                                      # cannot target someone else's account
        with pytest.raises(errors.InsufficientPrivilege):
            cur.execute("select price_alerts_create(%s,'XAUUSD','ABOVE',1)", (acc,))
    ingest_candles(db, tok, rows=bars(base=2000.0))                        # high 2004 → nothing yet
    ingest_candles(db, tok, rows=bars(base=2009.0, t0=1_800_001_000))      # high 2013 → ABOVE fires
    ingest_candles(db, tok, rows=bars(base=2011.0, t0=1_800_002_000))      # still above → no second notification
    with as_user(db, a["id"]) as cur:
        cur.execute("select id::text, active, triggered_price from price_alerts order by created_at")
        rows = {r[0]: r for r in cur.fetchall()}
        assert rows[above][1] is False and rows[above][2] >= 2010 and rows[below][1] is True
        cur.execute("select count(*) from notifications where notification_type = 'TRADE' and title = 'XAUUSD price alert'")
        assert cur.fetchone()[0] == 1
    with as_user(db, b["id"]) as cur:
        cur.execute("select count(*) from price_alerts"); assert cur.fetchone()[0] == 0


def test_alert_limit_and_customer_can_only_disable(db, make_user):
    a = make_user(); acc = acct(db, a["id"])
    with as_user(db, a["id"]) as cur:
        for i in range(20):
            cur.execute("select price_alerts_create(%s,'EURUSD','ABOVE',%s)", (acc, 1.1 + i / 1000))
    with as_user(db, a["id"]) as cur:
        with pytest.raises(errors.ProgramLimitExceeded):
            cur.execute("select price_alerts_create(%s,'EURUSD','ABOVE',2)", (acc,))
    with as_user(db, a["id"]) as cur:
        cur.execute("update price_alerts set active = false where price < 1.105 returning id"); assert len(cur.fetchall()) == 5
    with as_user(db, a["id"]) as cur:
        with pytest.raises(errors.InsufficientPrivilege):
            cur.execute("update price_alerts set price = 9")


def test_symbol_case_preserved_for_candles_and_alerts(db, make_user):
    """Regression: 'XAUUSD.sc' must not become 'XAUUSD.SC' (the broker rejects it)."""
    a = make_user(); acc = acct(db, a["id"]); tok = token(db, a["id"], acc)
    with as_user(db, a["id"]) as cur:
        cur.execute("select price_alerts_create(%s,'XAUUSD.sc','ABOVE',2010)", (acc,))
    ingest_candles(db, tok, symbol="XAUUSD.sc", rows=bars(base=2009.0))
    with as_user(db, a["id"]) as cur:
        cur.execute("select distinct symbol from market_candles where broker_account_id = %s", (acc,)); assert cur.fetchall() == [("XAUUSD.sc",)]
        cur.execute("select symbol, active from price_alerts where broker_account_id = %s", (acc,)); assert cur.fetchall() == [("XAUUSD.sc", False)]
