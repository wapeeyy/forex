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


def test_sentry_init_options_are_private(monkeypatch):
    import sentry_sdk
    seen = {}
    monkeypatch.setattr(sentry_sdk, "init", lambda **kw: seen.update(kw))
    assert init_sentry(Settings(sentry_dsn="https://k@o0.ingest.sentry.io/1")) is True
    assert seen["send_default_pii"] is False and seen["include_local_variables"] is False
    assert seen["max_request_body_size"] == "never" and seen["before_send"] is scrub


def test_scrub_breadcrumb_urls():
    e = scrub({"breadcrumbs": {"values": [{"data": {"url": "http://db/rest/v1/x?select=*&id=eq.1", "http.query": "a=b"}}]}})
    assert e["breadcrumbs"]["values"][0]["data"] == {"url": "http://db/rest/v1/x"}
