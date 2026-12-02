"""Authentication + authorization dependencies.

Identity comes ONLY from a verified Supabase JWT (signature, expiry, audience).
Roles and account status are read from the database on every request — never
from the browser and never from unverified token claims.
"""
from dataclasses import dataclass, field
from typing import Iterable

import jwt
from fastapi import Depends, Header

from .config import get_settings
from .errors import ApiError
from .supabase import Rest

_jwks: jwt.PyJWKClient | None = None


def _jwks_client() -> jwt.PyJWKClient:
    global _jwks
    if _jwks is None:
        s = get_settings()
        _jwks = jwt.PyJWKClient(f"{s.supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json", cache_keys=True)
    return _jwks


def verify_token(token: str) -> dict:
    s = get_settings()
    try:
        header = jwt.get_unverified_header(token)
        if s.supabase_jwt_secret and header.get("alg") == "HS256":
            key, algs = s.supabase_jwt_secret, ["HS256"]
        elif header.get("alg") in ("ES256", "RS256"):
            key, algs = _jwks_client().get_signing_key_from_jwt(token).key, [header["alg"]]
        else:
            raise ApiError(401, "unauthorized", "Unsupported token")
        claims = jwt.decode(token, key, algorithms=algs, audience=s.jwt_audience,
                            options={"require": ["exp", "sub", "aud"]})
    except ApiError:
        raise
    except jwt.ExpiredSignatureError:
        raise ApiError(401, "session_expired", "Session expired — please sign in again")
    except Exception:
        raise ApiError(401, "unauthorized", "Invalid authentication token")
    if claims.get("role") != "authenticated":
        raise ApiError(401, "unauthorized", "Invalid authentication token")
    return claims


@dataclass
class CurrentUser:
    id: str
    email: str | None
    token: str
    roles: set[str] = field(default_factory=set)
    account_status: str = "PENDING_VERIFICATION"
    aal: str = "aal1"          # "aal2" = password + verified TOTP (Supabase Auth MFA)

    @property
    def db(self) -> Rest:
        return Rest(self.token)

    @property
    def is_admin(self) -> bool:
        return bool(self.roles & {"admin", "owner"}) and self.aal == "aal2"


async def current_user(authorization: str | None = Header(default=None)) -> CurrentUser:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise ApiError(401, "unauthorized", "Authentication required")
    token = authorization.split(" ", 1)[1].strip()
    claims = verify_token(token)
    user = CurrentUser(id=claims["sub"], email=claims.get("email"), token=token, aal=str(claims.get("aal") or "aal1"))
    db = user.db
    roles, _ = await db.select("user_roles", {"select": "role", "user_id": f"eq.{user.id}"})
    user.roles = {r["role"] for r in roles or []}
    prof, _ = await db.select("profiles", {"select": "account_status", "id": f"eq.{user.id}"})
    if not prof:
        raise ApiError(403, "profile_missing", "Account profile not found — contact support")
    user.account_status = prof[0]["account_status"]
    if user.account_status == "DISABLED":
        raise ApiError(403, "account_disabled", "This account has been disabled")
    return user


def require_roles(*allowed: str):
    allowed_set = set(allowed)

    async def dep(user: CurrentUser = Depends(current_user)) -> CurrentUser:
        if not user.roles & allowed_set:
            raise ApiError(403, "forbidden", "You do not have access to this resource")
        # Admin power needs a two-factor session. The database enforces the same rule (is_admin() → aal2).
        if allowed_set & {"admin", "owner"} and user.aal != "aal2":
            raise ApiError(403, "mfa_required", "Two-factor authentication is required for admin access")
        return user

    return dep


async def require_active(user: CurrentUser = Depends(current_user)) -> CurrentUser:
    """For restricted functionality: verified e-mail and not suspended."""
    if user.account_status == "PENDING_VERIFICATION":
        raise ApiError(403, "email_not_verified", "Verify your e-mail address first")
    if user.account_status != "ACTIVE":
        raise ApiError(403, "account_restricted", "Your account is restricted")
    return user


def page_params(limit: int, offset: int) -> tuple[int, int]:
    return max(1, min(limit, 100)), max(0, offset)


def ok(data, **meta) -> dict:
    return {"data": data, "meta": meta} if meta else {"data": data}


def only(d: dict, keys: Iterable[str]) -> dict:
    return {k: d[k] for k in keys if k in d}
