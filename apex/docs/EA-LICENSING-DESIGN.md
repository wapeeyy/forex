# EA licensing — design (PROPOSAL, not built)

Status: design only. No schema applied, no payment built, no prices set. Draft SQL: `docs/proposals/ea_licensing.sql`.

## Model (owner's rule)
- Subscription active → **3 base EAs** included (customer chooses which, per account slot).
- Extra EAs → **add-on, bought once** (owner's example RM40; final price/currency = owner decision).
- Add-ons work **only while the subscription is active**. Subscription lapses → all EAs stop opening new entries
  (open positions stay managed, same as PAUSE).

## Schema changes (proposed)
| Table / function | Purpose |
|---|---|
| `ea_products(id, code, name, tier BASE/ADDON, price_minor NULL, currency)` | catalogue; `id` = `APEX_EA_ID` in the .mq5, `code` = number the hook stores |
| `ea_entitlements(user_id, ea_id, source PURCHASE/GRANT, payment_event, revoked_at)` | one-time add-on ownership; written only by the payment webhook / owner |
| `account_ea_slots(broker_account_id, ea_id)` | which EA runs on which account; max 3 BASE per user |
| `bridge_ea_license(token_hash, ea_code)` | server decision, service-role only (same pattern as other bridge functions) |
| API `GET /v1/agent/license?ea=<code>` | bridge asks for each EA running in its terminal |

## Flow
```
EA (hook) ──GV APEX_<login>_EA_<code>_TS──▶ Bridge ──Agent token──▶ API ──▶ bridge_ea_license()
   ▲                                          │                            (account + subscription + ownership)
   └──── GV APEX_<login>_LIC_<code> = valid_until (epoch) ◀──────────────────┘
EA: ApexEntriesAllowed() also requires LIC_<code> > now  → otherwise "APEX: lesen tidak sah" (entries blocked)
```
1. `ApexHookInit(eaId, magic)` writes `EA_<code>_TS` every tick so the bridge knows which EAs run.
2. Bridge calls `/v1/agent/license` every 5 min for each code; writes `LIC_<code>` = `valid_until` (max 24 h ahead).
3. Hook refuses new entries if `LIC_<code>` is missing/expired. Positions always stay managed.
4. Bridge heartbeat reports running EA codes + position magics; API flags accounts running an EA they don't own
   (`ea.unlicensed_detected` audit + admin alert).

## Why a shared .ex5 is not free
- The licence is tied to the **broker account** via its bridge token (token ↔ one account, SHA-256 stored), checked
  **server-side** against subscription + ownership. Copying the .ex5 to another account gives no `LIC_<code>`.
- Without a bridge token the fail-safe already blocks entries (no `BRIDGE_TS`).
- Limits, honestly: anything in the terminal can be tampered with by a determined user (setting GlobalVariables by
  script, decompiling the .ex5). Mitigations, in order of cost:
  1. Server-side detection from the heartbeat (unlicensed EA magic trading) → admin action / disable account. **Recommended first.**
  2. Signed licence value (HMAC/asymmetric over `login|server|ea_code|valid_until`) verified in the hook — raises the bar; MQL5 has no built-in RSA/Ed25519, so this needs a small verified library.
  3. Run EAs only on APEX-managed VPS workers (Phase 8) for paid tiers — customer never gets the .ex5.

## Owner decisions needed
Base EA list, add-on prices + currency, what happens to add-ons on plan downgrade, refund policy, grace period after
a failed renewal (proposal: 0 h for new entries), whether licence check is enforced before or after payments go live.
