# EA patches — SUDAH DI-APPLY (diluluskan pemilik, 2026-12-02)

Kedua-dua patch sudah di-apply pada `ea/WallStreet_SuperScalp_v1.6.mq5`. Fail patch disimpan sebagai rekod sahaja —
**jangan apply semula**.

| Patch | Isi |
|---|---|
| `0001-apex-hook-entry-gate.patch` | `#include <Apex\ApexEaHook.mqh>`, `ApexHookInit` (OnInit), `ApexHookTick` (OnTick + OnTimer), gate `ApexEntriesAllowed` sebelum satu-satunya order baru (`trade.Buy/Sell` dalam `OpenScalpLayer`), SAFE_STOP kosongkan `pendingDir`, status APEX di dashboard |
| `0002-remove-legacy-web-panel.patch` | buang `/api/ea/sync` (WebSync/WebExec/WebOpen/WebClose, input kumpulan 15, event web, `webPaused`) |

Selepas apply: semakan GlobalVariable lama `WSS_<login>_WEB_PAUSE` juga dibuang; OnInit memadam GV itu sekali
(tiada sisa). Pengurusan basket, SL/TP, trailing, CloseAll had harian/mingguan **tidak berubah** (diuji:
`services/api/tests/test_ea_hook_static.py::test_ea_protective_management_identical_to_pre_patch`).

## 0003 — MENUNGGU KELULUSAN (belum di-apply)
`0003-hook-ea-licence-gate.patch` — semakan lesen EA di hook + bridge (bahagian MQL5 bagi stub lesen server).
- Hook: tulis `R_<EA_ID>` setiap tick; `ApexEntriesAllowed` sekat entri jika bridge kata lesen dikuatkuasa (`LIC_ENF=1`)
  dan `L_<EA_ID>` tiada/tamat. Posisi sedia ada tetap diurus.
- Bridge: `SyncLicences()` setiap 5 min → `GET /v1/agent/license`.
- Flag server `ea_licensing` = **OFF** → server jawab `enforced=0` → hook tak sekat apa-apa. Tiada perubahan tingkah laku hari ini.
Apply: `git apply ea/patches/0003-hook-ea-licence-gate.patch` (selepas lulus), compile, uji demo.

## 0004 — APPLIED (diluluskan owner 2026-12-03)
`0004-bridge-manual-orders.patch` — MANUAL: `ApexBridgeControl` laksana OPEN_MARKET / CLOSE_POSITION / MODIFY_SLTP
hanya bila `InpEnableTrading=true` (lalai false). SL wajib, lot dihadkan (RISK_MAX_LOT), magic 888555, CONFIRMED hanya
dengan keputusan broker (`order=<ticket>`). Kod EA strategi tidak diubah. Belum di-compile dalam MT5 sebenar.
