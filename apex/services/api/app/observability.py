"""Sentry error monitoring for the API. OFF unless APEX_SENTRY_DSN is set.
Privacy: no default PII; headers, cookies, bodies and query strings are removed; tokens never leave the server."""
import re

from .config import Settings

_SECRET = re.compile(r"token|password|secret|authorization|cookie|apikey|api_key|key", re.I)


def scrub(event: dict, _hint: dict | None = None) -> dict:
    req = event.get("request")
    if isinstance(req, dict):
        for k in ("headers", "cookies", "data", "query_string", "env"):
            req.pop(k, None)
        if isinstance(req.get("url"), str):
            req["url"] = req["url"].split("?")[0]
    user = event.get("user")
    if isinstance(user, dict):
        event["user"] = {"id": user["id"]} if user.get("id") else {}
    for crumb in (event.get("breadcrumbs") or {}).get("values", []) if isinstance(event.get("breadcrumbs"), dict) else []:
        data = crumb.get("data") or {}
        for k in list(data):
            if _SECRET.search(k):
                data[k] = "[scrubbed]"
        if isinstance(data.get("url"), str):
            data["url"] = data["url"].split("?")[0]
        data.pop("http.query", None)
    return event


def init_sentry(s: Settings) -> bool:
    if not s.sentry_dsn:
        return False
    import sentry_sdk

    sentry_sdk.init(dsn=s.sentry_dsn, environment=s.env, release=f"apex-api@{s.version}",
                    send_default_pii=False, traces_sample_rate=0.0, max_request_body_size="never",
                    include_local_variables=False,        # stack-frame locals could hold tokens
                    before_send=scrub)
    return True
