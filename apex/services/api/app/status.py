"""Server-side twin of apps/web/lib/status.ts — the ONLY place display state is decided."""
from datetime import datetime, timezone

STALE_SEC = 15
LOST_SEC = 60


def derive_display_state(reported: str | None, received_at: str | datetime | None, broker_connected: bool | None,
                         now: datetime | None = None) -> str:
    if not reported or not received_at:
        return "UNKNOWN"
    ts = received_at if isinstance(received_at, datetime) else datetime.fromisoformat(str(received_at).replace("Z", "+00:00"))
    now = now or datetime.now(timezone.utc)
    age = (now - ts).total_seconds()
    if age < -5:
        return "UNKNOWN"
    if age > LOST_SEC:
        return "DISCONNECTED"
    if age > STALE_SEC:
        return "UNKNOWN"
    if broker_connected is False:
        return "DISCONNECTED"
    if broker_connected is None and reported == "RUNNING":
        return "UNKNOWN"
    return reported


def freshness(received_at: str | None, now: datetime | None = None) -> str:
    if not received_at:
        return "none"
    ts = datetime.fromisoformat(str(received_at).replace("Z", "+00:00"))
    age = ((now or datetime.now(timezone.utc)) - ts).total_seconds()
    return "lost" if age > LOST_SEC else "stale" if age > STALE_SEC else "fresh"
