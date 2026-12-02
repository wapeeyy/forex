# APEX — Deployment readiness (NOT deployed)

Nothing has been deployed. This is the checklist for a **staging** deployment after owner approval.

## Components & configuration
| Component | Host (proposal) | Required env (server-only unless NEXT_PUBLIC) |
|---|---|---|
| Web (Next.js 15) | Vercel (Pro needed for commercial use) | `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` |
| API (FastAPI) | container host (Render/Fly/Railway/VPS) with TLS | `APEX_ENV=production`, `APEX_CORS_ORIGINS=https://…`, `APEX_SUPABASE_URL`, `APEX_SUPABASE_ANON_KEY`, `APEX_SUPABASE_SERVICE_ROLE_KEY`, `APEX_SUPABASE_JWT_SECRET` (legacy projects only), `APEX_PAYMENTS_MODE=disabled`, `APEX_LIVE_TRADING_ENABLED=false` |
| Database/Auth | Supabase (hosted) | migrations `supabase/migrations` 1→9 in order |
| Workers | Windows VPS (Phase 8, not provisioned) | `APEX_WORKER_TOKEN` (env var on the VPS) |

The API refuses to start with: live trading on, mock payments in production, or http:// CORS origins in production.

## Pre-deploy checklist
- [ ] Supabase: apply migrations; `select bootstrap_owner('owner@…')`; Auth settings per AUTH-AND-DATABASE.md §8; enable CAPTCHA; enable MFA (H-1); **PITR/daily backups on**.
- [ ] Re-run `supabase/tests` against a **staging** project copy (never production data).
- [ ] Secrets set only in host dashboards; none in repo (verified by audit scan).
- [ ] Shared rate limiting or gateway limits (M-2) if more than one API instance.
- [ ] CI green: typecheck, unit, build, `npm audit`, `pip-audit`, Supabase integration job.

## Monitoring (to set up)
| Signal | Source | Alert when |
|---|---|---|
| API health | `GET /health` | non-200 for 2 min |
| Bridge errors | `bridge_errors` table | spike in `invalid_token`, `clock_skew`, `stale_sequence` |
| Stale accounts | `account_state.received_at` | account with an assigned worker older than 5 min |
| Worker health | `execution_workers.last_heartbeat_at` | > 60 s (DISCONNECTED) |
| Risk | `risk_evaluations.decision` | BLOCK_NEW_ENTRIES / UNKNOWN for > 10 min |
| Commands | `ea_commands` | EXPIRED or FAILED rate |
| Security | `audit_logs` | role.granted, user.status_changed, platform_flag.changed, plan.updated |

## Backup / restore
Drill executed locally (2026-12-02): `pg_dump -Fc` of the whole DB → restore into a new database → identical tables (20), RLS (20/20), policies (27), functions (53), grants (160), audit rows and users. On hosted Supabase use PITR + periodic logical dumps stored outside Supabase; restore into a **new** project and re-run the RLS suite before switching traffic.

## Incident response (summary)
1. Contain: set worker DISABLED; revoke bridge tokens (`revoke_bridge_token`); turn off `position_commands`; owner may request SAFE_STOP per account.
2. Credentials: rotate Supabase service-role key + JWT secret (forces all sessions out), worker tokens, bridge tokens.
3. Investigate via `audit_logs`, `bridge_errors`, host logs. 4. Restore from backup if data was altered. 5. Notify affected users.

## Recovery
API stateless → redeploy. Web → redeploy previous Vercel build. DB → PITR. Workers → PHASE-8-WORKERS.md §5. Bridges reconnect automatically; seq persistence prevents replay.
