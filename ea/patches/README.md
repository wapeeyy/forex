# EA patches — MENUNGGU KELULUSAN (belum di-apply)

`ea/WallStreet_SuperScalp_v1.6.mq5` belum diubah dari segi logik order/entri. Yang sudah diubah hanya
header (Paatik Apex EA v1.6 - (c) Paatik Worldwide), copyright, dan default `UseWebPanel = false`,
`UseTelegram = false`.

| Patch | Isi | Kesan pada logik |
|---|---|---|
| `0001-apex-hook-entry-gate.patch` | `#include <Apex\ApexEaHook.mqh>`, `ApexHookInit` dalam OnInit, `ApexHookTick` dalam OnTick + OnTimer, gate `ApexEntriesAllowed` sebelum **satu-satunya** order baru (`trade.Buy/Sell` dalam `OpenScalpLayer` — L1 dan layer), SAFE_STOP kosongkan `pendingDir`, panel web lama tolak semua arahan bila `InpApexControl = true`, baris status APEX di dashboard | entri baru (L1 + layer) disekat bila PAUSE / SAFE_STOP / APEX senyap. Pengurusan basket, SL/TP, trailing, CloseAll had harian/mingguan/rollover **tidak berubah** |
| `0002-remove-legacy-web-panel.patch` (atas 0001) | buang terus `/api/ea/sync`: WebSync, WebExec, WebOpen, WebClose, input kumpulan 15, event web, `webPaused` | jeda lama dari web (`webPaused`) tidak lagi menyekat entri — APEX sahaja yang mengawal |

EA ini tiada pending order broker (`pendingDir` ialah entri tertangguh dalaman), jadi SAFE_STOP hanya kosongkan itu.

## Apply (selepas lulus)
```bash
git apply ea/patches/0001-apex-hook-entry-gate.patch
git apply ea/patches/0002-remove-legacy-web-panel.patch   # pilihan
```
Kemudian salin `apex/bridge/mql5/ApexEaHook.mqh` ke `MQL5\Include\Apex\` dan compile di MetaEditor.
Ujian statik `services/api/tests/test_ea_hook_static.py` apply kedua-dua patch pada salinan sementara dan semak setiap order dijaga.
