"""Phase 9 — plans, entitlements, IB verification, MOCK payment webhooks. No real money moves anywhere."""
import hashlib
import json
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from ..auth import CurrentUser, current_user, ok, require_active, require_roles
from ..config import get_settings
from ..errors import ApiError
from ..payments_mock import verify
from ..ratelimit import Window
from ..supabase import Rest

router = APIRouter(tags=["billing"])
_webhook_limit = Window(120, 60)


class _M(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class EventData(_M):
    user_id: UUID
    plan_code: Literal["standard", "ib_partner"] | None = None
    amount_minor: int | None = Field(default=None, ge=0, le=100_000_000)
    currency: str | None = Field(default=None, pattern=r"^[A-Z]{3}$")
    provider_ref: str | None = Field(default=None, pattern=r"^[A-Za-z0-9_-]{4,120}$")


class Event(_M):
    id: str = Field(pattern=r"^[A-Za-z0-9_-]{6,120}$")
    type: str = Field(pattern=r"^[a-z_.]{3,60}$")
    data: EventData


@router.post("/v1/webhooks/{provider}")
async def webhook(provider: str, request: Request, x_apex_signature: str | None = Header(default=None)):
    s = get_settings()
    if provider != "mock" or s.payments_mode != "mock":
        raise ApiError(404, "not_found", "Not found")          # no real provider is wired
    ip = request.client.host if request.client else "?"
    if not _webhook_limit.allow(ip):
        raise ApiError(429, "rate_limited", "Too many webhook calls")
    raw = await request.body()
    if len(raw) > 64_000:
        raise ApiError(413, "too_large", "Payload too large")
    if not verify(s.mock_payment_webhook_secret, raw, x_apex_signature, s.webhook_tolerance_sec):
        raise ApiError(401, "invalid_signature", "Webhook signature invalid or expired")
    try:
        ev = Event.model_validate_json(raw)
    except ValidationError:
        raise ApiError(422, "invalid_event", "Malformed event")
    res = await Rest.service().rpc("apply_payment_event", {
        "_provider": "mock", "_event_id": ev.id, "_type": ev.type, "_data": json.loads(ev.data.model_dump_json()),
        "_sha": hashlib.sha256(raw).hexdigest()})
    # Business rejections are acknowledged (200) so the provider does not retry forever; they are recorded in payment_events.
    return {"data": res}


@router.get("/api/v1/billing/plans")
async def plans(user: CurrentUser = Depends(current_user)):
    rows, _ = await user.db.select("subscription_plans", {"select": "code,name,price_minor,currency,interval,period_days,requires_ib,features,is_available", "order": "code"})
    for r in rows:
        r["price_status"] = "set" if r["price_minor"] is not None else "owner_decision_pending"
    return ok(rows)


@router.get("/api/v1/billing/me")
async def my_billing(user: CurrentUser = Depends(current_user)):
    subs, _ = await user.db.select("subscriptions", {"select": "id,plan_name,status,starts_at,expires_at", "user_id": f"eq.{user.id}", "order": "created_at.desc"})
    tx, _ = await user.db.select("billing_transactions", {"select": "plan_code,amount_minor,currency,status,occurred_at,provider", "user_id": f"eq.{user.id}", "order": "occurred_at.desc", "limit": 20})
    ib, _ = await user.db.select("ib_verifications", {"select": "id,broker_name,status,submitted_at,reviewed_at,review_note", "user_id": f"eq.{user.id}", "order": "submitted_at.desc"})
    ent = {f: await user.db.rpc("has_feature", {"_user": user.id, "_feature": f}) for f in ("bridge", "ea_commands")}
    return ok({"subscriptions": subs, "transactions": tx, "ib": ib, "entitlements": ent})


class IbIn(_M):
    broker_name: str = Field(min_length=2, max_length=60)
    account_number_reference: str = Field(pattern=r"^[0-9]{4,16}$")


@router.post("/api/v1/billing/ib-verification", status_code=201)
async def submit_ib(body: IbIn, user: CurrentUser = Depends(require_active)):
    row = await user.db.rpc("submit_ib_verification", {"_broker": body.broker_name, "_account": body.account_number_reference})
    return ok({"id": row["id"], "status": row["status"]})


class ReviewIn(_M):
    approve: bool
    note: str | None = Field(default=None, max_length=300)


@router.post("/api/v1/admin/ib-verifications/{ib_id}/review")
async def review_ib(ib_id: UUID, body: ReviewIn, user: CurrentUser = Depends(require_roles("admin", "owner"))):
    await user.db.rpc("admin_review_ib", {"_id": str(ib_id), "_approve": body.approve, "_note": body.note})
    return ok({"id": str(ib_id), "status": "VERIFIED" if body.approve else "REJECTED"})
