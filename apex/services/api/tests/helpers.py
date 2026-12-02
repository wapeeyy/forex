import httpx

from .conftest import ACC_DEFAULT, LOCAL, SUPABASE_URL


def rpc(user: dict, fn: str, args: dict) -> httpx.Response:
    return httpx.post(f"{SUPABASE_URL}/rest/v1/rpc/{fn}", json=args,
                      headers={"apikey": LOCAL["ANON_KEY"], "Authorization": f"Bearer {user['token']}"})


def new_account(client, user: dict, **over) -> dict:
    r = client.post("/api/v1/broker-accounts", headers=user["h"], json={**ACC_DEFAULT, **over})
    assert r.status_code == 201, r.text
    return r.json()["data"]


def bridge_token(user: dict, account_id: str) -> str:
    r = rpc(user, "create_bridge_token", {"_account": account_id})
    assert r.status_code == 200, r.text
    return r.json()
