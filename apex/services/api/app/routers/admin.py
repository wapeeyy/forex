from uuid import UUID

from fastapi import APIRouter, Depends, Query

from ..auth import CurrentUser, ok, page_params, require_roles
from ..errors import ApiError
from ..schemas import AccountStatusChange, AdminRoleChange

router = APIRouter(prefix="/api/v1/admin", tags=["admin"])
admin_only = require_roles("admin", "owner")
owner_only = require_roles("owner")


@router.get("/users")
async def list_users(user: CurrentUser = Depends(admin_only), q: str | None = Query(None, max_length=80),
                     limit: int = Query(25, ge=1, le=100), offset: int = Query(0, ge=0)):
    limit, offset = page_params(limit, offset)
    rows = await user.db.rpc("admin_list_users", {"_search": q, "_limit": limit, "_offset": offset}) or []
    total = rows[0]["total_count"] if rows else 0
    for r in rows:
        r.pop("total_count", None)
    return ok(rows, total=total, limit=limit, offset=offset)


@router.get("/users/{user_id}")
async def get_user(user_id: UUID, user: CurrentUser = Depends(admin_only)):
    rows = await user.db.rpc("admin_get_user", {"_user": str(user_id)})
    if not rows:
        raise ApiError(404, "not_found", "User not found")
    return ok(rows[0])


@router.post("/users/{user_id}/status")
async def set_status(user_id: UUID, body: AccountStatusChange, user: CurrentUser = Depends(admin_only)):
    # Authorization is re-checked inside the database function (owner/admin hierarchy) and audited there.
    await user.db.rpc("admin_set_account_status", {"_user": str(user_id), "_status": body.status, "_reason": body.reason})
    return ok({"user_id": str(user_id), "account_status": body.status})


@router.post("/users/{user_id}/admin-role")
async def set_admin_role(user_id: UUID, body: AdminRoleChange, user: CurrentUser = Depends(owner_only)):
    await user.db.rpc("owner_set_admin", {"_user": str(user_id), "_grant": body.grant})
    return ok({"user_id": str(user_id), "admin": body.grant})


@router.get("/audit-logs")
async def audit_logs(user: CurrentUser = Depends(admin_only), limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0)):
    limit, offset = page_params(limit, offset)
    rows, total = await user.db.select("audit_logs", {"select": "*", "order": "id.desc", "limit": limit, "offset": offset}, count=True)
    return ok(rows, total=total, limit=limit, offset=offset)
