from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Server-side settings. Secrets come from environment variables only (prefix APEX_)."""

    model_config = SettingsConfigDict(env_prefix="APEX_", env_file=".env", extra="ignore")

    env: str = "development"
    version: str = "0.10.0"
    cors_origins: str = "http://localhost:3000"
    # Real order execution is OFF until the Phase 10 safety gate. Never flip in development.
    live_trading_enabled: bool = False

    # Supabase. The API acts *as the calling user* (their JWT) so Postgres RLS always applies.
    # Phase 2 needs no service-role key.
    supabase_url: str = "http://localhost:54321"
    supabase_anon_key: str = ""
    # Legacy HS256 projects: set the JWT secret. New projects (asymmetric keys): leave empty → JWKS is used.
    supabase_jwt_secret: str = ""
    jwt_audience: str = "authenticated"
    # Server-only. Used ONLY by machine endpoints (bridge ingestion) after token authentication.
    # Never exposed to the browser; never needed by user-facing endpoints (they act as the user).
    supabase_service_role_key: str = ""
    # Bridge: maximum allowed clock difference between terminal and server, seconds.
    bridge_max_clock_skew_sec: int = 120
    bridge_min_interval_ms: int = 900   # per-token rate limit (heartbeats are ~3-5 s apart)
    # Payments: "disabled" (default) or "mock" (sandbox tests only). No real provider is integrated.
    payments_mode: str = "disabled"
    mock_payment_webhook_secret: str = ""
    webhook_tolerance_sec: int = 300
    api_rate_limit_per_min: int = 300        # per client IP on /api/v1 (in-process; see SECURITY-AUDIT M-2)
    max_body_bytes: int = 262_144
    # Shared rate limiting across instances (Upstash Redis REST). Empty = in-process (single instance only).
    upstash_redis_rest_url: str = ""
    upstash_redis_rest_token: str = ""
    agent_rate_limit_per_min: int = 240       # per bridge token on /v1/agent/* (heartbeat has its own min interval)
    # Error monitoring (Sentry). Empty = off. Server-side only.
    sentry_dsn: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


class UnsafeConfiguration(RuntimeError):
    pass


def check_startup_safety(s: "Settings") -> None:
    """Refuse to run with configurations the Live Trading Gate has not approved."""
    if s.live_trading_enabled:
        raise UnsafeConfiguration("APEX_LIVE_TRADING_ENABLED=true is not allowed: the Live Trading Gate is NOT READY (docs/LIVE-TRADING-GATE.md)")
    if s.env == "production" and s.payments_mode != "disabled":
        raise UnsafeConfiguration("Mock payments cannot run in production (APEX_PAYMENTS_MODE must be 'disabled')")
    if s.env == "production" and any(o.startswith("http://") for o in s.cors_origin_list):
        raise UnsafeConfiguration("Production CORS origins must be https://")


@lru_cache
def get_settings() -> Settings:
    return Settings()
