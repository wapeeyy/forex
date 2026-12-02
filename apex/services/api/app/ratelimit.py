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
