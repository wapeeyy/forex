"""Phase 8 — worker (VPS supervisor) endpoints. Workers report health; they have no command or trading path."""
import hashlib
from datetime import datetime, timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Header
from pydantic import BaseModel, ConfigDict, Field

from ..auth import CurrentUser, ok, require_roles
from ..errors import ApiError
from ..ratelimit import MinInterval
from ..status import LOST_SEC, STALE_SEC
from ..supabase import Rest

router = APIRouter(tags=["workers"])
admin_only = require_roles("admin", "owner")
_limiter = MinInterval(2000)


class _M(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class TerminalStatus(_M):
    terminal_ref: str = Field(pattern=r"^[A-Za-z0-9_-]{4,64}$")
    status: Literal["STARTING", "RUNNING", "STOPPED", "FAILED"]
    restarts: int = Field(ge=0, le=100_000)
    error: str | None = Field(default=None, max_length=300)


class WorkerBeat(_M):
    agent_version: str = Field(max_length=20)
    cpu_pct: float = Field(ge=0, le=100)
    ram_pct: float = Field(ge=0, le=100)
    disk_free_gb: float | None = Field(default=None, ge=0, le=1e6)
    terminals: list[TerminalStatus] = Field(default_factory=list, max_length=100)


@router.post("/v1/worker/heartbeat")
async def worker_heartbeat(body: WorkerBeat, authorization: str | None = Header(default=None)):
    if not authorization or not authorization.startswith("Worker apxw_"):
        raise ApiError(401, "unauthorized", "Worker token required")
    token = authorization[7:].strip()
    if not _limiter.allow(token[:12]):
        raise ApiError(429, "rate_limited", "Heartbeats are too frequent")
    res = await Rest.service().rpc("worker_heartbeat", {"_token_hash": hashlib.sha256(token.encode()).hexdigest(), "_p": body.model_dump()})
    if not res.get("ok"):
        code = res.get("code")
        raise ApiError(401 if code == "invalid_token" else 403, code, "Invalid worker token" if code == "invalid_token" else "Worker disabled")
    return {"data": res}


def health(last: str | None, now: datetime | None = None) -> str:
    if not last:
        return "NEVER_SEEN"
    age = ((now or datetime.now(timezone.utc)) - datetime.fromisoformat(last.replace("Z", "+00:00"))).total_seconds()
    return "HEALTHY" if age <= STALE_SEC * 2 else "STALE" if age <= LOST_SEC else "DISCONNECTED"


class WorkerIn(_M):
    name: str = Field(pattern=r"^[a-z0-9-]{3,40}$")
    region: str = Field(min_length=2, max_length=40)
    os: Literal["windows", "sim"]
    capacity_max: int = Field(ge=1, le=100)


def _worker_hash(authorization: str | None) -> str:
    if not authorization or not authorization.startswith("Worker apxw_"):
        raise ApiError(401, "unauthorized", "Worker token required")
    return hashlib.sha256(authorization[7:].strip().encode()).hexdigest()


def _worker_fail(res: dict):
    code = res.get("code", "rejected")
    status, msg = {"invalid_token": (401, "Invalid worker token"), "worker_disabled": (403, "Worker disabled"),
                   "not_found": (404, "Job not found for this worker"), "invalid_transition": (409, "Invalid job transition")}.get(code, (400, "Rejected"))
    raise ApiError(status, code, msg)


class KeyIn(_M):
    public_key: str = Field(min_length=200, max_length=2000, pattern=r"^[A-Za-z0-9+/=]+$")   # SPKI DER, base64


@router.post("/v1/worker/key")
async def worker_key(body: KeyIn, authorization: str | None = Header(default=None)):
    """Worker publishes its RSA public key (the private key never leaves the VPS)."""
    res = await Rest.service().rpc("worker_set_public_key", {"_token_hash": _worker_hash(authorization), "_public_key": body.public_key})
    if not res.get("ok"):
        _worker_fail(res)
    return {"data": {"ok": True}}


@router.post("/v1/worker/jobs")
async def worker_jobs(authorization: str | None = Header(default=None)):
    """Claim hosting jobs for THIS worker: START (ciphertext + fresh bridge token) and STOP."""
    res = await Rest.service().rpc("worker_claim_jobs", {"_token_hash": _worker_hash(authorization)})
    if not res.get("ok"):
        _worker_fail(res)
    return {"data": res["jobs"]}


class JobReport(_M):
    status: Literal["RUNNING", "LOGIN_FAILED", "BROKER_UNSUPPORTED", "FAILED", "STOPPED"]
    error_code: str | None = Field(default=None, pattern=r"^[a-z0-9_]{1,60}$")
    message: str | None = Field(default=None, max_length=300)


@router.post("/v1/worker/jobs/{job_id}/report")
async def worker_report(job_id: UUID, body: JobReport, authorization: str | None = Header(default=None)):
    res = await Rest.service().rpc("worker_report_job", {"_token_hash": _worker_hash(authorization), "_id": str(job_id),
                                                         "_status": body.status, "_error_code": body.error_code, "_message": body.message})
    if not res.get("ok"):
        _worker_fail(res)
    return {"data": res}


@router.get("/api/v1/admin/workers")
async def list_workers(user: CurrentUser = Depends(admin_only)):
    ws, _ = await user.db.select("execution_workers", {"select": "id,name,region,os,capacity_max,status,token_prefix,last_heartbeat_at,cpu_pct,ram_pct,disk_free_gb,agent_version", "order": "name"})
    asg, _ = await user.db.select("worker_assignments", {"select": "*"})
    now = datetime.now(timezone.utc)
    for w in ws:
        w["health"] = health(w["last_heartbeat_at"], now)
        mine = [a for a in asg if a["worker_id"] == w["id"]]
        # A disconnected worker's terminals are UNKNOWN, whatever they last reported.
        for a in mine:
            a["display_status"] = a["status"] if w["health"] == "HEALTHY" else "UNKNOWN"
        w["assignments"], w["used"] = mine, len(mine)
    return ok(ws)


@router.post("/api/v1/admin/workers", status_code=201)
async def create_worker(body: WorkerIn, user: CurrentUser = Depends(admin_only)):
    token = await user.db.rpc("admin_create_worker", {"_name": body.name, "_region": body.region, "_os": body.os, "_capacity": body.capacity_max})
    return ok({"name": body.name, "token": token, "note": "Shown once. Store it as an environment variable on the VPS."})


class StatusIn(_M):
    status: Literal["ACTIVE", "DRAINING", "DISABLED"]


@router.patch("/api/v1/admin/workers/{worker_id}")
async def set_status(worker_id: UUID, body: StatusIn, user: CurrentUser = Depends(admin_only)):
    await user.db.rpc("admin_set_worker_status", {"_worker": str(worker_id), "_status": body.status})
    return ok({"id": str(worker_id), "status": body.status})


class AssignIn(_M):
    broker_account_id: UUID


@router.post("/api/v1/admin/workers/{worker_id}/assignments", status_code=201)
async def assign(worker_id: UUID, body: AssignIn, user: CurrentUser = Depends(admin_only)):
    row = await user.db.rpc("admin_assign_account", {"_account": str(body.broker_account_id), "_worker": str(worker_id)})
    return ok(row)


@router.delete("/api/v1/admin/assignments/{account_id}", status_code=204)
async def unassign(account_id: UUID, user: CurrentUser = Depends(admin_only)):
    await user.db.rpc("admin_unassign_account", {"_account": str(account_id)})
