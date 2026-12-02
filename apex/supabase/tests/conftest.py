"""Shared fixtures for the LOCAL Supabase stack (supabase/local).

These tests talk to real Supabase components (Postgres + GoTrue + PostgREST).
They never run against a hosted project: the DSN/URLs are local-only.
"""
import json
import os
import uuid
from contextlib import contextmanager
from pathlib import Path

import httpx
import psycopg
import pytest

ENV_FILE = Path(__file__).resolve().parents[1] / "local" / ".env"


def _env() -> dict:
    if not ENV_FILE.exists():
        pytest.skip("local Supabase stack not configured (run supabase/local/gen-env.py)", allow_module_level=True)
    out = {}
    for line in ENV_FILE.read_text().splitlines():
        if "=" in line and not line.startswith("#"):
            k, v = line.split("=", 1)
            out[k] = v
    return out


ENV = _env()
API = os.environ.get("SUPABASE_URL", "http://localhost:54321")
MAILPIT = os.environ.get("MAILPIT_URL", "http://localhost:54324")
DSN = f"postgresql://postgres:{ENV['POSTGRES_PASSWORD']}@localhost:54322/postgres"
ANON = ENV["ANON_KEY"]
SERVICE = ENV["SERVICE_ROLE_KEY"]
PASSWORD = "Correct-Horse-9-Battery"


def admin_headers() -> dict:
    return {"apikey": SERVICE, "Authorization": f"Bearer {SERVICE}"}


@pytest.fixture(scope="session")
def http():
    with httpx.Client(base_url=API, timeout=15) as c:
        try:
            c.get("/auth/v1/health").raise_for_status()
        except Exception:
            pytest.skip("local Supabase stack is not running (docker compose up -d)")
        yield c


@pytest.fixture()
def db():
    with psycopg.connect(DSN, autocommit=True) as conn:
        yield conn


def unique_email(prefix: str = "u") -> str:
    return f"{prefix}-{uuid.uuid4().hex[:10]}@apex.test"


@pytest.fixture()
def make_user(http):
    """Create a user through the GoTrue admin API (fires the real auth triggers)."""
    created = []

    def _make(confirmed: bool = True, name: str = "Test User") -> dict:
        email = unique_email()
        r = http.post("/auth/v1/admin/users", headers=admin_headers(),
                      json={"email": email, "password": PASSWORD, "email_confirm": confirmed,
                            "user_metadata": {"full_name": name}})
        r.raise_for_status()
        u = {"id": r.json()["id"], "email": email}
        created.append(u["id"])
        return u

    yield _make
    for uid in created:
        http.delete(f"/auth/v1/admin/users/{uid}", headers=admin_headers())


@contextmanager
def as_user(conn, uid: str | None, role: str = "authenticated", aal: str = "aal2"):
    """Run statements as an API user exactly like PostgREST does: SET ROLE + JWT claims.
    aal2 by default (TOTP-verified session); admin power requires it (migration 20261202000011)."""
    with conn.transaction():
        with conn.cursor() as cur:
            claims = {"sub": uid, "role": role, "aal": aal} if uid else {"role": role}
            cur.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
            cur.execute(f"set local role {role}")
            yield cur


def grant_role(conn, uid: str, role: str):
    with conn.cursor() as cur:
        cur.execute("insert into public.user_roles (user_id, role) values (%s, %s) on conflict do nothing", (uid, role))


def clear_owner(conn):
    with conn.cursor() as cur:
        cur.execute("delete from public.user_roles where role = 'owner'")
