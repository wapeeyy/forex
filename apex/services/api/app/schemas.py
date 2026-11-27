"""Request schemas. Mirror the database CHECK constraints so bad input is rejected early with clear messages."""
import re
from typing import Literal
from zoneinfo import available_timezones

from pydantic import BaseModel, ConfigDict, Field, field_validator

_TZ = available_timezones()


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)   # unknown fields (e.g. role) → 422


class ProfileUpdate(_Strict):
    full_name: str | None = Field(default=None, min_length=1, max_length=120)
    display_name: str | None = Field(default=None, min_length=1, max_length=40)
    avatar_url: str | None = Field(default=None, max_length=500, pattern=r"^https://")
    phone_number: str | None = Field(default=None, pattern=r"^\+[1-9][0-9]{6,14}$")
    country: str | None = Field(default=None, pattern=r"^[A-Z]{2}$")
    timezone: str | None = None

    @field_validator("timezone")
    @classmethod
    def _tz(cls, v):
        if v is not None and v not in _TZ:
            raise ValueError("unknown IANA timezone")
        return v


SERVER_RE = re.compile(r"^[A-Za-z0-9 ._()-]{2,80}$")


class BrokerAccountCreate(_Strict):
    broker_name: str = Field(min_length=2, max_length=60)
    account_label: str = Field(min_length=1, max_length=40)
    account_number_reference: str = Field(pattern=r"^[0-9]{4,16}$")
    account_type: Literal["DEMO", "LIVE"]
    server_name: str = Field(pattern=SERVER_RE.pattern)
    platform: Literal["MT5"] = "MT5"


class BrokerAccountUpdate(_Strict):
    broker_name: str | None = Field(default=None, min_length=2, max_length=60)
    account_label: str | None = Field(default=None, min_length=1, max_length=40)
    account_type: Literal["DEMO", "LIVE"] | None = None
    server_name: str | None = Field(default=None, pattern=SERVER_RE.pattern)


class AccountStatusChange(_Strict):
    status: Literal["ACTIVE", "SUSPENDED", "DISABLED"]
    reason: str | None = Field(default=None, max_length=500)


class AdminRoleChange(_Strict):
    grant: bool
