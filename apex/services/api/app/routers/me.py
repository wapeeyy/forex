from uuid import UUID

from fastapi import APIRouter, Depends, Query

from ..auth import CurrentUser, current_user, ok, page_params, require_active
from ..errors import ApiError
from ..schemas import ProfileUpdate

router = APIRouter(prefix="/api/v1", tags=["me"])

PROFILE_COLS = "id,full_name,display_name,avatar_url,phone_number,country,timezone,account_status,email_verified_at,created_at,updated_at"


@router.get("/users/me")
async def me(user: CurrentUser = Depends(current_user)):
    return ok({"id": user.id, "email": user.email, "roles": sorted(user.roles), "account_status": user.account_status})


@router.get("/users/me/roles")
async def my_roles(user: CurrentUser = Depends(current_user)):
    return ok(sorted(user.roles))


@router.get("/profile")
async def get_profile(user: CurrentUser = Depends(current_user)):
    return ok(await user.db.one("profiles", {"select": PROFILE_COLS, "id": f"eq.{user.id}"}))


@router.patch("/profile")
async def update_profile(body: ProfileUpdate, user: CurrentUser = Depends(require_active)):   # SUSPENDED = read-only
    patch = body.model_dump(exclude_unset=True)
    if not patch:
        raise ApiError(422, "validation_error", "No fields to update")
    return ok(await user.db.update("profiles", {"id": f"eq.{user.id}", "select": PROFILE_COLS}, patch))


@router.get("/subscriptions/me")
async def my_subscriptions(user: CurrentUser = Depends(current_user)):
    rows, _ = await user.db.select("subscriptions", {
        "select": "id,plan_name,status,starts_at,expires_at,created_at", "user_id": f"eq.{user.id}", "order": "created_at.desc"})
    return ok(rows)


@router.get("/notifications")
async def notifications(user: CurrentUser = Depends(current_user), unread_only: bool = False,
                        limit: int = Query(20, ge=1, le=100), offset: int = Query(0, ge=0)):
    limit, offset = page_params(limit, offset)
    params = {"select": "id,title,message,notification_type,is_read,read_at,created_at", "user_id": f"eq.{user.id}",
              "order": "created_at.desc", "limit": limit, "offset": offset}
    if unread_only:
        params["is_read"] = "eq.false"
    rows, total = await user.db.select("notifications", params, count=True)
    return ok(rows, total=total, limit=limit, offset=offset)


@router.patch("/notifications/{notification_id}/read")
async def mark_read(notification_id: UUID, user: CurrentUser = Depends(current_user)):
    row = await user.db.update("notifications", {"id": f"eq.{notification_id}", "user_id": f"eq.{user.id}",
                                                 "select": "id,is_read,read_at"}, {"is_read": True})
    return ok(row)
