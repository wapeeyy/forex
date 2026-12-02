# APEX — Technical Architecture

Status: **Phase 1 (Foundation) and Phase 2 (Authentication & Database) delivered.** Phase 2 details: [AUTH-AND-DATABASE.md](AUTH-AND-DATABASE.md). Everything below Phase 1 is a design, not an implementation, and is labelled as such.

---

## 1. System overview

```
iPhone (PWA) / Browser
        │  HTTPS (TLS), Supabase JWT
        ▼
APEX Frontend ─ Next.js on Vercel (no secrets, anon key only)
        │  REST + WebSocket, JWT
        ▼
APEX Backend ─ FastAPI  (auth check · RBAC · validation · rate limit · risk engine)
        │                 └── Supabase Postgres (RLS) — source of truth
        ▼
Command Service ─ trading_commands table + queue (unique id, idempotency key, TTL)
        │  HTTPS, per-account agent token (hashed in DB), HMAC-signed payloads
        ▼
Execution Agent ─ one per MT5 terminal; pulls commands, pushes heartbeats/snapshots
        │  local only (WebRequest loopback or file/pipe)
        ▼
MT5 Terminal ─ one terminal instance per broker account (never shared)
        │
        ▼
APEX Bridge (MQL5 include) + owner's EA (strategy untouched)
        │
        ▼
Broker trade server
```

### Key decisions

| Decision | Choice | Why |
|---|---|---|
| Transport EA → cloud | **MQL5 `WebRequest` polling (2–3 s)** | Works on Windows *and* on MT5-for-Mac (Wine-based). Already proven by the owner's EA v1.6 (`/api/ea/sync`). No inbound ports on the VPS. |
| Python `MetaTrader5` package | **Not used on Mac** | It talks to `terminal64.exe` via Windows IPC; it cannot reach the Mac terminal. Optional later on Windows VPS workers only. |
| Execution agent (Phase 5) | Bridge talks **directly** to the APEX backend over HTTPS; a separate agent process is optional | On Mac/Wine a sidecar adds a failure point. On the Windows VPS (Phase 8) the agent becomes a supervisor: starts/restarts terminals, reports CPU/RAM, relays heartbeats. |
| State truth | **Terminal-reported only** | UI derives EA status from the last heartbeat (`apps/web/lib/status.ts`). Stale > 15 s → UNKNOWN, > 60 s → DISCONNECTED. Never RUNNING because a button was pressed. |
| Idempotency | Monotonic `command_seq` per account + UUID `idempotency_key` | Mirrors v1.6 (`id <= webLastCmd → skip`), stored in MT5 GlobalVariables so a terminal restart cannot replay a trade. |
| Safety when cloud is down | EA keeps local limits (daily loss, max lots, max positions) | Cloud loss must never disable SL/TP/basket management. |
| Auth | Supabase Auth (email + password, later passkeys/2FA) | Free tier, RLS integrates with Postgres. |
| DB access | Backend uses service role **server-side only**; browser uses anon key + RLS | Secrets never reach the client. |

### EA command protocol (design — implemented in Phase 5/6)

`POST /v1/agent/sync` (header `Authorization: Agent <token>`, body HMAC in `X-APEX-Signature`)

```jsonc
// request from Bridge
{ "account_id": "uuid", "after_seq": 41,
  "heartbeat": { "state": "RUNNING|PAUSED|STOPPED|ERROR", "broker_connected": true,
                 "terminal_build": 5000, "ts": "2026-11-27T10:00:00Z" },
  "snapshot": { "balance": 0, "equity": 0, "margin": 0, "free_margin": 0, "positions": [] },
  "acks": [ { "seq": 41, "status": "CONFIRMED|FAILED", "result": "…", "error_code": 0 } ],
  "events": [ … ] }
// response
{ "commands": [ { "seq": 42, "id": "uuid", "type": "PAUSE", "params": {}, "expires_at": "…" } ] }
```

Command states: `PENDING → ACKNOWLEDGED → EXECUTING → CONFIRMED | FAILED | EXPIRED`.
Commands past `expires_at` are never executed (bridge checks too).

Safe-stop policy: **STOP** = no new entries, protective management stays on, positions untouched, EA reports STOPPED. **CLOSE ALL** is a separate, confirmed command, scoped to the EA's magic number on that account. **EMERGENCY STOP** = STOP + cancel pending orders, top priority.

---

## 2. Folder structure

```
apex/
├── README.md
├── .env.example                  placeholders only
├── apps/
│   └── web/                      Next.js 15 · React 19 · TS · Tailwind 4 · shadcn/ui · Lucide   [Phase 1 ✔]
│       ├── app/                  routes: / product features pricing about faq login register design-system
│       │   ├── (app)/            authenticated terminal — Phase 2–4
│       │   └── (admin)/          admin panel — Phase 2+
│       ├── components/ui/        shadcn-style primitives (button, card, badge, input, accordion, sheet…)
│       ├── components/site/      marketing + shared (header, footer, status-badge, demo-label…)
│       ├── lib/                  status rules, demo data, site config
│       └── tests/                unit (vitest) · e2e (playwright smoke)
├── services/
│   ├── api/                      FastAPI backend                                               [Phase 1 skeleton ✔]
│   │   ├── app/                  main, config  → routers/, services/, models/ from Phase 2
│   │   └── tests/
│   └── agent/                    execution agent / VPS supervisor                              [Phase 5/8]
├── bridge/
│   └── mql5/                     ApexBridge.mqh include + integration guide                    [Phase 5]
├── supabase/
│   ├── migrations/               SQL schema + RLS                                              [Phase 2 ✔]
│   ├── local/                    docker compose: Postgres + Auth + PostgREST + Mailpit         [Phase 2 ✔]
│   └── tests/                    RLS + auth flow tests (pytest)                                [Phase 2 ✔]
└── docs/                         architecture, phase reports, protocol, deployment
```

---

## 3. Database design

> Phase 2 implemented: profiles, user_roles, subscriptions, broker_accounts, audit_logs, notifications, risk_profiles — see AUTH-AND-DATABASE.md (the actual schema supersedes the draft below where they differ, e.g. roles live in `user_roles`, not `profiles`). The remaining tables are planned for later phases.

All tables: `id uuid pk default gen_random_uuid()`, `created_at`, `updated_at`, RLS **enabled**.

| Table | Key columns | RLS rule |
|---|---|---|
| profiles | user_id → auth.users, role (`user`/`admin`), display_name | own row; admin all |
| subscriptions | user_id, plan (`standard`/`ib`), status, period_end, provider_ref | own read; writes server-only |
| broker_accounts | user_id, broker, login, server, is_demo, ib_verified, credential_ref (vault) | own |
| execution_workers | host, region, capacity, last_heartbeat_at, status | admin only |
| ea_catalog | name, version, magic | read all |
| ea_instances | broker_account_id, ea_catalog_id, worker_id, reported_state, last_heartbeat_at | via account owner |
| ea_configurations | ea_instance_id, params jsonb, version | via owner; insert creates new version |
| trading_commands | user_id, broker_account_id, seq, idempotency_key **unique**, type, params, status, result, error, expires_at | own read/insert; status updates server-only |
| positions | broker_account_id, ticket, symbol, side, volume, sl, tp, profit | via owner; writes server-only |
| trade_history | as positions + close data | via owner |
| risk_profiles | broker_account_id, risk_per_trade, max_daily_loss, max_positions, max_dd, max_lot, max_exposure | via owner |
| account_snapshots | broker_account_id, balance, equity, margin, free_margin, ts | via owner |
| notifications | user_id, kind, payload, read_at | own |
| audit_logs | actor_id, action, entity, before, after, ip | admin read; append-only |

Broker passwords: avoided entirely in the Mac/self-hosted model (the user logs into MT5 themselves). For VPS workers (Phase 8) they are stored in **Supabase Vault** (pgsodium) referenced by `credential_ref`, decrypted only by the worker provisioner.

---

## 4. Technical risks & compatibility limits

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| 1 | **MT5 for Mac** runs under Wine/CrossOver; Python `MetaTrader5` pkg won't work | High | WebRequest bridge (already working in EA v1.6). Re-test on owner's Mac with the new endpoint. |
| 2 | MT5 must allow `WebRequest` for the APEX URL | Medium | Documented setup step; bridge prints a clear message (error 4014). |
| 3 | Mac sleeps / closes lid → EA offline | High | Shown as DISCONNECTED. Production accounts should run on the VPS (Phase 8). |
| 4 | WebRequest is synchronous and only runs from `OnTimer`/`OnTick` — **not** in indicators | Medium | Bridge runs inside the EA's `OnTimer`, 2.5 s timeout, back-off on failure. |
| 5 | Latency: polling every 2–3 s | Low | Acceptable for control commands; not for HFT. WebSocket only between backend and browser. |
| 6 | Shared VPS: MT5 is Windows-only, ~300–500 MB RAM per terminal | Cost | Capacity planning per worker (≈ 8–12 terminals per 8 GB VPS). Portable mode, one data folder per account. |
| 7 | Broker ToS / regulatory (managing third-party accounts, signals) | Legal | Software-only positioning; users control their own accounts; legal review before paid launch. |
| 8 | Market data licensing for charts | Medium | Use broker prices streamed from the user's own terminal, or a licensed feed; label simulated data. |
| 9 | Duplicate execution on retries | High | Unique idempotency key + monotonic seq + bridge-side persisted last seq. |
| 10 | Vercel/Supabase free tiers pause on inactivity | Low | Supabase free pauses after 7 days idle — fine for dev, upgrade at launch. |

---

## 5. Building with Claude Web (no Claude Code)

1. All code lives in GitHub (`wapeeyy/forex`, folder `apex/`). Each phase is delivered as a **ZIP + Git branch**.
2. To continue a phase in Claude Web: upload the latest ZIP (or connect the GitHub repo) and say *"Continue APEX Phase N"*. Claude returns full files with exact paths.
3. Vercel deploys automatically from GitHub — no local tooling needed to preview the site.
4. Things only the owner can do: create Supabase/Vercel accounts, paste keys into their dashboards, compile the EA in MetaEditor on the Mac, allow WebRequest, and approve any real-money step.
5. Never paste broker passwords or service-role keys into a chat.

---

## 6. Cost: RM0 vs paid

| Item | RM0? | Notes |
|---|---|---|
| GitHub repo, CI (Actions) | ✅ | free for this size |
| Vercel Hobby (frontend) | ✅ | non-commercial; **Pro (~USD 20/mo) required once you charge customers** |
| Supabase Free (DB + Auth) | ✅ | 500 MB DB, pauses when idle |
| FastAPI hosting | ✅ dev | Render/Fly/Koyeb free tiers (cold starts). Paid ~USD 5–7/mo for always-on |
| MT5 on owner's Mac | ✅ | demo accounts free |
| Charts (Lightweight Charts, Apache-2.0) | ✅ | attribution required |
| Shared Windows VPS for MT5 workers | ❌ | ~USD 10–40/mo per VPS depending on RAM |
| Payment provider (Stripe / Billplz / ToyyibPay) | per-transaction | no monthly fee options exist |
| Domain name | ❌ | ~RM 50/yr |
| Push notifications (Web Push) | ✅ | VAPID keys, free |

---

## 7. Roadmap & current deliverable

| Phase | Scope | State |
|---|---|---|
| 1 | Repo structure, frontend setup, design system, homepage, responsive nav, public pages, API skeleton | **Done — see PHASE-1-REPORT.md** |
| 2 | Supabase, auth, profiles, protected routes, schema, RLS + isolation tests | **Done (local Supabase stack) — see PHASE-2-REPORT.md; hosted project setup pending owner** |
| 3 | Dashboard UI with labelled demo data | Done |
| 4 | AUTO / INDICATOR / MANUAL interfaces | Done (execution disabled) |
| 5 | Mac MT5 validation, read-only bridge | Done with simulator — MT5 untested |
| 6 | EA command system + confirmations | Done with simulator — hook not approved |
| 7 | Risk engine | Done with simulator |
| 8 | Shared VPS workers | Mock only — no VPS |
| 9 | Subscriptions + IB | Mock provider — prices pending owner |
| 10 | Security audit + gate | Done — gate NOT READY |
