"""Helpers for reading auth emails captured by Mailpit (local stack only)."""
import re
import time
from urllib.parse import parse_qs, urlparse

import httpx

from conftest import MAILPIT


def latest_link(email: str, subject_contains: str, timeout: float = 10.0) -> str:
    deadline = time.time() + timeout
    with httpx.Client(base_url=MAILPIT, timeout=5) as c:
        while time.time() < deadline:
            msgs = c.get("/api/v1/search", params={"query": f'to:"{email}"'}).json().get("messages", [])
            for m in msgs:
                if subject_contains.lower() in m["Subject"].lower():
                    html = c.get(f"/api/v1/message/{m['ID']}").json()["HTML"]
                    return re.search(r'href="([^"]+)"', html).group(1).replace("&amp;", "&")
            time.sleep(0.3)
    raise AssertionError(f"no '{subject_contains}' email for {email}")


def count(email: str) -> int:
    with httpx.Client(base_url=MAILPIT, timeout=5) as c:
        return c.get("/api/v1/search", params={"query": f'to:"{email}"'}).json().get("messages_count", 0)


def token_hash(link: str) -> tuple[str, str]:
    q = parse_qs(urlparse(link).query)
    return q["token_hash"][0], q["type"][0]
