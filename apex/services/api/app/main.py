"""APEX API — Phase 1 skeleton.

Only health/meta endpoints exist in Phase 1. Auth (Phase 2), commands (Phase 6)
and the agent channel (Phase 5/8) are added in their own phases.
"""
from datetime import datetime, timezone

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import get_settings

settings = get_settings()

app = FastAPI(
    title="APEX API",
    version=settings.version,
    docs_url="/docs" if settings.env != "production" else None,
    redoc_url=None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "Idempotency-Key"],
)


@app.middleware("http")
async def security_headers(request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/health", tags=["meta"])
def health() -> dict:
    return {"status": "ok", "time": datetime.now(timezone.utc).isoformat()}


@app.get("/v1/meta", tags=["meta"])
def meta() -> dict:
    return {
        "name": "APEX API",
        "version": settings.version,
        "phase": 1,
        "live_trading_enabled": settings.live_trading_enabled,
    }
