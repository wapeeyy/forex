"""Machine endpoint for the APEX Bridge (MT5). READ-ONLY telemetry: heartbeat + account snapshot.

Auth: `Authorization: Agent <token>` — per broker account, stored hashed (SHA-256) in bridge_tokens.
Replay protection: monotonic `seq` per account (DB) + `sent_at` within ±APEX_BRIDGE_MAX_CLOCK_SKEW_SEC.
This endpoint cannot create or deliver commands and never touches positions.
"""
import hashlib
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Header, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator

from ..config import get_settings
from ..errors import ApiError
from ..ratelimit import MinInterval
from ..supabase import Rest

router = APIRouter(prefix="/v1/agent", tags=["agent"])
_limiter: MinInterval | None = None


class _M(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False, str_strip_whitespace=True)


class Terminal(_M):
    connected: bool
    broker_connected: bool
    trade_allowed: bool | None = None
    build: int | None = Field(default=None, ge=0, le=100_000)


Money = Field(ge=-1e12, le=1e12)


class Account(_M):
    login: str = Field(pattern=r"^[0-9]{4,16}$")
    server: str = Field(pattern=r"^[A-Za-z0-9 ._()-]{2,80}$")
    currency: str = Field(pattern=r"^[A-Z]{3}$")
    leverage: int | None = Field(default=None, ge=1, le=10_000)
    balance: float = Money
    equity: float = Money
    margin: float = Field(ge=0, le=1e12)
    free_margin: float = Money
    margin_level: float | None = Field(default=None, ge=0, le=1e9)
    day_pl: float | None = Money


class Ea(_M):
    state: Literal["RUNNING", "PAUSED", "STOPPED", "ERROR"] | None = None


class PositionIn(_M):
    ticket: str = Field(pattern=r"^[0-9A-Za-z-]{1,30}$")
    symbol: str = Field(pattern=r"^[A-Za-z0-9._#-]{1,30}$")
    type: Literal["BUY", "SELL"]
    volume: float = Field(gt=0, le=10_000)
    price_open: float = Field(gt=0, le=1e9)
    price_current: float | None = Field(default=None, gt=0, le=1e9)
    sl: float | None = Field(default=None, ge=0, le=1e9)
    tp: float | None = Field(default=None, ge=0, le=1e9)
    profit: float = Money
    magic: int | None = Field(default=None, ge=0, le=2**63 - 1)
    time: datetime | None = None


class Heartbeat(_M):
    schema_version: Literal[1]
    source: Literal["bridge", "simulator"]
    bridge_version: str | None = Field(default=None, max_length=20)
    seq: int = Field(gt=0, le=2**62)
    sent_at: datetime
    terminal_time: datetime | None = None
    terminal: Terminal
    account: Account
    ea: Ea = Ea()
    positions: list[PositionIn] = Field(default_factory=list, max_length=500)

    @field_validator("sent_at", "terminal_time")
    @classmethod
    def _tz(cls, v):
        if v is not None and v.tzinfo is None:
            raise ValueError("timestamp must include a timezone (use UTC, e.g. 2026-12-02T10:00:00Z)")
        return v


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _token_from(auth: str | None) -> str:
    if not auth or not auth.startswith("Agent "):
        raise ApiError(401, "unauthorized", "Agent token required")
    tok = auth[6:].strip()
    if not (tok.startswith("apxb_") and 20 <= len(tok) <= 100):
        raise ApiError(401, "unauthorized", "Invalid agent token")
    return tok


async def _log(db: Rest, account: str | None, prefix: str, code: str, msg: str, ip: str | None):
    try:
        await db.rpc("bridge_log_error", {"_account": account, "_prefix": prefix, "_code": code, "_message": msg, "_ip": ip})
    except ApiError:
        pass   # logging must never turn a rejection into a 5xx


@router.post("/heartbeat")
async def heartbeat(body: Heartbeat, request: Request, authorization: str | None = Header(default=None)):
    global _limiter
    s = get_settings()
    token = _token_from(authorization)
    prefix = token[:12]
    ip = request.client.host if request.client else None
    _limiter = _limiter or MinInterval(s.bridge_min_interval_ms)
    if not _limiter.allow(prefix):
        raise ApiError(429, "rate_limited", "Heartbeats are too frequent")
    db = Rest.service()

    skew = abs((datetime.now(timezone.utc) - body.sent_at).total_seconds())
    if skew > s.bridge_max_clock_skew_sec:
        await _log(db, None, prefix, "clock_skew", f"sent_at differs from server time by {int(skew)} s", ip)
        raise ApiError(422, "clock_skew", "Terminal clock differs from server time — heartbeat rejected")

    payload = body.model_dump(mode="json")
    payload["positions"] = [
        {"ticket": p["ticket"], "symbol": p["symbol"], "side": p["type"], "volume": p["volume"], "openPrice": p["price_open"],
         "currentPrice": p["price_current"], "sl": p["sl"] or None, "tp": p["tp"] or None, "profit": p["profit"],
         "magic": p["magic"], "openedAt": p["time"]} for p in payload["positions"]]
    res = await db.rpc("bridge_ingest", {"_token_hash": _hash(token), "_p": payload})
    if not res.get("ok"):
        code = res.get("code", "rejected")
        await _log(db, res.get("account_id"), prefix, code, "heartbeat rejected", ip)
        status = {"invalid_token": 401, "account_disabled": 403, "account_mismatch": 403, "stale_sequence": 409}.get(code, 400)
        raise ApiError(status, code, {
            "invalid_token": "Invalid or revoked agent token",
            "account_disabled": "Account disabled",
            "account_mismatch": "This token belongs to a different MT5 login/server",
            "stale_sequence": "Sequence number already received (replay or restart without persisted seq)",
        }.get(code, "Heartbeat rejected"))
    return {"data": {"ok": True, "server_time": datetime.now(timezone.utc).isoformat(), "next_heartbeat_sec": 5}}
