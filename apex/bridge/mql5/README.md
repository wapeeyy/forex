# APEX Bridge (MQL5)

| Fail | Guna |
|---|---|
| `ApexBridgeReadOnly.mq5` | EA bridge baca-sahaja: heartbeat, akaun, posisi → APEX. Tiada arahan. |
| `ApexBridgeControl.mq5` | Bridge + arahan PAUSE / SAFE_STOP / RESUME (tiada CLOSE_ALL, tiada order). |
| `ApexBridgeCommon.mqh`, `ApexCommands.mqh` | include untuk kedua-dua bridge. |
| `ApexEaHook.mqh` | hook untuk EA strategi (salin ke `MQL5\Include\Apex\`). Lihat `HOOK-INTEGRATION.md`. |

EA strategi yang sudah ada hook: `ea/WallStreet_SuperScalp_v1.6.mq5` (Paatik Apex EA v1.6) dan template
`ea/templates/ApexEA_Template.mq5`.

## Setting wajib untuk ujian DEMO
Pada terminal MT5 **akaun DEMO** yang sama:

| EA | Input | Nilai |
|---|---|---|
| `ApexBridgeControl` (carta lain) | `InpEnableCommands` | **true** (tanpa ini EA tak terima arahan dan fail-safe sekat entri) |
| `ApexBridgeControl` | `InpEnableTrading` | **false** (lalai). `true` hanya jika pemilik akaun mahu order MANUAL dari APEX dilaksanakan di terminal ini |
| Paatik Apex EA v1.6 / EA dari template | `InpApexControl` | **true** |

Juga: Tools → Options → Expert Advisors → *Allow WebRequest* untuk URL API APEX (bridge sahaja).
Langkah penuh: `apex/docs/EA-DEMO-TEST-CHECKLIST.md`.

Live trading kekal **OFF** (`APEX_LIVE_TRADING_ENABLED=false`). Jangan guna akaun live.
