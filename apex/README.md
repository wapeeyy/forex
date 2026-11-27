# APEX

Premium trading platform for MetaTrader 5 — AUTO (EA control), INDICATOR and MANUAL modes.

> **Status: Phase 1 — Foundation.** Public website, design system and API skeleton. **No live trading. No real data.**
> See [`docs/PHASE-1-REPORT.md`](docs/PHASE-1-REPORT.md) and [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Run locally
Requirements: Node 20+, Python 3.11+.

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
3. Add `NEXT_PUBLIC_SITE_URL` = your Vercel URL under Settings → Environment Variables.

## Environment variables
Copy `.env.example`. Only `NEXT_PUBLIC_*` values may reach the browser. Service-role keys, broker credentials and agent secrets stay server-side.

## Pages
`/` `/product` `/features` `/pricing` `/about` `/faq` `/login` `/register` `/design-system`

## Safety rules baked in
- EA shown as RUNNING only from a fresh, broker-connected heartbeat (`apps/web/lib/status.ts`).
- All simulated numbers carry a "Demo data — not live" label.
- `APEX_LIVE_TRADING_ENABLED=false` by default.
