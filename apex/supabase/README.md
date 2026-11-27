# Supabase

| Path | What |
|---|---|
| `migrations/` | Version-controlled SQL (schema, RLS, triggers, functions). Apply in filename order. |
| `local/` | Local stack for development/tests: Postgres, Auth (GoTrue), PostgREST, Mailpit, nginx gateway. |
| `tests/` | pytest suites: RLS/privileges (`test_rls.py`) and Auth flows (`test_auth_flow.py`). |
| `ROLLBACK-phase2.md` | Destructive rollback script (dev only). |

Full guide: [`../docs/AUTH-AND-DATABASE.md`](../docs/AUTH-AND-DATABASE.md).
