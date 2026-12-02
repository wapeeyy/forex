# Buat EA baru dari template APEX

> **Ini SATU-SATUNYA cara membuat EA baru.** Setiap `.mq5` di bawah `ea/` diperiksa oleh CI
> (`apex/services/api/tests/test_repo_guards.py`): hook mesti ada, setiap entri mesti melalui `ApexEntriesAllowed`,
> SAFE_STOP dikendalikan, dan penanda `APEX: JANGAN buang` dari template mesti kekal. EA yang tidak patuh = CI gagal.

Template: `ApexEA_Template.mq5`. Hook: `apex/bridge/mql5/ApexEaHook.mqh`.

## Langkah di MetaEditor
1. MT5 → **File → Open Data Folder**. Buka `MQL5\Include\`, buat folder `Apex`, salin `ApexEaHook.mqh` ke dalamnya
   (`MQL5\Include\Apex\ApexEaHook.mqh`). Sekali sahaja untuk setiap terminal.
2. Salin `ApexEA_Template.mq5` ke `MQL5\Experts\`, tukar nama (cth `Paatik_Breakout_v1.mq5`).
3. Buka dalam MetaEditor. Tukar:
   - `#define APEX_EA_ID "..."` → ID unik EA ini (huruf besar dan `_`, cth `PAATIK_BREAKOUT_10`).
   - `InpMagic` → nombor unik (jangan sama dengan EA lain).
4. Tulis strategi **hanya** dalam bahagian `// YOUR STRATEGY HERE`:
   - isyarat dalam `OnTick()` (set `signal = 1` / `-1`),
   - trailing/exit dalam `ManagePositions()`,
   - indikator dalam `OnInit()` / `OnDeinit()`.
5. Buka trade **hanya** melalui `OpenEntry()` (market) atau `OpenPendingEntry()` (pending).
   Jangan panggil `trade.Buy/Sell`, `OrderSend` atau `trade.BuyLimit...` di tempat lain.
6. Tekan **Compile** (F7). Mesti 0 error.
7. Uji dahulu dalam **Strategy Tester** (APEX dilangkau dalam tester), kemudian di **akaun DEMO** bersama
   `ApexBridgeControl` (InpEnableCommands = true) pada terminal yang sama.

## Baris yang TIDAK BOLEH dibuang (bertanda `// APEX: JANGAN buang`)
| Baris | Sebab |
|---|---|
| `#include <Apex\ApexEaHook.mqh>` | hook APEX |
| `ApexHookInit(APEX_EA_ID, InpMagic);` dalam `OnInit` | daftar EA |
| `EventSetTimer(1);` | hook berjalan walaupun pasaran senyap |
| `ApexHookTick();` dalam `OnTick` **dan** `OnTimer` | terima arahan + hantar pengesahan (ack) ke APEX |
| `if(ApexSafeStopActive()) CancelOwnPendingOrders();` | SAFE_STOP batal pending order EA ini |
| `if(!ApexEntriesAllowed(lot, why)) ...` sebelum setiap order baru | PAUSE / SAFE_STOP / fail-safe |
| fungsi `CancelOwnPendingOrders()` | digunakan oleh SAFE_STOP |

Input `InpApexControl` mesti kekal `true` untuk akaun yang dikawal APEX.

## Apa berlaku bagi setiap arahan
| Arahan | Entri baru | Pending order EA | Posisi terbuka |
|---|---|---|---|
| PAUSE | disekat | kekal | diurus seperti biasa (SL/TP kekal) |
| SAFE_STOP | disekat | dibatalkan | diurus hingga tutup sendiri — **tidak ditutup oleh APEX** |
| RESUME / START | dibenarkan | — | — |
| APEX tiada sambungan > `InpApexStaleSec` (30 s) | disekat (fail-safe, sebab dilog) | kekal | diurus seperti biasa |

UI APEX hanya tunjuk **"Confirmed by EA"** selepas hook dalam EA menulis pengesahan (`ACK_SEQ`). Jika EA tiada
hook atau tidak berjalan, arahan menjadi **FAILED – ea_no_ack** dalam 30 s.

## Had yang perlu tahu
- Beberapa EA pada akaun yang sama semua patuh arahan, tetapi pengesahan dikira dari EA pertama yang apply.
- Dalam Strategy Tester tiada bridge, jadi kawalan APEX dilangkau (hanya dalam tester).
- Fail MQL5 ini belum di-compile di sini (MetaEditor tiada dalam CI). Compile dan uji demo dahulu.
