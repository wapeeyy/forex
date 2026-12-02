# Strategy-EA hook (v2)

- Hook: `ApexEaHook.mqh` → salin ke `MQL5\Include\Apex\ApexEaHook.mqh`.
- EA sedia ada: `ea/WallStreet_SuperScalp_v1.6.mq5` sudah ada hook (patch 0001+0002 di-apply, lihat `ea/patches/README.md`).
- EA baru: guna `ea/templates/ApexEA_Template.mq5` (lihat `ea/templates/README.md`).

## Aliran arahan (PAUSE / SAFE_STOP / RESUME)
1. App → API → `ea_commands` PENDING.
2. `ApexBridgeControl` poll → ACKNOWLEDGED → tulis `REQ_MODE` + `REQ_SEQ` (PAUSE/SAFE_STOP juga `ENTRIES=0` serta-merta).
3. Hook dalam EA (`ApexHookTick`) apply mode; SAFE_STOP: EA batal pending order sendiri.
4. Panggilan hook seterusnya tulis `ACK_MODE` + `ACK_SEQ` (SAFE_STOP: hanya bila tiada pending order EA tinggal).
5. Bridge nampak `ACK_SEQ` → CONFIRMED dengan `ea_ack=<seq>`. Tiada ack dalam `InpEaAckTimeoutSec` → FAILED `ea_no_ack`.
6. Database menolak CONFIRMED tanpa `ea_ack=<seq>` yang sama (`ea_ack_required`, migration 20261202000010).

## Fail-safe
Hook sekat entri baru jika `BRIDGE_TS` (ditulis oleh bridge selepas heartbeat berjaya, hanya bila arahan ON) tiada
atau lebih lama dari `InpApexStaleSec`. Posisi terbuka terus diurus oleh EA. Strategy Tester: kawalan dilangkau.

## GlobalVariables (`APEX_<login>_*`)
| Nama | Penulis | Maksud |
|---|---|---|
| REQ_MODE, REQ_SEQ | bridge | mode diminta (1 RUN, 2 PAUSE, 3 SAFE_STOP) |
| ENTRIES | bridge (0 pada henti) / hook | entri dibenarkan |
| BRIDGE_TS | bridge | masa terakhir sambungan APEX berjaya |
| MODE, EA_STATE, HOOK_TS | hook | mode yang diapply + heartbeat hook |
| ACK_MODE, ACK_SEQ | hook | pengesahan EA |
| RISK_* | bridge | had risiko tempatan (Phase 7) |
