"""Minimal in-process rate limiter (per key). Fine for a single API instance;
a shared store (e.g. Redis) is required before running several instances — see docs/SECURITY-AUDIT.md."""
import threading
import time


class MinInterval:
    def __init__(self, min_interval_ms: int, max_keys: int = 50_000):
        self.gap = min_interval_ms / 1000
        self.last: dict[str, float] = {}
        self.max_keys = max_keys
        self.lock = threading.Lock()

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        with self.lock:
            if len(self.last) > self.max_keys:
                self.last.clear()
            prev = self.last.get(key)
            if prev is not None and now - prev < self.gap:
                return False
            self.last[key] = now
            return True


class Window:
    """At most `limit` events per `window_sec` per key."""
    def __init__(self, limit: int, window_sec: float):
        self.limit, self.window = limit, window_sec
        self.hits: dict[str, list[float]] = {}
        self.lock = threading.Lock()

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        with self.lock:
            q = [t for t in self.hits.get(key, []) if now - t < self.window]
            if len(q) >= self.limit:
                self.hits[key] = q
                return False
            q.append(now)
            self.hits[key] = q
            return True


class SharedWindow:
    """`limit` events per `window_sec` per key, shared across instances through Upstash Redis (REST) when
    APEX_UPSTASH_REDIS_REST_URL / APEX_UPSTASH_REDIS_REST_TOKEN are set; otherwise (or if Upstash is unreachable)
    the in-process Window is used — correct for ONE instance only (docs/SECURITY-AUDIT.md, LAUNCH-READINESS.md)."""

    def __init__(self, name: str, limit: int, window_sec: int):
        self.name, self.limit, self.window = name, limit, int(window_sec)
        self.local = Window(limit, window_sec)

    async def allow(self, key: str) -> bool:
        from .config import get_settings
        s = get_settings()
        if not (s.upstash_redis_rest_url and s.upstash_redis_rest_token):
            return self.local.allow(key)
        import httpx
        bucket = int(time.time() // self.window)
        k = f"apex:rl:{self.name}:{key}:{bucket}"
        try:
            async with httpx.AsyncClient(timeout=1.5) as c:
                r = await c.post(f"{s.upstash_redis_rest_url.rstrip('/')}/pipeline",
                                 headers={"Authorization": f"Bearer {s.upstash_redis_rest_token}"},
                                 json=[["INCR", k], ["EXPIRE", k, str(self.window * 2)]])
                r.raise_for_status()
                return int(r.json()[0]["result"]) <= self.limit
        except Exception:
            return self.local.allow(key)      # shared store down → still limit per instance
