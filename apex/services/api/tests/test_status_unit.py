from datetime import datetime, timedelta, timezone

from app.status import derive_display_state, freshness

NOW = datetime(2026, 12, 2, 10, 0, tzinfo=timezone.utc)
ago = lambda s: (NOW - timedelta(seconds=s)).isoformat()


def test_rules_match_web_twin():
    assert derive_display_state("RUNNING", ago(2), True, NOW) == "RUNNING"
    assert derive_display_state("RUNNING", ago(20), True, NOW) == "UNKNOWN"
    assert derive_display_state("RUNNING", ago(120), True, NOW) == "DISCONNECTED"
    assert derive_display_state("RUNNING", ago(2), False, NOW) == "DISCONNECTED"
    assert derive_display_state("RUNNING", ago(2), None, NOW) == "UNKNOWN"
    assert derive_display_state(None, ago(2), True, NOW) == "UNKNOWN"
    assert derive_display_state("RUNNING", (NOW + timedelta(minutes=5)).isoformat(), True, NOW) == "UNKNOWN"
    assert derive_display_state("PAUSED", ago(2), True, NOW) == "PAUSED"
    assert freshness(None, NOW) == "none" and freshness(ago(16), NOW) == "stale" and freshness(ago(61), NOW) == "lost"
