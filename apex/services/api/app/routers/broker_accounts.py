"""Broker account METADATA. No credentials are accepted or stored (schemas forbid extra fields)."""
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response

from ..auth import CurrentUser, current_user, ok, page_params, require_active
from ..errors import ApiError
from ..schemas import BrokerAccountCreate, BrokerAccountUpdate
from ..status import derive_display_state, freshness

router = APIRouter(prefix="/api/v1/broker-accounts", tags=["broker-accounts"])
COLS = "id,broker_name,account_label,account_number_reference,account_type,server_name,platform,connection_status,last_connection_at,created_at,updated_at"


@router.get("")
async def list_accounts(user: CurrentUser = Depends(current_user), limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0)):
    limit, offset = page_params(limit, offset)
    rows, total = await user.db.select("broker_accounts", {"select": COLS, "user_id": f"eq.{user.id}",
                                                           "order": "created_at.asc", "limit": limit, "offset": offset}, count=True)
    return ok(rows, total=total, limit=limit, offset=offset)


@router.post("", status_code=201)
async def create_account(body: BrokerAccountCreate, user: CurrentUser = Depends(require_active)):
    row = await user.db.insert("broker_accounts", {**body.model_dump(), "user_id": user.id})   # owner = verified token subject
    return ok({k: row[k] for k in COLS.split(",")})


@router.get("/{account_id}")
async def get_account(account_id: UUID, user: CurrentUser = Depends(current_user)):
    # user_id filter is explicit even for admins: this endpoint is "my accounts" only.
    return ok(await user.db.one("broker_accounts", {"select": COLS, "id": f"eq.{account_id}", "user_id": f"eq.{user.id}"}))


@router.patch("/{account_id}")
async def update_account(account_id: UUID, body: BrokerAccountUpdate, user: CurrentUser = Depends(require_active)):
    patch = body.model_dump(exclude_unset=True)
    if not patch:
        raise ApiError(422, "validation_error", "No fields to update")
    return ok(await user.db.update("broker_accounts", {"id": f"eq.{account_id}", "user_id": f"eq.{user.id}", "select": COLS}, patch))


@router.delete("/{account_id}", status_code=204)
async def delete_account(account_id: UUID, user: CurrentUser = Depends(require_active)):   # SUSPENDED = read-only
    await user.db.delete("broker_accounts", {"id": f"eq.{account_id}", "user_id": f"eq.{user.id}"})
    return Response(status_code=204)


@router.get("/{account_id}/state")
async def account_state(account_id: UUID, user: CurrentUser = Depends(current_user)):
    """Latest bridge snapshot + server-derived display state. `snapshot` is null if nothing was ever received."""
    await user.db.one("broker_accounts", {"select": "id", "id": f"eq.{account_id}", "user_id": f"eq.{user.id}"})
    rows, _ = await user.db.select("account_state", {"select": "*", "broker_account_id": f"eq.{account_id}"})
    snap = rows[0] if rows else None
    return ok({
        "snapshot": snap,
        "display_state": derive_display_state(snap and snap["ea_state"], snap and snap["received_at"], snap and snap["broker_connected"]),
        "freshness": freshness(snap and snap["received_at"]),
    })
