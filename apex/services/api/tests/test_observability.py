from app.config import Settings
from app.observability import init_sentry, scrub


def test_sentry_off_without_dsn():
    assert init_sentry(Settings(sentry_dsn="")) is False


def test_scrub_removes_secrets_and_pii():
    e = scrub({
        "request": {"url": "https://api/v1/x?token=abc", "headers": {"Authorization": "Bearer t"}, "cookies": {"a": "b"},
                    "data": {"password": "p"}, "query_string": "token=abc"},
        "user": {"id": "u1", "email": "a@b.c", "ip_address": "1.2.3.4"},
        "breadcrumbs": {"values": [{"data": {"Authorization": "Bearer z", "status": 200}}]},
    })
    assert e["request"] == {"url": "https://api/v1/x"}
    assert e["user"] == {"id": "u1"}
    assert e["breadcrumbs"]["values"][0]["data"] == {"Authorization": "[scrubbed]", "status": 200}
