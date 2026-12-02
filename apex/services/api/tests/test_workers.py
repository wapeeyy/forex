"""Phase 8 — workers: registration/auth, isolation, capacity, health, supervisor behaviour, no double execution."""
import httpx
import pytest

from apex_agent.bridge_sim import SimState, process_commands
from apex_agent.supervisor import MAX_RESTARTS, SimulatedTerminalDriver, Supervisor

from .conftest import db_exec, integration
from .helpers import bridge_token, new_account

pytestmark = integration
METRICS = lambda: {"cpu_pct": 12.5, "ram_pct": 40.0, "disk_free_gb": 50.0}


@pytest.fixture(autouse=True)
def no_rate_limit(monkeypatch):
    from app.routers import workers
    from app.ratelimit import MinInterval
    monkeypatch.setattr(workers, "_limiter", MinInterval(0))
    yield
    db_exec("delete from worker_assignments where worker_id in (select id from execution_workers where name like 'test-%%')")
    db_exec("delete from execution_workers where name like 'test-%%'")


def mk_worker(client, adm, name, cap=3):
    r = client.post("/api/v1/admin/workers", json={"name": name, "region": "sg-1", "os": "sim", "capacity_max": cap}, headers=adm["h"])
    assert r.status_code == 201, r.text
    wid = db_exec("select id::text from execution_workers where name=%s", name)[0][0]
    return wid, r.json()["data"]["token"]


def beat(client, tok, terminals=(), **o):
    return client.post("/v1/worker/heartbeat", headers={"Authorization": f"Worker {tok}"},
                       json={"agent_version": "t", "cpu_pct": 1, "ram_pct": 1, "terminals": list(terminals), **o})


def test_registration_admin_only_token_hashed(client, users):
    adm, cust = users("admin"), users()
    assert client.post("/api/v1/admin/workers", json={"name": "test-x", "region": "sg", "os": "sim", "capacity_max": 2}, headers=cust["h"]).status_code == 403
    assert client.get("/api/v1/admin/workers", headers=cust["h"]).status_code == 403
    wid, tok = mk_worker(client, adm, "test-reg")
    assert tok.startswith("apxw_") and db_exec("select token_hash <> %s from execution_workers where id=%s", tok, wid)[0][0]
    assert beat(client, tok).status_code == 200
    assert beat(client, "apxw_" + "0" * 64).status_code == 401
    assert client.post("/v1/worker/heartbeat", json={"agent_version": "t", "cpu_pct": 1, "ram_pct": 1}).status_code == 401
    assert beat(client, tok, cpu_pct=150).status_code == 422
    assert beat(client, tok, extra="x").status_code == 422
    client.patch(f"/api/v1/admin/workers/{wid}", json={"status": "DISABLED"}, headers=adm["h"])
    assert beat(client, tok).status_code == 403
    assert "worker.created" in {r[0] for r in db_exec("select action from audit_logs where resource_id='test-reg'")}


def test_capacity_and_one_worker_per_account(client, users):
    adm, cust = users("admin"), users()
    a1 = new_account(client, cust); a2 = new_account(client, cust, account_number_reference="23232323")
    w1, _ = mk_worker(client, adm, "test-cap", cap=1)
    w2, _ = mk_worker(client, adm, "test-cap2", cap=5)
    assert client.post(f"/api/v1/admin/workers/{w1}/assignments", json={"broker_account_id": a1["id"]}, headers=adm["h"]).status_code == 201
    assert client.post(f"/api/v1/admin/workers/{w1}/assignments", json={"broker_account_id": a2["id"]}, headers=adm["h"]).status_code == 429
    assert client.post(f"/api/v1/admin/workers/{w2}/assignments", json={"broker_account_id": a1["id"]}, headers=adm["h"]).status_code == 409
    client.patch(f"/api/v1/admin/workers/{w2}", json={"status": "DRAINING"}, headers=adm["h"])
    assert client.post(f"/api/v1/admin/workers/{w2}/assignments", json={"broker_account_id": a2["id"]}, headers=adm["h"]).status_code == 422
    assert client.post(f"/api/v1/admin/workers/{w1}/assignments", json={"broker_account_id": a2["id"]}, headers=cust["h"]).status_code == 403


def test_worker_cannot_report_other_workers_terminals(client, users):
    adm, cust = users("admin"), users()
    a = new_account(client, cust)
    wa, ta = mk_worker(client, adm, "test-iso-a"); wb, tb = mk_worker(client, adm, "test-iso-b")
    client.post(f"/api/v1/admin/workers/{wb}/assignments", json={"broker_account_id": a["id"]}, headers=adm["h"])
    ref = db_exec("select terminal_ref from worker_assignments where broker_account_id=%s", a["id"])[0][0]
    beat(client, ta, terminals=[{"terminal_ref": ref, "status": "FAILED", "restarts": 99, "error": "spoofed"}])
    assert db_exec("select status, restarts from worker_assignments where broker_account_id=%s", a["id"])[0] == ("ASSIGNED", 0)
    assert beat(client, ta).json()["data"]["assignments"] == []


def test_supervisor_starts_restarts_and_gives_up(client, users):
    adm, cust = users("admin"), users()
    a = new_account(client, cust)
    wid, tok = mk_worker(client, adm, "test-sup")
    client.post(f"/api/v1/admin/workers/{wid}/assignments", json={"broker_account_id": a["id"]}, headers=adm["h"])
    ref = db_exec("select terminal_ref from worker_assignments where broker_account_id=%s", a["id"])[0][0]
    t = [0.0]
    drv = SimulatedTerminalDriver()
    sup = Supervisor(client, tok, drv, clock=lambda: t[0], metrics=METRICS)
    sup.tick(); sup.tick()
    assert drv.is_alive(ref) and db_exec("select status from worker_assignments where terminal_ref=%s", ref)[0][0] == "RUNNING"
    drv.crash(ref); sup.tick()                       # restart immediately (backoff index 1 applies after)
    assert drv.is_alive(ref) and sup.terms[ref].restarts == 1
    drv.fail_start.add(ref); drv.crash(ref)
    for _ in range(20):
        t[0] += 100; sup.tick()
    assert sup.terms[ref].status == "FAILED" and sup.terms[ref].restarts == MAX_RESTARTS
    sup.tick()
    assert db_exec("select status from worker_assignments where terminal_ref=%s", ref)[0][0] == "FAILED"


def test_unassign_stops_terminal_and_disabled_worker_stops_all(client, users):
    adm, cust = users("admin"), users()
    a = new_account(client, cust)
    wid, tok = mk_worker(client, adm, "test-stop")
    client.post(f"/api/v1/admin/workers/{wid}/assignments", json={"broker_account_id": a["id"]}, headers=adm["h"])
    drv = SimulatedTerminalDriver(); sup = Supervisor(client, tok, drv, metrics=METRICS)
    sup.tick(); assert drv.running()
    client.delete(f"/api/v1/admin/assignments/{a['id']}", headers=adm["h"])
    sup.tick(); assert drv.running() == []
    client.post(f"/api/v1/admin/workers/{wid}/assignments", json={"broker_account_id": a["id"]}, headers=adm["h"])
    sup.tick(); assert drv.running()
    client.patch(f"/api/v1/admin/workers/{wid}", json={"status": "DISABLED"}, headers=adm["h"])
    sup.tick(); assert drv.running() == []


def test_cloud_unreachable_keeps_terminals_running():
    drv = SimulatedTerminalDriver()
    class Boom(httpx.Client):
        def post(self, *a, **k): raise httpx.ConnectError("down")
    sup = Supervisor(Boom(), "apxw_x", drv, metrics=METRICS)
    sup.terms["t_abcd"] = __import__("apex_agent.supervisor", fromlist=["TermState"]).TermState("acc", status="RUNNING", started_once=True)
    drv.start("t_abcd", "acc")
    assert sup.tick() is None and drv.is_alive("t_abcd") and sup.last_error.startswith("network")


def test_capacity_guard_in_supervisor():
    drv = SimulatedTerminalDriver(); sup = Supervisor(None, "x", drv, metrics=METRICS)
    sup.capacity = 2
    sup._supervise([{"terminal_ref": f"t_{i}abc", "broker_account_id": str(i)} for i in range(5)])
    assert len(drv.running()) == 2


def test_health_derivation_marks_terminals_unknown(client, users):
    adm, cust = users("admin"), users()
    a = new_account(client, cust)
    wid, tok = mk_worker(client, adm, "test-health")
    client.post(f"/api/v1/admin/workers/{wid}/assignments", json={"broker_account_id": a["id"]}, headers=adm["h"])
    Supervisor(client, tok, SimulatedTerminalDriver(), metrics=METRICS).tick()
    beat(client, tok, terminals=[{"terminal_ref": db_exec("select terminal_ref from worker_assignments where worker_id=%s", wid)[0][0], "status": "RUNNING", "restarts": 0}])
    w = next(x for x in client.get("/api/v1/admin/workers", headers=adm["h"]).json()["data"] if x["id"] == wid)
    assert w["health"] == "HEALTHY" and w["assignments"][0]["display_status"] == "RUNNING" and w["used"] == 1
    db_exec("update execution_workers set last_heartbeat_at = now() - interval '5 minutes' where id=%s", wid)
    w = next(x for x in client.get("/api/v1/admin/workers", headers=adm["h"]).json()["data"] if x["id"] == wid)
    assert w["health"] == "DISCONNECTED" and w["assignments"][0]["display_status"] == "UNKNOWN"


def test_terminal_restart_does_not_reexecute_commands(client, users):
    """Bridge state lives in the terminal's portable folder (driver.disk). A crash + supervisor restart must not repeat a command."""
    u = users(); a = new_account(client, u); btok = bridge_token(u, a["id"])
    drv = SimulatedTerminalDriver(); drv.start("t_cmdtest", a["id"])
    bridge = SimState("12345678", "VantageInternational-Demo", hook_active=True, entries_allowed=True)
    applied = []
    import uuid
    for typ in ("PAUSE", "RESUME"):
        client.post(f"/api/v1/broker-accounts/{a['id']}/commands", json={"type": typ}, headers={**u["h"], "Idempotency-Key": f"k-{uuid.uuid4().hex}"})
    out = process_commands(client, btok, bridge, crash_after_ack=True)          # acks PAUSE, then the terminal dies
    applied += out; drv.disk["t_cmdtest"]["last_cmd_seq"] = bridge.last_cmd_seq
    drv.crash("t_cmdtest"); drv.start("t_cmdtest", a["id"])                     # supervisor restart
    fresh = SimState("12345678", "VantageInternational-Demo", hook_active=True, entries_allowed=True, last_cmd_seq=drv.disk["t_cmdtest"]["last_cmd_seq"])
    out2 = process_commands(client, btok, fresh)
    statuses = dict(db_exec("select type::text, status::text from ea_commands where broker_account_id=%s", a["id"]))
    assert statuses == {"PAUSE": "ACKNOWLEDGED", "RESUME": "CONFIRMED"}          # PAUSE never executed twice
    assert [o[1] for o in out2] == ["confirmed"]
