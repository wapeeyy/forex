"""Machine endpoint for the APEX Bridge (MT5). READ-ONLY telemetry: heartbeat + account snapshot.

Auth: `Authorization: Agent <token>` — per broker account, stored hashed (SHA-256) in bridge_tokens.
Replay protection: monotonic `seq` per account (DB) + `sent_at` within ±APEX_BRIDGE_MAX_CLOCK_SKEW_SEC.
This endpoint cannot create or deliver commands and never touches positions.
"""
import hashlib
from datetime import datetime, timezone
from typing import Literal

from uuid import UUID

from fastapi import APIRouter, Header, Query, Request
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator

from ..config import get_settings
from ..errors import ApiError
from ..ratelimit import MinInterval
from ..supabase import Rest

router = APIRouter(prefix="/v1/agent", tags=["agent"])
TRADE_TYPES = {"OPEN_MARKET", "CLOSE_POSITION", "MODIFY_SLTP"}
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
    hook_active: bool | None = None        # optional strategy-EA hook reports in (Phase 6)
    entries_allowed: bool | None = None    # entry flag as read back from the terminal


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
    risk = await _run_risk_engine(db, res["account_id"], prefix, ip)
    return {"data": {"ok": True, "server_time": datetime.now(timezone.utc).isoformat(), "next_heartbeat_sec": 5, "risk_decision": risk}}


async def _run_risk_engine(db: Rest, account_id: str, prefix: str, ip: str | None) -> str | None:
    """Evaluate after every accepted heartbeat. A risk-engine failure never rejects telemetry."""
    from ..risk import evaluate
    try:
        snap, _ = await db.select("account_state", {"select": "*", "broker_account_id": f"eq.{account_id}"})
        prof, _ = await db.select("risk_profiles", {"select": "risk_settings,admin_limits", "broker_account_id": f"eq.{account_id}"})
        if not prof:
            return None
        r = evaluate(snap[0] if snap else None, prof[0]["risk_settings"], prof[0]["admin_limits"])
        await db.rpc("record_risk_evaluation", {"_account": account_id, "_decision": r["decision"], "_reasons": r["reasons"],
                                                "_checks": r["checks"], "_data_at": snap[0]["received_at"] if snap else None})
        return r["decision"]
    except ApiError as e:
        await _log(db, account_id, prefix, "risk_engine_error", e.message, ip)
        return None


# ---------------------------------------------------------------------------------------------
# Phase 6 — command delivery + acknowledgement. Delivery never changes state; only acks do.
# ---------------------------------------------------------------------------------------------
_AGENT_ERR = {"invalid_token": (401, "Invalid or revoked agent token"), "account_disabled": (403, "Account disabled"),
              "not_found": (404, "Command not found for this account"), "already_final": (409, "Command already finished"),
              "expired": (409, "Command expired — do not execute"), "invalid_transition": (409, "Invalid state transition"),
              "confirmation_requires_state": (422, "CONFIRMED requires the terminal-reported state"),
              "ea_ack_required": (409, "CONFIRMED requires the strategy EA acknowledgement (ea_ack=<seq>)"),
              "bad_payload": (422, "Too many bars or malformed payload"),
              "trade_result_required": (409, "CONFIRMED for a trade requires the terminal result (order=<ticket>)")}


def _agent_fail(res: dict):
    code = res.get("code", "rejected")
    status, msg = _AGENT_ERR.get(code, (400, "Rejected"))
    raise ApiError(status, code, msg)


@router.get("/commands")
async def poll_commands(request: Request, after_seq: int = Query(0, ge=0, le=2**62), format: Literal["json", "lines"] = "json",
                        authorization: str | None = Header(default=None)):
    token = _token_from(authorization)
    db = Rest.service()
    res = await db.rpc("bridge_poll_commands", {"_token_hash": _hash(token), "_after_seq": after_seq})
    if not res.get("ok"):
        await _log(db, None, token[:12], res.get("code", "poll_rejected"), "command poll rejected", request.client.host if request.client else None)
        _agent_fail(res)
    cmds = res["commands"]
    if format == "lines":   # MQL5: CMD|id|seq|type|expires_epoch|symbol|side|volume|sl|tp|ticket (trade fields empty for EA commands)
        def line(c: dict) -> str:
            p = c.get("params") or {}
            f = [p.get(k, "") for k in ("symbol", "side", "volume", "sl", "tp", "ticket")] if c["type"] in TRADE_TYPES else [""] * 6
            return "|".join(["CMD", str(c["id"]), str(c["seq"]), c["type"], str(c["expires_epoch"]), *map(str, f)]) + "\n"
        return PlainTextResponse("".join(line(c) for c in cmds))
    return {"data": cmds, "meta": {"server_time": datetime.now(timezone.utc).isoformat()}}


class Ack(_M):
    status: Literal["ACKNOWLEDGED", "EXECUTING", "CONFIRMED", "FAILED"]
    message: str | None = Field(default=None, max_length=500)
    confirmed_state: str | None = Field(default=None, max_length=120)
    error_code: str | None = Field(default=None, pattern=r"^[a-z0-9_]{1,60}$")


@router.post("/commands/{command_id}/ack")
async def ack_command(command_id: UUID, body: Ack, authorization: str | None = Header(default=None)):
    token = _token_from(authorization)
    res = await Rest.service().rpc("bridge_ack_command", {
        "_token_hash": _hash(token), "_id": str(command_id), "_status": body.status, "_message": body.message,
        "_confirmed_state": body.confirmed_state, "_error_code": body.error_code})
    if not res.get("ok"):
        _agent_fail(res)
    return {"data": res}


@router.get("/risk-limits")
async def risk_limits(format: Literal["json", "lines"] = "json", authorization: str | None = Header(default=None)):
    """Effective local ceilings for the terminal hook (enforced even when the cloud is unreachable)."""
    token = _token_from(authorization)
    db = Rest.service()
    acc = await db.rpc("bridge_account_for_token", {"_token_hash": _hash(token)})   # auth only, no side effects
    if not acc.get("ok"):
        _agent_fail(acc)
    limits = await db.rpc("effective_risk_limits", {"_account": acc["account_id"]}) or {}
    if format == "lines":
        return PlainTextResponse("".join(f"RISK|{k}|{v}\n" for k, v in sorted(limits.items())))
    return {"data": limits}


@router.get("/license")
async def ea_license(ea: str = Query(pattern=r"^[A-Z0-9_]{3,40}$"), format: Literal["json", "lines"] = "json",
                     authorization: str | None = Header(default=None)):
    """Server-side EA entitlement for the bridge token's account (flag `ea_licensing`, default OFF → always allowed)."""
    token = _token_from(authorization)
    res = await Rest.service().rpc("bridge_ea_license", {"_token_hash": _hash(token), "_ea_id": ea})
    if not res.get("ok"):
        _agent_fail(res)
    if format == "lines":   # LIC|<ea>|<1/0>|<enforced 1/0>|<valid_until epoch>|<reason>
        vu = int(datetime.fromisoformat(res["valid_until"]).timestamp()) if res.get("valid_until") else 0
        return PlainTextResponse(f"LIC|{ea}|{int(bool(res['allowed']))}|{int(bool(res['enforced']))}|{vu}|{res.get('reason') or ''}\n")
    return {"data": {k: res.get(k) for k in ("allowed", "enforced", "reason", "valid_until")}}



class Bar(_M):
    t: int = Field(ge=946_684_800, le=4_102_444_800)      # bar open time, epoch seconds (UTC)
    o: float = Field(gt=0, le=1e9)
    h: float = Field(gt=0, le=1e9)
    l: float = Field(gt=0, le=1e9)
    c: float = Field(gt=0, le=1e9)
    v: int = Field(default=0, ge=0, le=10**12)


class Candles(_M):
    symbol: str = Field(pattern=r"^[A-Za-z0-9._#+-]{1,32}$")
    timeframe: Literal["M5", "M15", "H1", "H4"]
    bars: list[Bar] = Field(min_length=1, max_length=500)


@router.post("/candles")
async def candles(body: Candles, request: Request, authorization: str | None = Header(default=None)):
    """INDICATOR market data from the customer's own terminal. Data only — cannot touch orders or positions."""
    token = _token_from(authorization)
    bad = next((b for b in body.bars if not (b.l <= min(b.o, b.c) and max(b.o, b.c) <= b.h)), None)
    if bad:
        raise ApiError(422, "bad_bar", f"Bar {bad.t}: open/close must lie between low and high")
    db = Rest.service()
    res = await db.rpc("bridge_ingest_candles", {"_token_hash": _hash(token), "_symbol": body.symbol,
                                                 "_timeframe": body.timeframe, "_bars": [b.model_dump() for b in body.bars]})
    if not res.get("ok"):
        ip = request.client.host if request.client else None
        await _log(db, None, token[:12], res.get("code", "rejected"), "candles rejected", ip)
        _agent_fail(res)
    return {"data": {"ok": True, "stored": res.get("stored", 0)}}
