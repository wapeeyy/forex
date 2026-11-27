from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Server-side settings. Secrets come from environment variables only (prefix APEX_)."""

    model_config = SettingsConfigDict(env_prefix="APEX_", env_file=".env", extra="ignore")

    env: str = "development"
    version: str = "0.2.0"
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

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
