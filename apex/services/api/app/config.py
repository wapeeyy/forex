from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Server-side settings. Secrets come from environment variables only."""

    model_config = SettingsConfigDict(env_prefix="APEX_", env_file=".env", extra="ignore")

    env: str = "development"
    version: str = "0.1.0"
    # Comma-separated list of allowed browser origins.
    cors_origins: str = "http://localhost:3000"
    # Real order execution is OFF until Phase 10 safety tests pass. Never flip in development.
    live_trading_enabled: bool = False

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
