"""Rate limits: shared (Upstash) or per instance; agent endpoints limited per token prefix and per IP for bad tokens."""
import asyncio

import app.main as main
from app.ratelimit import SharedWindow


def test_shared_window_local_fallback():
    w = SharedWindow("t", 3, 60)
    assert [asyncio.run(w.allow("k")) for _ in range(5)] == [True, True, True, False, False]
    assert asyncio.run(w.allow("other"))


def test_shared_window_falls_back_when_upstash_unreachable(monkeypatch):
    from app.config import get_settings
    s = get_settings()
    monkeypatch.setattr(s, "upstash_redis_rest_url", "http://127.0.0.1:9")    # nothing listens → error → local
    monkeypatch.setattr(s, "upstash_redis_rest_token", "dummy")
    w = SharedWindow("t2", 2, 60)
    assert [asyncio.run(w.allow("k")) for _ in range(3)] == [True, True, False]


def test_agent_endpoints_rate_limited(client, monkeypatch):
    monkeypatch.setattr(main, "_agent_bad_ip", SharedWindow("bad", 3, 60))
    codes = [client.get("/v1/agent/commands").status_code for _ in range(5)]
    assert codes[:3] == [401, 401, 401] and codes[3:] == [429, 429]
    monkeypatch.setattr(main, "_agent_limit", SharedWindow("ag", 2, 60))
    h = {"Authorization": "Agent apxb_" + "f" * 64}
    codes = [client.get("/v1/agent/risk-limits", headers=h).status_code for _ in range(4)]
    assert codes[2:] == [429, 429]


def test_api_rate_limited(client, monkeypatch):
    monkeypatch.setattr(main, "_api_limit", SharedWindow("api", 2, 60))
    codes = [client.get("/api/v1/users/me").status_code for _ in range(4)]
    assert codes[2:] == [429, 429]
