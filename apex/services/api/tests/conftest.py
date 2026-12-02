"""API tests. Integration tests use the LOCAL Supabase stack (supabase/local) with real GoTrue tokens.
If the stack is not running they are skipped (unit tests still run)."""
import os
import time
import uuid
from pathlib import Path

import sys

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "agent"))
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "supabase" / "tests"))   # mfa.py (TOTP helper)

ENV_FILE = Path(__file__).resolve().parents[3] / "supabase" / "local" / ".env"
LOCAL = {}
if ENV_FILE.exists():
    for line in ENV_FILE.read_text().splitlines():
        if "=" in line and not line.startswith("#"):
            k, v = line.split("=", 1)
            LOCAL[k] = v

SUPABASE_URL = "http://localhost:54321"
os.environ.setdefault("APEX_SUPABASE_URL", SUPABASE_URL)
os.environ.setdefault("APEX_SUPABASE_ANON_KEY", LOCAL.get("ANON_KEY", "test-anon"))
os.environ.setdefault("APEX_SUPABASE_SERVICE_ROLE_KEY", LOCAL.get("SERVICE_ROLE_KEY", ""))
os.environ.setdefault("APEX_BRIDGE_MIN_INTERVAL_MS", "0")
os.environ.setdefault("APEX_API_RATE_LIMIT_PER_MIN", "100000")
os.environ.setdefault("APEX_AGENT_RATE_LIMIT_PER_MIN", "100000")
os.environ.setdefault("APEX_SUPABASE_JWT_SECRET", LOCAL.get("JWT_SECRET", "unit-test-secret-unit-test-secret-123456"))

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

PASSWORD = "Correct-Horse-9-Battery"
ACC_DEFAULT = {"broker_name": "Vantage", "account_label": "Main", "account_number_reference": "12345678",
               "account_type": "DEMO", "server_name": "VantageInternational-Demo"}


def stack_up() -> bool:
    try:
        return bool(LOCAL) and httpx.get(f"{SUPABASE_URL}/auth/v1/health", timeout=2).status_code == 200
    except Exception:
        return False


integration = pytest.mark.skipif(not stack_up(), reason="local Supabase stack not running")


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


def _admin():
    k = LOCAL["SERVICE_ROLE_KEY"]
    return {"apikey": k, "Authorization": f"Bearer {k}"}


@pytest.fixture()
def users():
    """Factory: real Supabase users → {'id', 'email', 'token', 'h'(auth headers)}."""
    made = []

    def make(role: str | None = None, confirmed: bool = True, mfa: bool | None = None):
        """Admins/owners get a TOTP-verified (aal2) session by default, as the real login flow requires."""
        email = f"api-{uuid.uuid4().hex[:10]}@apex.test"
        r = httpx.post(f"{SUPABASE_URL}/auth/v1/admin/users", headers=_admin(),
                       json={"email": email, "password": PASSWORD, "email_confirm": confirmed,
                             "user_metadata": {"full_name": "Api Tester"}})
        r.raise_for_status()
        uid = r.json()["id"]
        made.append(uid)
        if role:
            import psycopg
            with psycopg.connect(f"postgresql://postgres:{LOCAL['POSTGRES_PASSWORD']}@localhost:54322/postgres", autocommit=True) as c:
                if role == "owner":
                    c.execute("delete from user_roles where role='owner'")
                c.execute("insert into user_roles (user_id, role) values (%s,%s)", (uid, role))
        token = None
        if confirmed:
            t = httpx.post(f"{SUPABASE_URL}/auth/v1/token?grant_type=password",
                           headers={"apikey": LOCAL["ANON_KEY"]}, json={"email": email, "password": PASSWORD})
            t.raise_for_status()
            token = t.json()["access_token"]
            if mfa if mfa is not None else role in ("admin", "owner"):
                from mfa import upgrade_to_aal2
                token, _ = upgrade_to_aal2(SUPABASE_URL, LOCAL["ANON_KEY"], token)
        return {"id": uid, "email": email, "token": token, "h": {"Authorization": f"Bearer {token}"}}

    yield make
    for uid in made:
        httpx.delete(f"{SUPABASE_URL}/auth/v1/admin/users/{uid}", headers=_admin())


def db_exec(sql: str, *args):
    import psycopg
    with psycopg.connect(f"postgresql://postgres:{LOCAL['POSTGRES_PASSWORD']}@localhost:54322/postgres", autocommit=True) as c:
        cur = c.execute(sql, args)
        return cur.fetchall() if cur.description else None
