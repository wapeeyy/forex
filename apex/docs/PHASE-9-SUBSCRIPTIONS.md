# Phase 9 — Subscriptions & IB discount

## Existing structure reviewed
Phase 2 `subscriptions` (plan standard/ib_partner, status, period) — read-only for customers, written server-side only. Kept and extended; no data model replaced.

## Built
- Migration `20261202000008_phase9_subscriptions.sql`:
  - `subscription_plans` (standard, ib_partner): **price_minor / currency NULL, is_available = false** — a plan cannot be made available without a price (CHECK). Only the owner can change plans (`owner_set_plan`, audited).
  - Features per plan follow the Phase 1 pricing copy (`bridge`, `ea_commands`, `max_broker_accounts: 1`) — **owner to confirm**.
  - Entitlements: `live_subscription`, `has_feature`; enforcement via `require_feature` inside `request_ea_command` and `create_bridge_token`, **only when owner flag `enforce_subscriptions` is ON (default OFF)**. Expired periods lose entitlements immediately by date; `expire_subscriptions()` tidies statuses.
  - IB: `ib_verifications` (customer submits once at a time; admin verifies after checking the broker partner portal; admins cannot verify their own request). The IB plan requires a VERIFIED record. **No discount percentage is stored** — the IB plan has its own owner-set price.
  - `payment_events` (unique provider + event_id → idempotent), `billing_transactions` (SUCCEEDED/FAILED, unique per provider ref + status), subscription status audit trigger.
  - `apply_payment_event` (service_role): validates plan availability, **amount + currency equal to the plan price**, IB requirement; success creates/extends (renewal from the later of now/expiry), failure → PAST_DUE, cancel → CANCELED; unknown types IGNORED; rejections recorded.
- API: `POST /v1/webhooks/mock` (only when `APEX_PAYMENTS_MODE=mock`; HMAC-SHA256 `t=…,v1=…` signature, 300 s tolerance, 64 KB limit, rate limit; any other provider → 404), `GET /api/v1/billing/plans`, `GET /api/v1/billing/me`, `POST /api/v1/billing/ib-verification`, `POST /api/v1/admin/ib-verifications/{id}/review`.
- Web: `/app/billing` (status, plans with "Not set by owner yet", disabled Subscribe — *Belum tersedia*, IB request, transactions), `/admin/billing` (plans, IB review with confirmation, sandbox events).

## Tests (executed)
11 API/integration tests: no invented prices, owner-only plans, webhook disabled by default, missing/wrong/expired/tampered signatures, idempotent replay, amount/currency/plan/user rejections, failed → PAST_DUE → recovery extends, cancel, IB gate + admin review (not self), customer cannot write subscriptions/transactions/IB status or read others' data, entitlement flag + expiry.

## Owner decisions still required
1. Price and currency of Standard and IB plans (and whether IB = fixed price or % off).
2. Payment provider (e.g. Billplz / ToyyibPay / Stripe), country, currency, fees, refund & cancellation policy, tax/invoice requirements.
3. Feature list per plan (current = Phase 1 copy) and number of MT5 accounts per plan.
4. Whether to switch `enforce_subscriptions` ON (only after a plan can actually be bought).
5. IB terms: which brokers/partner codes, re-verification frequency, what happens if the client leaves the IB.

## Not done / risks
No real provider, no checkout page, no invoices/receipts, no proration on plan change, no dunning emails, no refunds flow. The mock webhook must never be enabled in production (`APEX_PAYMENTS_MODE` defaults to `disabled`).
