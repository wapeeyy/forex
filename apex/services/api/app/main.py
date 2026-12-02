"""APEX API.

Phase 1: health/meta. Phase 2: authenticated user, profile, subscriptions (read),
broker account metadata, notifications, admin user management.
"""
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import errors, supabase
from .config import check_startup_safety, get_settings
from .errors import ApiError
from .observability import init_sentry
from .ratelimit import SharedWindow
from .routers import admin, agent, billing, broker_accounts, commands, me, risk, workers

settings = get_settings()
check_startup_safety(settings)
init_sentry(settings)
_api_limit = SharedWindow("api", settings.api_rate_limit_per_min, 60)
_agent_limit = SharedWindow("agent", settings.agent_rate_limit_per_min, 60)
_agent_bad_ip = SharedWindow("agent_badip", 30, 60)   # unauthenticated / malformed agent calls per IP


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
async def guards(request, call_next):
    from fastapi.responses import JSONResponse
    cl = request.headers.get("content-length")
    if cl and cl.isdigit() and int(cl) > settings.max_body_bytes:
        return JSONResponse({"error": {"code": "too_large", "message": "Request body too large"}}, status_code=413)
    ip = request.client.host if request.client else "?"   # real client IP needs uvicorn --proxy-headers behind a proxy
    limited = JSONResponse({"error": {"code": "rate_limited", "message": "Too many requests"}}, status_code=429, headers={"Retry-After": "60"})
    if request.url.path.startswith("/api/v1/"):
        if not await _api_limit.allow(ip):
            return limited
    elif request.url.path.startswith("/v1/agent/") or request.url.path.startswith("/v1/worker/"):
        auth = request.headers.get("authorization") or ""
        tok = auth.split(" ", 1)[1].strip() if " " in auth else ""
        if len(tok) < 20:
            if not await _agent_bad_ip.allow(ip):
                return limited
        elif not await _agent_limit.allow(tok[:16]):   # token prefix only — never the full token
            return limited
    return await call_next(request)


@app.middleware("http")
async def security_headers(request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'" if not request.url.path.startswith("/docs") else response.headers.get("Content-Security-Policy", "")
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
