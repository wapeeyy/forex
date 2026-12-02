"""Thin PostgREST client that always forwards the caller's JWT (RLS enforced by Postgres)."""
from typing import Any

import httpx

from .config import get_settings
from .errors import ApiError

# Postgres SQLSTATE → HTTP
_PG = {
    "42501": (403, "forbidden", "You do not have permission to perform this action"),
    "23505": (409, "conflict", "A record with these details already exists"),
    "23514": (422, "constraint_violation", "A value is outside the permitted range"),
    "23503": (422, "invalid_reference", "Referenced record does not exist"),
    "22P02": (422, "invalid_value", "Invalid value"),
    "22023": (422, "invalid_value", "Invalid value"),
    "P0002": (404, "not_found", "Not found"),
    "PGRST116": (404, "not_found", "Not found"),
    "54000": (429, "too_many_open_commands", "Too many open commands for this account"),
}

_client: httpx.AsyncClient | None = None


async def open_client() -> None:
    global _client
    s = get_settings()
    _client = httpx.AsyncClient(base_url=f"{s.supabase_url.rstrip('/')}/rest/v1", timeout=10)


async def close_client() -> None:
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None


def client() -> httpx.AsyncClient:
    if _client is None:
        raise ApiError(503, "upstream_unavailable", "Database client not initialised")
    return _client


class Rest:
    def __init__(self, token: str, apikey: str | None = None):
        s = get_settings()
        self.h = {"apikey": apikey or s.supabase_anon_key, "Authorization": f"Bearer {token}", "Content-Type": "application/json"}

    @classmethod
    def service(cls) -> "Rest":
        """Service-role client. ONLY for machine endpoints that authenticate callers themselves."""
        key = get_settings().supabase_service_role_key
        if not key:
            raise ApiError(503, "not_configured", "Service is not configured")
        return cls(key, apikey=key)

    async def _req(self, method: str, path: str, *, params=None, json=None, prefer: str | None = None, count=False):
        headers = dict(self.h)
        prefs = [p for p in [prefer, "count=exact" if count else None] if p]
        if prefs:
            headers["Prefer"] = ",".join(prefs)
        try:
            r = await client().request(method, path, params=params, json=json, headers=headers)
        except httpx.HTTPError as e:
            raise ApiError(503, "upstream_unavailable", "Database service unavailable") from e
        if r.status_code >= 400:
            try:
                body = r.json()
            except ValueError:
                body = {}
            code = body.get("code", "")
            if r.status_code == 401:
                raise ApiError(401, "unauthorized", "Session expired or invalid")
            status, ecode, msg = _PG.get(code, (502 if r.status_code >= 500 else 400, "bad_request", "Request rejected"))
            if code in ("42501", "P0002") and body.get("message"):
                msg = body["message"]
            raise ApiError(status, ecode, msg)
        total = None
        if count and "content-range" in r.headers:
            tail = r.headers["content-range"].split("/")[-1]
            total = int(tail) if tail.isdigit() else None
        data: Any = r.json() if r.content else None
        return data, total

    async def select(self, table: str, params: dict, count=False):
        return await self._req("GET", f"/{table}", params=params, count=count)

    async def one(self, table: str, params: dict) -> dict:
        rows, _ = await self.select(table, params)
        if not rows:
            raise ApiError(404, "not_found", "Not found")
        return rows[0]

    async def insert(self, table: str, row: dict) -> dict:
        rows, _ = await self._req("POST", f"/{table}", json=row, prefer="return=representation")
        return rows[0]

    async def update(self, table: str, params: dict, patch: dict) -> dict:
        rows, _ = await self._req("PATCH", f"/{table}", params=params, json=patch, prefer="return=representation")
        if not rows:
            raise ApiError(404, "not_found", "Not found")
        return rows[0]

    async def delete(self, table: str, params: dict) -> None:
        rows, _ = await self._req("DELETE", f"/{table}", params=params, prefer="return=representation")
        if not rows:
            raise ApiError(404, "not_found", "Not found")

    async def rpc(self, fn: str, args: dict):
        data, _ = await self._req("POST", f"/rpc/{fn}", json=args)
        return data
