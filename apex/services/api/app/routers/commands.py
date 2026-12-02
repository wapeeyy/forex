"""Customer EA commands. A 2xx here means REQUESTED (PENDING) — never that the EA did anything.
Only the terminal's acknowledgement moves a command to CONFIRMED."""
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query
from pydantic import BaseModel, ConfigDict, Field

from ..auth import CurrentUser, current_user, ok, page_params, require_active
from ..errors import ApiError

router = APIRouter(prefix="/api/v1/broker-accounts/{account_id}/commands", tags=["commands"])
COLS = "id,seq,type,status,requested_by,params,requested_at,expires_at,acknowledged_at,executing_at,completed_at,confirmed_state,result_message,error_code,delivered_count"


class CommandIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: Literal["START", "PAUSE", "RESUME", "SAFE_STOP", "CLOSE_ALL"]
    confirm_text: str | None = Field(default=None, max_length=40)
    ttl_sec: int = Field(default=60, ge=15, le=300)


@router.post("", status_code=202)
async def request_command(account_id: UUID, body: CommandIn, user: CurrentUser = Depends(require_active),
                          idempotency_key: str | None = Header(default=None, alias="Idempotency-Key")):
    if not idempotency_key or not (8 <= len(idempotency_key) <= 80):
        raise ApiError(422, "idempotency_key_required", "Send a unique Idempotency-Key header (8–80 chars) per command")
    row = await user.db.rpc("request_ea_command", {"_account": str(account_id), "_type": body.type, "_idempotency_key": idempotency_key,
                                                   "_confirm": body.confirm_text, "_ttl_sec": body.ttl_sec})
    return ok({k: row.get(k) for k in COLS.split(",")})


@router.get("")
async def list_commands(account_id: UUID, user: CurrentUser = Depends(current_user),
                        limit: int = Query(20, ge=1, le=100), offset: int = Query(0, ge=0)):
    await user.db.one("broker_accounts", {"select": "id", "id": f"eq.{account_id}", "user_id": f"eq.{user.id}"})
    limit, offset = page_params(limit, offset)
    rows, total = await user.db.select("ea_commands", {"select": COLS, "broker_account_id": f"eq.{account_id}",
                                                       "order": "seq.desc", "limit": limit, "offset": offset}, count=True)
    return ok(rows, total=total, limit=limit, offset=offset)
