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
