from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field, StrictFloat, StrictInt, field_validator

from ..auth import CurrentUser, current_user, ok, require_active, require_roles
from ..errors import ApiError
from ..risk import KEYS, evaluate

router = APIRouter(tags=["risk"])
BOUNDS = {"risk_per_trade_pct": (0.01, 10), "max_daily_loss_pct": (0.1, 50), "max_drawdown_pct": (0.5, 90),
          "max_positions": (1, 500), "max_lot": (0.01, 100), "max_exposure_lots": (0.01, 1000)}


def _validate(d: dict[str, Any]) -> dict[str, float]:
    for k, v in d.items():
        if k not in BOUNDS:
            raise ValueError(f"unknown risk setting {k}")
        if isinstance(v, bool) or not isinstance(v, (int, float)):
            raise ValueError(f"{k} must be a number")
        lo, hi = BOUNDS[k]
        if not (lo <= v <= hi):
            raise ValueError(f"{k} must be between {lo} and {hi} ({KEYS[k]})")
        if k == "max_positions" and int(v) != v:
            raise ValueError("max_positions must be a whole number")
    return d


class SettingsIn(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    settings: dict[str, StrictFloat | StrictInt] = Field(max_length=len(BOUNDS))

    @field_validator("settings")
    @classmethod
    def _check(cls, v):
        return _validate(v)


class LimitsIn(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    limits: dict[str, StrictFloat | StrictInt] = Field(max_length=len(BOUNDS))

    @field_validator("limits")
    @classmethod
    def _check(cls, v):
        return _validate(v)


@router.get("/api/v1/broker-accounts/{account_id}/risk")
async def get_risk(account_id: UUID, user: CurrentUser = Depends(current_user)):
    await user.db.one("broker_accounts", {"select": "id", "id": f"eq.{account_id}", "user_id": f"eq.{user.id}"})
    snap, _ = await user.db.select("account_state", {"select": "*", "broker_account_id": f"eq.{account_id}"})
    prof, _ = await user.db.select("risk_profiles", {"select": "risk_settings,admin_limits", "broker_account_id": f"eq.{account_id}"})
    last, _ = await user.db.select("risk_evaluations", {"select": "*", "broker_account_id": f"eq.{account_id}"})
    p = prof[0] if prof else {"risk_settings": {}, "admin_limits": {}}
    live = evaluate(snap[0] if snap else None, p["risk_settings"], p["admin_limits"])   # re-evaluated now: stale data → UNKNOWN
    return ok({"settings": p["risk_settings"], "admin_limits": p["admin_limits"], "evaluation": live, "last_recorded": last[0] if last else None})


@router.put("/api/v1/broker-accounts/{account_id}/risk")
async def set_risk(account_id: UUID, body: SettingsIn, user: CurrentUser = Depends(require_active)):
    row = await user.db.rpc("customer_set_risk_settings", {"_account": str(account_id), "_settings": body.settings})
    return ok({"settings": row["risk_settings"], "admin_limits": row["admin_limits"]})


@router.put("/api/v1/admin/broker-accounts/{account_id}/risk-limits")
async def set_limits(account_id: UUID, body: LimitsIn, user: CurrentUser = Depends(require_roles("admin", "owner"))):
    row = await user.db.rpc("admin_set_risk_limits", {"_account": str(account_id), "_limits": body.limits})
    if not row:
        raise ApiError(404, "not_found", "Account not found")
    return ok({"settings": row["risk_settings"], "admin_limits": row["admin_limits"]})
