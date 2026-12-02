# APEX

Premium trading platform for MetaTrader 5 — AUTO (EA control), INDICATOR and MANUAL modes.

> **Status: private beta, demo accounts only (Phases 0–10 built).** Auth with admin TOTP, RLS everywhere, MT5 bridge
> (read-only + PAUSE / SAFE_STOP / RESUME confirmed by the EA), risk engine, workers, subscriptions (mock). **Live trading OFF.**
> See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), [`docs/SECURITY-EXTRAS.md`](docs/SECURITY-EXTRAS.md), [`docs/LIVE-TRADING-GATE.md`](docs/LIVE-TRADING-GATE.md),
> [`docs/EA-DEMO-TEST-CHECKLIST.md`](docs/EA-DEMO-TEST-CHECKLIST.md).

## Run locally
Requirements: Node 20+, Python 3.11+, Docker (for the local Supabase stack).
Full Phase 2 setup and test commands: [`docs/AUTH-AND-DATABASE.md` §9](docs/AUTH-AND-DATABASE.md#9-local-development--tests).

```bash
# frontend
cd apps/web
npm install
npm run dev            # http://localhost:3000
npm test               # unit tests
npm run build && npm start   # then: npm run test:e2e  (needs Playwright installed)

# backend
cd services/api
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload   # http://localhost:8000/docs
pytest
```

## Deploy the frontend (free, no terminal needed)
1. vercel.com → Add New → Project → import `wapeeyy/forex`.
2. **Root Directory**: `apex/apps/web`. Framework: Next.js. Deploy.
3. Add `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` under Settings → Environment Variables.
4. Configure Supabase as in [`docs/AUTH-AND-DATABASE.md` §8](docs/AUTH-AND-DATABASE.md#8-setting-up-hosted-supabase-owner-actions).

## Environment variables
Copy `.env.example`. Only `NEXT_PUBLIC_*` values may reach the browser. Service-role keys, broker credentials and agent secrets stay server-side.

## Pages
Public: `/` `/product` `/features` `/pricing` `/about` `/faq` `/design-system`
Auth: `/login` `/register` `/forgot-password` `/reset-password` `/verify-email` `/unauthorized`
Customer: `/app/dashboard` `/app/auto` `/app/indicator` `/app/manual` `/app/accounts` `/app/profile` `/app/settings`
Admin: `/admin/dashboard` `/admin/users` `/admin/users/[id]` `/admin/settings`

## Safety rules baked in
- EA shown as RUNNING only from a fresh, broker-connected heartbeat (`apps/web/lib/status.ts`).
- All simulated numbers carry a "Demo data — not live" label.
- `APEX_LIVE_TRADING_ENABLED=false` by default.
