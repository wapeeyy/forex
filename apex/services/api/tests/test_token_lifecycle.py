"""Bridge agent token rotation + revocation: an old/revoked token is refused by EVERY agent endpoint."""
import uuid

from .conftest import integration
from .helpers import bridge_token, new_account, rpc

pytestmark = integration


def calls(client, tok):
    h = {"Authorization": f"Agent {tok}"}
    return {
        "commands": client.get("/v1/agent/commands", headers=h).status_code,
        "ack": client.post(f"/v1/agent/commands/{uuid.uuid4()}/ack", headers=h, json={"status": "ACKNOWLEDGED"}).status_code,
        "risk": client.get("/v1/agent/risk-limits", headers=h).status_code,
        "license": client.get("/v1/agent/license", params={"ea": "PAATIK_APEX_SCALP_16"}, headers=h).status_code,
    }


def test_rotation_and_revocation(client, users):
    u = users()
    acc = new_account(client, u)
    t1 = bridge_token(u, acc["id"])
    assert calls(client, t1)["commands"] == 200 and calls(client, t1)["license"] == 200
    t2 = bridge_token(u, acc["id"])                       # rotate
    assert set(calls(client, t1).values()) == {401}, calls(client, t1)
    assert calls(client, t2)["commands"] == 200
    assert rpc(u, "revoke_bridge_token", {"_account": acc["id"]}).status_code in (200, 204)
    assert set(calls(client, t2).values()) == {401}, calls(client, t2)
