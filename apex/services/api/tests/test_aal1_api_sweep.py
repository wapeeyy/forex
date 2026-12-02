"""Every API route that needs admin/owner refuses a password-only (aal1) session with 403 mfa_required."""
import uuid

from fastapi.routing import APIRoute

from app.main import app

from .conftest import integration


def _all_routes(routes):
    for r in routes:
        if isinstance(r, APIRoute):
            yield r
        elif hasattr(r, "original_router"):          # FastAPI included routers
            yield from _all_routes(r.original_router.routes)


def _admin_routes():
    out = []
    for r in _all_routes(app.routes):
        if not isinstance(r, APIRoute):
            continue
        stack, admin = list(r.dependant.dependencies), False
        while stack:
            d = stack.pop()
            call = d.call
            if getattr(call, "__qualname__", "").startswith("require_roles.<locals>"):
                cells = [c.cell_contents for c in (call.__closure__ or ())]
                if any(isinstance(c, set) and c & {"admin", "owner"} for c in cells):
                    admin = True
            stack.extend(d.dependencies)
        if admin:
            for m in r.methods:
                out.append((m, r.path))
    return out


def test_admin_routes_found():
    routes = _admin_routes()
    assert len(routes) >= 5 and any(p.startswith("/api/v1/admin") for _, p in routes)


@integration
def test_every_admin_route_requires_mfa(client, users):
    a = users("owner", mfa=False)          # owner passes every role check → only MFA can stop it
    fails = []
    for method, path in _admin_routes():
        url = path
        for seg in [s for s in path.split("/") if s.startswith("{")]:
            url = url.replace(seg, str(uuid.uuid4()))
        r = client.request(method, url, headers=a["h"], json={})
        if not (r.status_code == 403 and r.json().get("error", {}).get("code") == "mfa_required"):
            fails.append(f"{method} {path} → {r.status_code}")
    assert fails == []
    from .conftest import db_exec
    db_exec("delete from user_roles where role='owner'")
