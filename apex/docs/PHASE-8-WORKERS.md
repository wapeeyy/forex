# Phase 8 — Shared VPS workers: design, cost, threat model, runbooks

> Status: **design + local simulation only.** No VPS was provisioned, no credential was stored, no broker was connected.
> Anything that needs a real Windows VPS is marked **UNTESTED**.

## 1. Design assessment (written before coding)

### Mac/Wine vs Windows VPS — not the same
| Aspect | Owner's Mac (MT5 under Wine wrapper) | Windows VPS worker |
|---|---|---|
| Who starts MT5 | the owner, manually | the supervisor (`terminal64.exe /portable`) |
| Uptime | sleeps with the laptop | 24/7 |
| Process control / CPU / RAM | not observable from APEX | supervisor reads per-process metrics |
| Multiple accounts | one terminal | one **portable** terminal folder per account |
| Bridge | ApexBridge EA via WebRequest (same) | same EA, same protocol |
Therefore the Phase 5/6 bridge protocol is reused unchanged; the worker is an **extra supervisor layer**, not a replacement transport.

### Architecture
```
APEX API ──(Worker token, HTTPS)── Supervisor (one per VPS)
                                     ├─ Terminal A (portable dir A, account A, ApexBridge EA with token A) ──► API (Agent token A)
                                     ├─ Terminal B (portable dir B, account B, token B)                    ──► API (Agent token B)
                                     └─ …  (≤ capacity_max)
```
- The supervisor **never sees commands or trades**. Commands keep flowing to each terminal's own bridge with its own per-account token, idempotency and expiry (Phase 6). A worker crash/reconnect therefore cannot replay a command.
- Isolation: one terminal instance + one data folder + one bridge token per broker account; `worker_assignments.broker_account_id` is UNIQUE (an account can be on only one worker). The worker heartbeat may only report on its own assignments.
- Risk controls: unchanged — enforced by the API risk engine and the terminal-local ceilings (Phase 7).

### Capacity estimate (assumptions — verify on a real VPS)
| Item | Assumption |
|---|---|
| RAM per MT5 terminal (1–2 charts, 1 EA + bridge) | ~250–450 MB |
| Windows Server base | ~2–3 GB |
| CPU | MT5 idles low; spikes on tick bursts / news |
| Rule of thumb | 4 GB → ~3–4 terminals · 8 GB → ~10–12 · 16 GB → ~25 (keep RAM < 80%) |

### Cost estimate (indicative ranges, **not quotes** — prices change; check before buying)
| Option | Typical monthly range | Notes |
|---|---|---|
| Forex-oriented Windows VPS (2 vCPU / 4 GB) | ~USD 15–30 | low latency to broker data centres |
| Generic cloud Windows VM (2 vCPU / 8 GB) | ~USD 40–90 | Windows licence usually included in price |
| Broker-sponsored "free VPS" | USD 0 with volume conditions | usually 1 terminal, conditions apply |
At ~10 accounts per 8 GB VPS, infrastructure is roughly **USD 4–9 per account per month** before backups/monitoring. **No purchase was made.**

## 2. Credential management decision
Supabase Vault can store encrypted secrets, but any role able to read `vault.decrypted_secrets` (service role / database owner) can decrypt them. A compromise of the API or database would expose **every customer's broker password**. Threat model below ⇒ **recommendation: do NOT store broker passwords centrally in this phase.**
Options for the owner to decide (none implemented):
1. **Customer logs in once on their own terminal** (e.g. through a short-lived remote session) — MT5 stores the login locally on that VPS; APEX never sees it. *(recommended for start)*
2. Worker-local encryption (Windows DPAPI, per-VPS key) delivered via a one-time upload link — no central copy.
3. Central Vault (`credential_ref`) — only after a separate review, key-rotation plan and access logging.
The schema has **no password column**; logs never contain credentials; the frontend never asks for one.

## 3. Threat model (STRIDE summary)
| Threat | Example | Mitigation implemented | Remaining |
|---|---|---|---|
| Spoofing worker | attacker posts fake heartbeats | per-worker token (SHA-256 hash stored, shown once), rate limit | token theft from VPS disk → rotate/disable worker |
| Tampering assignments | worker claims another account | worker can only update its own assignments (DB function filter); assignment only by admin; UNIQUE per account | — |
| Repudiation | who assigned / disabled | audit log for create/assign/unassign/status | — |
| Info disclosure | worker metrics/customer list | RLS admin-only tables; no credentials stored | VPS compromise exposes the terminals on it |
| DoS | flood heartbeats | min-interval rate limit; capacity limits | needs shared rate-limit store when API scales out |
| Elevation | customer reaches worker API | worker endpoints need worker token; admin endpoints need admin role | — |
| Double execution | worker reconnects, replays | worker has no command path; bridge seq/idempotency/expiry (Phase 6) | — |
| Stale health shown as OK | worker silently dead | health derived from heartbeat age (>60 s DISCONNECTED); terminals then UNKNOWN | — |

## 4. What was built
- Migration `20261202000007_phase8_workers.sql`: `execution_workers`, `worker_assignments`, admin functions (create worker → token once, set status, assign/unassign with capacity + ACTIVE checks), `worker_heartbeat` (service_role), admin-only RLS, audit.
- API: `POST /v1/worker/heartbeat` (Worker token); admin `GET/POST /api/v1/admin/workers`, `PATCH …/{id}`, `POST/DELETE …/{id}/assignments`.
- `services/agent/apex_agent/supervisor.py`: supervisor loop, `SimulatedTerminalDriver` (tests), `WindowsTerminalDriver` (**UNTESTED skeleton**, refuses to run without explicit configuration), restart with backoff and max-restart → FAILED, capacity guard, CPU/RAM metrics.
- Admin UI `/admin/workers`.

## 5. Runbooks
**Provisioning (needs your approval + paid VPS):** create Windows VPS → install MT5 portable per account in `C:\apex\terminals\<account_id>` → install Python 3.12 + `services/agent` → APEX admin creates worker (copy token once) → set `APEX_WORKER_TOKEN` as a Windows user env var (not in files) → run supervisor as a service (NSSM / Task Scheduler) → assign accounts in `/admin/workers` → customer logs into their terminal once (option 1) → create bridge token per account.
**Recovery:** worker DISCONNECTED > 5 min → RDP in, check service; supervisor restarts dead terminals automatically (max 5, backoff); if VPS lost: create new worker, re-assign accounts (unique constraint forces explicit move), customers re-login, rotate bridge tokens.
**Backup:** terminal folders hold only MT5 config/logs (no APEX secrets besides the bridge token) — snapshot VPS weekly; database backups per Phase 10 doc.
**Incident response:** suspected compromise → `/admin/workers` set DISABLED (heartbeats rejected) → revoke all bridge tokens of its accounts → customers change broker passwords → rebuild VPS from clean image → audit log review.
**Decommissioning:** set DRAINING (no new assignments) → move accounts → set DISABLED → wipe VPS disk → token is dead because worker is disabled; `decommissioned_at` recorded.

## 6. Approval needed before any real use
Buying a VPS, choosing provider/region, credential option (§2), and a demo-only pilot with one account.
