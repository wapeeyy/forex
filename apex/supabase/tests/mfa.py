"""TOTP helpers for tests: enrol + verify a TOTP factor through the real GoTrue API → aal2 session."""
import base64
import hashlib
import hmac
import struct
import time

import httpx


def totp(secret_b32: str, at: float | None = None, step: int = 30, digits: int = 6) -> str:
    key = base64.b32decode(secret_b32.upper() + "=" * (-len(secret_b32) % 8))
    msg = struct.pack(">Q", int((at or time.time()) // step))
    h = hmac.new(key, msg, hashlib.sha1).digest()
    o = h[-1] & 0x0F
    return str((struct.unpack(">I", h[o:o + 4])[0] & 0x7FFFFFFF) % 10 ** digits).zfill(digits)


def upgrade_to_aal2(base_url: str, anon_key: str, access_token: str) -> tuple[str, str]:
    """Enrol a TOTP factor for this session's user and verify it. Returns (aal2 access token, secret)."""
    h = {"apikey": anon_key, "Authorization": f"Bearer {access_token}"}
    with httpx.Client(base_url=base_url, headers=h, timeout=10) as c:
        f = c.post("/auth/v1/factors", json={"factor_type": "totp", "friendly_name": f"test-{time.time_ns()}"})
        f.raise_for_status()
        fid, secret = f.json()["id"], f.json()["totp"]["secret"]
        ch = c.post(f"/auth/v1/factors/{fid}/challenge", json={})
        ch.raise_for_status()
        v = c.post(f"/auth/v1/factors/{fid}/verify", json={"challenge_id": ch.json()["id"], "code": totp(secret)})
        v.raise_for_status()
        return v.json()["access_token"], secret
