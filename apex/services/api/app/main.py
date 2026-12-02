"""APEX API.

Phase 1: health/meta. Phase 2: authenticated user, profile, subscriptions (read),
broker account metadata, notifications, admin user management.
"""
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import errors, supabase
from .config import get_settings
from .routers import admin, agent, billing, broker_accounts, commands, me, risk, workers

settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    await supabase.open_client()
    yield
    await supabase.close_client()


app = FastAPI(
    lifespan=lifespan,
    title="APEX API",
    version=settings.version,
    docs_url="/docs" if settings.env != "production" else None,
    redoc_url=None,
)
errors.install(app)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "Idempotency-Key"],
    max_age=600,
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
    return {"name": "APEX API", "version": settings.version, "phase": 10, "live_trading_enabled": settings.live_trading_enabled}


app.include_router(me.router)
app.include_router(broker_accounts.router)
app.include_router(admin.router)
app.include_router(agent.router)
app.include_router(commands.router)
app.include_router(risk.router)
app.include_router(workers.router)
app.include_router(billing.router)
