//+------------------------------------------------------------------+
//|                   WallStreet_SuperScalp_v1.6.mq5                 |
//|   v1.6: isyarat ke website bawa pelan dagangan EA (entri, SL     |
//|         basket, TP 2xATR, trailing) untuk app pelanggan.        |
//|   v1.5: PANEL WEB - status, isyarat & aktiviti dihantar ke      |
//|         website. Arahan BUY/SELL/TUTUP/JEDA dari website       |
//|         dibaca & dilaksana EA (lot/SL/layer ikut EA). Logik     |
//|         isyarat & pengurusan basket sama dengan v1.4.           |
//|   v1.4: SCALP BERLAPIS (mod B): H1 bias -> M15 trend + ADX ->    |
//|         M5 pullback ke EMA21 -> M1 pencetus. Mod A: M5+M15+H1   |
//|         sehala. H4 dibuang dari scalp. Trailing ikut ATR M5.     |
//|   v1.3: SL awal basket di SERVER sahaja (hard SL = SL rancangan, |
//|         HardSLBufferATR 0). EA tidak tutup pada SL sebelum SL    |
//|         diketatkan (trailing/BE/counter). Trailing kekal virtual. |
//|   v1.2: 6 layer dalam jarak SL basket 4 layer (SLPlanLayers),   |
//|         risiko semua layer 2.5%. Bunyi & popup laptop OFF       |
//|         (notifikasi melalui Telegram).                          |
//|   v1.1: NOTIFIKASI TELEGRAM (mesej + gambar chart, ringkasan    |
//|         harian). Logik dagangan sama dengan v1.0.               |
//|   Paatik Apex EA v1.6 - (c) Paatik Worldwide                     |
//|    - Isyarat M1, arah M15 + H1 + H4 (EMA21/50 + harga vs EMA21) |
//|    - Trailing virtual: +20 pip dari purata -> ikut harga 5 pip  |
//|    - Had entri 60/jam, permintaan 120/jam & 800/hari            |
//|    - Data hari/kitaran sendiri (WSS_), mingguan & permintaan    |
//|      harian dikongsi dengan v5.5.9, magic sama (888444)         |
//|    - JANGAN pasang serentak dengan WallStreet Ultra             |
//|------------------------------------------------------------------|
//|                          (asal) WallStreet_Ultra_v5.5.9          |
//|   v5.5.9: waktu entri default 07:00-03:00 MY                    |
//|   v5.5.8: LOT IKUT MODAL HARIAN - lot dasar = risiko basket     |
//|           (4 layer, ~2.5% modal hari), reset setiap hari.       |
//|           Had lot tetap 0.10/0.30 jadi AUTO (0 = ikut modal)    |
//|   v5.5.7: formula lot dasar hormati MaxLayerLot & MaxTotalLot   |
//|           (martingale 1x,2x,3x,4x sebenar, semua layer muat)    |
//|   v5.5.6: lot dasar dikira semula automatik bila setting lot    |
//|           berubah (tunggu tiada basket); lot basket disimpan    |
//|   v5.5.5: trailing ikut HARGA PURATA basket: +20 pip -> SL      |
//|           purata+10 pip, setiap +20 pip lagi SL naik 10 pip.    |
//|           4 layer. Break-even lama diganti.                     |
//|   v5.5.4: STEP TRAILING ikut harga L1 (20 pip -> SL +10 pip,    |
//|           setiap +10 pip SL naik 10 pip) hingga TP virtual      |
//|   v5.5.3: paparan sahaja - TP/SL virtual di dashboard + garisan |
//|           di chart, bug teks 'Label' dibetulkan                 |
//|   v5.5.2: layer basket dilaraskan automatik (3->2->1) supaya    |
//|           SL L1 muat dalam LayerRiskPct -> EA terus trade       |
//|   v5.5.1: kunci disahkan semula selepas semak deposit/withdraw  |
//|           serta-merta; kunci mingguan palsu dibuang automatik   |
//|   v5.5: SISTEM KITARAN                                           |
//|    - Untung kitaran +20% -> tutup semua, kunci, rehat, mula semula|
//|    - Rugi -5% daripada modal KITARAN -> berhenti hari ini        |
//|    - Untung hari +70% (dari modal pagi) -> berhenti hari ini     |
//|    - Kunci untung lama & sasaran mingguan dimatikan (default)    |
//|    - Amaran bunyi bila permintaan server hampir had              |
//|    - Default scalp: 3 layer, risiko 2.5%, TP 2.0 ATR,            |
//|      untung pantas 1%, entri 14:30-01:00 MY (London/NY)          |
//|   v5.4: NOTIFIKASI BUNYI sahaja (logik dagangan sama v5.3)       |
//|    - Bunyi BUY & SELL berbeza, popup Alert, push (pilihan)       |
//|    - Bunyi entri, basket tutup, amaran had/recovery/pemutus      |
//|   XAUUSD | Akaun Cent (Vantage) | Scalping Sahaja | Basket SL    |
//|   v3.7: perlindungan beban server                                |
//|   v5.0: isyarat berskor + trend M5, lot ikut modal harian        |
//|   v5.1/5.2: Volume Profile + dashboard kanan                     |
//|   v5.3:                                                          |
//|    - VIRTUAL SL/TP: hard SL kecemasan dipasang sekali semasa     |
//|      buka, TP/BE/trailing/counter diurus EA -> tiada modify      |
//|    - Jadual ikut WAKTU MALAYSIA: henti entri 3:00, tutup semua   |
//|      4:30, mula semula 7:00 (auto kira beza waktu server)        |
//|    - Had MINGGUAN (sasaran + rugi maksimum)                      |
//|    - Deposit/withdraw dikesan: had harian/mingguan tidak         |
//|      tercetus secara salah                                       |
//|    - Gap layer saiz emas (PIP_GOLD), trailing dibetulkan         |
//|    - Filter: berita USD, trend H1, +DI/-DI, Volume Profile,      |
//|      candle terlalu panjang. RSI/ADX/skor diketatkan             |
//|    - Time stop untuk basket rugi, recovery dikira ikut BASKET    |
//|    - Penutupan dilindungi (jeda lebih lama bila ralat serius)    |
//|    - Log CSV setiap basket (MQL5\Files\WSU_v53_<akaun>.csv)      |
//+------------------------------------------------------------------+
#property copyright "(c) Paatik Worldwide"
#property version   "1.60"
#include <Trade\Trade.mqh>

CTrade trade;   // scalp

enum ENUM_PIP_MODE
{
   PIP_ORIGINAL = 0,   // Formula kod asal (XAUUSD 2 digit: 1 pip = $0.01) - TIDAK disyorkan
   PIP_GOLD     = 1    // Pip emas standard (1 pip = $0.10) - disyorkan
};

enum ENUM_REQ
{
   REQ_OPEN   = 0,
   REQ_MODIFY = 1,
   REQ_CLOSE  = 2
};

enum ENUM_LOT_MODE
{
   LOT_RISK    = 0,   // Ikut risiko modal (% modal hari ini)
   LOT_CAPITAL = 1    // Ikut nilai modal (setiap X modal = 1 langkah lot), dihadkan risiko
};

enum ENUM_VP_MODE
{
   VP_ROLLING = 0,    // Rolling: N bar terakhir pada timeframe chart
   VP_TODAY   = 1     // Profile hari ini sahaja (mula 00:00 waktu server)
};

//=== 1. Risiko & Lot ===
input group "=== 1. Risiko & Lot ==="
input bool     UseRiskLot          = true;    // Lot dikira daripada modal + risiko (false = guna BaseLot tetap)
input double   RiskPerBasketPct    = 2.5;     // Risiko satu basket: % modal jika SEMUA layer terancang kena SL
input double   BaseLot             = 0.01;    // Lot asas tetap (hanya jika UseRiskLot = false)
input ENUM_LOT_MODE LotMode        = LOT_RISK; // Cara kira lot dasar (dikunci sehari, refresh esok)
input double   CapitalPerLotStep   = 1000.0;  // (LOT_CAPITAL) setiap x modal = 1 langkah lot
input double   MaxLayerLot         = 0.0;     // Lot maksimum satu layer. 0 = AUTO (ikut modal & risiko) - v5.5.8
input double   MaxTotalLot         = 0.0;     // Jumlah lot maksimum. 0 = AUTO (ikut modal & risiko) - v5.5.8
input double   MinMarginLevel      = 300.0;   // Tiada layer baru jika margin level < ini (%)
input double   MarginUsePct        = 60.0;    // Margin order baru maksimum % daripada free margin

//=== 2. Had Harian & Mingguan ===
input group "=== 2. Had Harian & Mingguan ==="
input double   DailyLossPct        = 5.0;     // v5.5: rugi % daripada modal KITARAN semasa -> tutup semua & berhenti hari ini
input bool     UseCycleLock        = true;    // v5.5: kunci untung setiap kitaran & mula kitaran baru
input double   CycleTargetPct      = 20.0;    // v5.5: untung kitaran % -> tutup semua, kunci, mula kitaran baru
input int      CyclePauseMin       = 5;       // v5.5: rehat (minit) selepas kunci kitaran sebelum entri baru
input double   DailyMaxTargetPct   = 70.0;    // v5.5: untung hari % (dari modal pagi) -> tutup semua & berhenti hari ini (0 = mati)
input bool     UseTrailLock        = false;   // Kunci untung lama (aktif selepas DailyTargetPct, tutup bila jatuh ke DailyLockPct)
input double   DailyTargetPct      = 2.0;     // (UseTrailLock) pencetus kunci untung lama %
input double   DailyLockPct        = 50.0;    // (UseTrailLock) tutup semua jika untung jatuh ke % ini daripada puncak
input double   BasketMaxLossPct    = 4.0;     // Tutup satu basket jika rugi floating % modal hari ini
input double   LayerRiskPct        = 4.0;     // Layer baru hanya jika rugi maksimum basket (di SL) <= % modal ini
input bool     UseWeeklyLimits     = true;    // Guna had mingguan (minggu bermula Isnin waktu server)
input double   WeeklyTargetPct     = 0.0;     // Sasaran untung seminggu % (0 = mati): capai -> tutup semua, berhenti sampai minggu depan
input double   WeeklyMaxLossPct    = 10.0;    // Rugi maksimum seminggu %: capai -> tutup semua, berhenti sampai minggu depan

//=== 3. Scalping (Basket 6 Layer, Martingale Linear) ===
input group "=== 3. Scalping ==="
input bool     UseScalp            = true;
input int      MaxScalpLayers      = 6;       // Maksimum layer scalp (dihadkan kod pada 6). v1.2 default 6
input int      SLPlanLayers        = 4;       // v1.2: jarak SL basket dikira macam x layer (layer lebih masuk dalam SL yang sama). 0 = ikut MaxScalpLayers
input double   Scalp_TP_ATR        = 2.0;     // TP = x ATR(M5) dari harga purata basket
input double   Scalp_SL_ATR        = 1.5;     // SL basket = x ATR(M5) di bawah layer terakhir
input bool     TrigCross           = true;    // Pencetus 1: MA9/MA21 cross
input bool     TrigPullback        = true;    // Pencetus 2: pullback ke MA9 dalam trend
input bool     TrigBreakout        = true;    // Pencetus 3: breakout high/low 10 bar
input int      BreakoutBars        = 10;

//=== 3b. Gap Layer Scalp Dinamik ===
input group "=== 3b. Gap Layer Scalp (Dinamik ikut kelajuan candle) ==="
input int      GridMinPips         = 15;      // Gap minimum (candle perlahan)
input int      GridMaxPips         = 40;      // Gap maksimum (candle laju)
input double   GridSpeedSlow       = 0.8;     // Nisbah kelajuan candle <= ini -> gap minimum
input double   GridSpeedFast       = 2.5;     // Nisbah kelajuan candle >= ini -> gap maksimum
input ENUM_PIP_MODE GridPipMode    = PIP_GOLD; // Unit pip untuk gap layer (PIP_GOLD: 15-40 pip = $1.5-$4)

//=== 3c. Mod Counter ===
input group "=== 3c. Mod Counter ==="
input bool     UseCounterMode      = true;    // Isyarat berlawanan -> ketatkan SL basket, kemudian cari entri arah baru
input double   CounterSL_ATR       = 0.5;     // SL basket diketatkan ke x ATR(M5) dari harga semasa
input int      CounterPendingMin   = 15;      // Isyarat berlawanan kekal sah untuk entri selama (minit)

//=== 3d. Virtual SL/TP (v5.3) ===
input group "=== 3d. Virtual SL/TP (kurangkan permintaan server) ==="
input bool     UseVirtualStops     = true;    // true = TP/BE/trailing/counter diurus EA, tiada modify ke server
input double   HardSLBufferATR     = 0.0;     // v1.3: 0 = hard SL di server TEPAT pada SL rancangan basket
input bool     LetServerHitSL      = true;    // v1.3: sebelum SL diketatkan (trailing/BE/counter), biar server tutup pada hard SL

//=== 4. Kualiti Isyarat ===
input group "=== 4. Kualiti Isyarat ==="
input bool     UseMTFFilter        = true;    // Super Scalp: isyarat M1 mesti selari dengan trend M15
input int      MTF_Fast            = 21;
input int      MTF_Slow            = 50;
input bool     UseH1Filter         = true;    // isyarat mesti selari dengan trend H1
input int      H1_Fast             = 21;      // Super Scalp: EMA21/50 pada M15, H1, H4
input int      H1_Slow             = 50;
input bool     UseH4Filter         = false;   // v1.4: H4 tidak lagi digunakan untuk scalp (disimpan untuk swing)
enum ENUM_SCALP_MODE
{
   SCALP_LAYERED = 0,   // B: berlapis (H1 bias, M15 trend+ADX, M5 pullback, M1 pencetus)
   SCALP_ALIGNED = 1    // A: M5 + M15 + H1 semua sehala
};
input ENUM_SCALP_MODE ScalpMode    = SCALP_LAYERED;   // v1.4: mod penapis arah scalp
input double   ScalpADXMin         = 20.0;    // v1.4 (mod B): ADX M15 minimum (pasaran ada momentum)
input double   PullbackATR         = 0.5;     // v1.4 (mod B): harga mesti dalam x ATR M5 dari EMA21 M5
input bool     TrendNeedPriceAboveFast = true; // Super Scalp: BUY perlu harga > EMA21 (SELL < EMA21) di setiap TF
input bool     UseDIFilter         = true;    // v5.3: BUY hanya jika +DI > -DI (M15), SELL sebaliknya
input bool     UseMomentumCandle   = true;    // Pencetus 4: candle momentum
input double   MomentumBodyATR     = 0.9;     // badan candle >= x ATR(M1)
input int      MinScore            = 3;       // Skor minimum: pencetus + pengesahan
input double   MaxSignalCandleATR  = 2.0;     // v5.3: tiada isyarat jika candle isyarat > x ATR(M1) (0 = mati)
input bool     LayerNeedBounce     = true;    // Layer baru hanya selepas candle M1 tutup ikut arah basket
input double   LayerForceGridMult  = 2.0;     // ...atau jika harga sudah melepasi x gap

//=== 4b. Filter Volume Profile (v5.3) ===
input group "=== 4b. Filter Volume Profile ==="
input bool     UseVPFilter         = true;    // Elak BUY betul-betul bawah VAH/POC, elak SELL betul-betul atas VAL/POC
input double   VPZoneATR           = 0.3;     // Zon elak = x ATR(M5)

//=== 4c. Filter Berita (v5.3) ===
input group "=== 4c. Filter Berita ==="
input bool     UseNewsFilter       = true;    // Sekat entri sekitar berita berimpak tinggi (tidak aktif dalam Strategy Tester)
input string   NewsCurrency        = "USD";   // Mata wang berita
input int      NewsMinBefore       = 30;      // Sekat x minit sebelum berita
input int      NewsMinAfter        = 30;      // Sekat x minit selepas berita

//=== 5. BE & Trailing ===
input group "=== 5. BE & Trailing ==="
input bool     UseBreakEven        = false;   // Break-even lama (v5.5.5: diganti trailing ikut purata)
input double   BE_TriggerR         = 0.4;     // BE bila untung >= x R (R = Scalp_SL_ATR x ATR)
input double   BE_LockATR          = 0.15;    // Kunci x ATR di atas purata
input bool     UseTrailing         = false;   // Trailing ATR lama (v5.5.4: diganti step trailing)
input double   TrailStartR         = 0.6;     // Mula trailing pada x R (mesti lebih kecil daripada TP)
input double   TrailATR            = 0.5;     // Jarak trailing x ATR
input bool     UseStepTrail        = false;   // (v5.5.5) step trailing - Super Scalp guna trailing rapat di bawah
input double   StepStartPips       = 20.0;    // v5.5.5: mula bila untung x pip dari purata (pip emas = $0.10)
input double   StepLockPips        = 10.0;    // v5.5.5: pada mula, SL diletak x pip di belakang harga (20 -> kunci +10)
input double   StepEveryPips       = 20.0;    // v5.5.5: setiap harga gerak x pip lagi...
input double   StepAddPips         = 10.0;    // v5.5.5: ...SL naik x pip
input bool     UseEarlyLock        = false;   // v5.5.5: kunci awal sebelum trailing mula
input bool     UseTightTrail       = true;    // Super Scalp: trailing rapat ikut harga
input double   TightStartPips      = 20.0;    // Super Scalp: mula bila untung x pip dari purata basket
input double   TightDistPips       = 5.0;     // Super Scalp: jarak trailing minimum (pip)
input bool     TightDistUseATR     = true;    // v1.4: jarak trailing = maks(TightDistPips, TightDistATR x ATR M5)
input double   TightDistATR        = 0.15;    // v1.4: gandaan ATR M5 untuk jarak trailing
input double   EarlyLockStartPips  = 10.0;    // v5.5.5: (UseEarlyLock) bila untung x pip dari purata...
input double   EarlyLockPips       = 3.0;     // v5.5.5: ...SL ke purata + x pip

//=== 5b. Keluar Pantas ===
input group "=== 5b. Keluar Pantas ==="
input bool     UseQuickProfit      = true;    // Tutup basket (>=2 layer) bila untung floating mencapai % modal hari ini
input double   BasketProfitPct     = 1.0;
input bool     UseTimeStop         = false;   // Super Scalp: OFF (trailing tentukan keluar)
input int      MaxBasketMinutes    = 45;
input double   TimeStopMinProfitPct= 0.05;    // untung minimum (% modal hari ini) untuk keluar ikut masa
input bool     UseLossTimeStop     = true;    // v5.3: tutup basket walaupun rugi selepas terlalu lama
input int      MaxBasketLossMinutes= 120;

//=== 6. Filter ===
input group "=== 6. Filter ==="
input int      MA_Fast             = 9;
input int      MA_Slow             = 21;
input int      RSI_Period          = 14;
input double   RSI_BuyMin          = 45.0;
input double   RSI_BuyMax          = 70.0;
input double   RSI_SellMin         = 30.0;
input double   RSI_SellMax         = 55.0;
input bool     UseADXFilter        = true;
input double   ADX_Min             = 18.0;
input bool     UseATRFilter        = true;
input double   ATR_Min_Pips        = 15.0;    // ATR M15 minimum (pip emas = $0.10)
input double   ATR_Max_Pips        = 400.0;
input double   MaxSpreadATRPct     = 10.0;    // Spread maksimum = % daripada ATR(M15)
input int      MaxSpreadAbsPoints  = 0;       // Had mutlak spread (point). 0 = mati
input int      CooldownSeconds     = 30;
input int      MaxEntriesPerHour   = 60;      // Super Scalp
input ulong    MagicScalp          = 888444;

//=== 6b. Jadual (WAKTU MALAYSIA) ===
input group "=== 6b. Jadual Dagangan (WAKTU MALAYSIA, GMT+8) ==="
input bool     UseSchedule         = true;
input int      TradeStartMY_H      = 7;       // Mula cari entri (jam MY) - v5.5.9
input int      TradeStartMY_M      = 0;
input int      StopEntryMY_H       = 3;       // Henti entri baru (jam MY) - v5.5.9
input int      StopEntryMY_M       = 0;
input bool     UseForceClose       = true;    // Tutup semua basket sebelum rollover
input int      ForceCloseMY_H      = 4;       // Tutup semua (jam MY) - hingga waktu mula
input int      ForceCloseMY_M      = 30;
input int      ServerGMTOffsetManual = -99;   // Beza waktu server (jam). -99 = kira automatik
input int      TesterServerGMT     = 2;       // Beza waktu server dalam Strategy Tester (Vantage: 2 winter, 3 summer)

//=== 7. Recovery ===
input group "=== 7. Recovery (dikira ikut BASKET) ==="
input bool     UseRecoveryMode     = true;
input int      MaxConsecutiveLoss  = 3;       // Basket rugi berturut-turut sebelum jeda
input int      RecoveryPauseMin    = 30;

//=== 8. Dashboard ===
input group "=== 8. Dashboard (kanan) ==="
input bool     ShowDashboard       = true;
input int      DashX               = 12;
input int      DashY               = 55;
input int      DashFontSize        = 9;
input int      DashLineGap         = 36;
input bool     ShowLevelLines      = true;    // v5.5.3: garisan TP (hijau) & SL (merah) virtual di chart

//=== 9. Perlindungan Server ===
input group "=== 9. Perlindungan Server ==="
input int      ManageIntervalMs    = 1000;    // Urus basket paling kerap sekali setiap x ms
input bool     UseBarModify        = true;    // (mod bukan virtual) Ubah SL/TP sekali setiap bar M1
input int      ModifyMinSeconds    = 30;      // (mod bukan virtual) jarak minimum antara modify
input double   ModifyMinStepATR    = 0.3;     // (mod bukan virtual) perubahan minimum x ATR
input int      OrderFailPauseSec   = 30;
input int      BlockPauseSec       = 15;
input int      CloseRetrySec       = 10;      // Jeda sebelum cuba tutup semula (ralat biasa)
input int      CloseSeriousPauseSec= 120;     // v5.3: jeda tutup jika ralat serius / tiada sambungan
input int      MaxRequestsPerHour  = 120;     // Super Scalp (pilihan A)
input int      MaxRequestsPerDay   = 800;     // Super Scalp (pilihan A)
input int      MaxConsecFails      = 3;
input int      FailBreakerMin      = 10;
input int      SeriousBreakerMin   = 30;
input double   ReqWarnPct          = 80.0;    // v5.5: bunyi amaran bila permintaan jam/hari capai % had ini (0 = mati)

//=== 10. Isyarat ===
input group "=== 10. Isyarat (dalam dashboard) ==="
input bool     ShowSignalPanel     = true;
input int      SignalValidMin      = 5;

//=== 11. Volume Profile ===
input group "=== 11. Volume Profile ==="
input bool     ShowVolumeProfile   = true;
input ENUM_VP_MODE VPMode          = VP_ROLLING;
input int      VPBars              = 288;
input int      VPRows              = 80;
input double   VPValueAreaPct      = 70.0;
input int      VPWidthPct          = 30;
input int      VPOffsetBars        = 0;
input int      VPRefreshSec        = 5;
input bool     VPShowVALines       = true;
input bool     VPShowRangeLabels   = true;
input color    VPColorValue        = C'45,100,220';
input color    VPColorOutside      = C'235,185,60';
input color    VPColorPOC          = clrRed;

//=== 12. Log ===
input group "=== 12. Log ==="
input bool     UseSignalLog        = true;    // Simpan setiap basket (buka/tutup) ke CSV dalam MQL5\Files

//=== 13. Notifikasi Bunyi (v5.4) ===
input group "=== 13. Notifikasi Bunyi (v5.4) ==="
input bool     UseSoundAlerts      = false;   // v1.2: OFF - bunyi laptop dimatikan (guna Telegram)
input bool     UsePopupAlert       = false;   // v1.2: OFF - popup laptop dimatikan (guna Telegram)
input bool     UsePushAlert        = false;   // Push ke app MT5 phone (perlu MetaQuotes ID)
input bool     AlertOnSignal       = true;    // Bunyi bila isyarat BUY/SELL baru
input bool     AlertOnlyWhenTradable = true;  // Isyarat hanya berbunyi jika filter LULUS & dalam waktu dagang
input bool     AlertOnEntry        = true;    // Bunyi bila L1 dibuka
input bool     AlertOnLayer        = false;   // Bunyi bila layer 2-6 dibuka
input bool     AlertOnClose        = true;    // Bunyi bila basket ditutup
input bool     AlertOnWarning      = true;    // Bunyi bila had harian/mingguan, recovery, pemutus litar
input bool     AlertOnCycle        = true;    // v5.5: bunyi bila kitaran dikunci / sasaran harian dicapai
input string   SoundBuy            = "alert.wav";   // Bunyi isyarat BUY
input string   SoundSell           = "alert2.wav";  // Bunyi isyarat SELL
input string   SoundEntry          = "ok.wav";      // Bunyi entri / layer
input string   SoundClose          = "news.wav";    // Bunyi basket tutup
input string   SoundWarn           = "timeout.wav"; // Bunyi amaran
input string   SoundCycle          = "email.wav";   // v5.5: bunyi kunci kitaran / sasaran harian
input int      SoundRepeat         = 1;       // Ulang bunyi (1-5 kali)
input int      SoundRepeatGapSec   = 2;       // Jarak antara ulangan (saat)

//=== 14. Telegram (v1.1) ===
input group "=== 14. Telegram (v1.1) ==="
input bool     UseTelegram         = false;   // Hantar notifikasi ke Telegram
input string   TgToken             = "";      // Token bot dari @BotFather (JANGAN kongsi screenshot input ini)
input string   TgChatId            = "";      // Chat ID anda (dari @userinfobot)
input bool     TgOnSignal          = false;   // Isyarat BUY/SELL (banyak - default OFF)
input bool     TgOnEntry           = true;    // Entri L1 (dengan gambar chart)
input bool     TgOnLayer           = true;    // Layer baru
input bool     TgOnTrail           = true;    // Trailing rapat aktif
input bool     TgOnClose           = true;    // Basket ditutup (dengan gambar chart)
input bool     TgOnCycle           = true;    // Kunci kitaran / sasaran harian / had rugi kitaran
input bool     TgOnWarn            = true;    // Amaran (permintaan server, pemutus litar, recovery, mingguan)
input bool     TgDailySummary      = true;    // Ringkasan harian pada waktu tutup (04:30 MY)
input bool     TgScreenshot        = true;    // Sertakan gambar chart (entri L1 & basket tutup)

//=== 15. Panel Web (v1.5) ===
input group "=== 15. Panel Web (v1.5) ==="
input bool     UseWebPanel         = false;   // Panel web lama (/api/ea/sync) - OFF; APEX mengawal EA ini
input string   WebURL              = "";      // Alamat website, cth https://forex-panel.nama.workers.dev
input string   WebKey              = "";      // Kunci rahsia = EA_KEY di Cloudflare (JANGAN kongsi screenshot)
input int      WebSyncSec          = 3;       // Hantar status & semak arahan setiap x saat (min 2)
input bool     WebAllowTrade       = true;    // Benarkan arahan BUY/SELL/TUTUP dari website

int LayerCap() { return MathMax(1, MathMin(MaxScalpLayers, 6)); }
// v1.2: bilangan layer yang menentukan jarak SL basket
int SLPlanN(int n) { int s = (SLPlanLayers > 0) ? SLPlanLayers : LayerCap(); return MathMax(1, MathMin(n, s)); }

// v5.5.2: had layer untuk basket semasa (dilaraskan bila SL penuh melebihi had risiko)
int basketLayerCap[2] = {0,0};
bool tightOn[2] = {false,false};   // Super Scalp: trailing rapat aktif
double basketTP[2] = {0,0};   // v5.5.3: TP virtual semasa (paparan)
int BasketCap(int d) { return (basketLayerCap[d] > 0) ? MathMin(basketLayerCap[d], LayerCap()) : LayerCap(); }

// v5.5.2: bilangan layer maksimum (LayerCap -> 1) supaya rugi L1 di SL basket <= LayerRiskPct. 0 = 1 layer pun tak muat
int FitLayers(double lot, double atr5, double planGrid)
{
   double limit = DayCapital() * LayerRiskPct / 100.0;
   if(limit <= 0 || lot <= 0 || atr5 <= 0) return LayerCap();
   double px = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   for(int n = LayerCap(); n >= 1; n--)
   {
      double dist = Scalp_SL_ATR * atr5 + (SLPlanN(n) - 1) * planGrid;   // v1.2
      double p = 0;
      if(!OrderCalcProfit(ORDER_TYPE_BUY, _Symbol, lot, px, px - dist, p)) return LayerCap();
      if(-p <= limit) return n;
   }
   return 0;
}

//--- struktur
struct BasketInfo
{
   int      count;
   double   volume;
   double   avg;
   double   profit;
   double   lastPrice;
   datetime lastTime;
   datetime firstTime;
   double   firstPrice;   // v5.5.4: harga L1
   double   minPrice;
   double   maxPrice;
};

//--- global
#define DASH_PREFIX "WSU_DASH_"
#define SIG_PREFIX  "WSU_SIG_"
#define VP_PREFIX   "WSU_VP_"
#define LVL_PREFIX  "WSU_LVL_"

int h_ma9_m1, h_ma21_m1, h_rsi_m1, h_atr_m1, h_atr_m5;
int h_adx_m15, h_atr_m15;
int h_emaf_m5, h_emas_m5;
int h_emaf_h1, h_emas_h1;     // trend H1
int h_emaf_h4, h_emas_h4;     // Super Scalp: trend H4 (untuk swing)
int h_ema21_m5x, h_ema50_m5x; // v1.4: trend/pullback M5

double   startBalance = 0, dayPeak = 0;
datetime dayStartTime = 0;       // v5.3: masa modal awal hari ditetapkan
double   dayBaseLot = 0;
int      dayKey = -1;
bool     dayLocked = false;
datetime lastTradeTime = 0, recoveryUntil = 0;
datetime lastBuySigBar = 0, lastSellSigBar = 0;
int      consecutiveLosses = 0;
long     hourKey = -1;
int      entriesThisHour = 0;
string   blockReason = "Memulakan...";
double   curSpeed = 1.0;
double   curGridPips = 0;

// v5.3: had mingguan
long     weekIdx = -1;
double   weekStart = 0;
datetime weekStartTime = 0;
bool     weekLocked = false;

// v5.3: aliran dana (deposit/withdraw) sejak awal hari / minggu
double   flowDay = 0, flowWeek = 0;
datetime lastFlowCheck = 0;

// v5.3: berita
bool     newsBlocked = false;
string   newsInfo = "-";
datetime lastNewsCheck = 0;

// v5.3: maklumat isyarat terakhir (untuk log)
int      lastSigScore = 0;
string   lastSigTrig = "";
int      entryScore = 0;
string   entryTrig = "";

double   basketSL[2]  = {0,0};       // SL basket (virtual jika UseVirtualStops)
double   hardSL[2]    = {0,0};       // v5.3: hard SL kecemasan di server
double   basketATR[2] = {0,0};
double   basketBaseLot[2] = {0,0};
double   lastSavedVSL[2] = {0,0};

// v5.3: rekod basket (recovery + log)
bool     basketActive[2]   = {false,false};
datetime basketFirst[2]    = {0,0};
datetime basketEndSeen[2]  = {0,0};
double   basketMFE[2]      = {0,0};
double   basketMAE[2]      = {0,0};
int      basketMaxCnt[2]   = {0,0};
string   closeReason[2]    = {"",""};

// mod counter
bool     counterMode[2] = {false,false};
datetime counterBar[2]  = {0,0};
int      pendingDir = 0;
datetime pendingUntil = 0;

// perlindungan server
ENUM_ORDER_TYPE_FILLING fillType = ORDER_FILLING_IOC;
ulong    lastManageMs = 0;
datetime lastModBar[2]  = {0,0};
datetime lastModTime[2] = {0,0};
bool     urgentMod[2]   = {false,false};
bool     syncMod[2]     = {false,false};
datetime nextOpenAllowed = 0;
datetime pendingTryBar = 0;
datetime layerTryBar[2] = {0,0};
int      layerTryCnt[2] = {-1,-1};
datetime closePauseUntil = 0;
datetime lastLockClose = 0;
datetime lastForceClose = 0;
int      failStreak = 0;
datetime breakerUntil = 0;
string   breakerReason = "";
long     reqHourKey = -1;
int      reqHour = 0;
int      reqDay = 0;

// isyarat (dashboard)
int      sigDir = 0;
datetime sigBarTime = 0;
double   sigEntry = 0, sigTP = 0, sigSL = 0, sigSLBasket = 0, sigATR = 0;
double   sigLayerPx[];
double   sigLayerLot[];
double   sigLayerTP[];
int      sigLayerBlk[];
int      sigLayers = 0;
double   sigMaxLoss = 0;
bool     sigFromPending = false;
datetime sigPendingUntil = 0;

// dashboard
int      dashRow = 0;
int      dashRowsDrawn = 0;
ulong    lastDashTick = 0;

// volume profile
double   vpVol[];
int      vpN = 0;
double   vpLo = 0, vpHi = 0, vpRowH = 0;
double   vpPOC = 0, vpVAH = 0, vpVAL = 0, vpTotal = 0;
int      vpPocIdx = -1, vpVahIdx = -1, vpValIdx = -1;
datetime vpHiTime = 0, vpLoTime = 0;
datetime vpLastCalc = 0, vpLastBar = 0;
datetime vpDrawAnchor = 0;
int      vpDrawWidth = 0;
bool     vpReady = false;
bool     vpDirty = true;

// v5.4: notifikasi bunyi
datetime alertBarBuy = 0, alertBarSell = 0, alertInitBar = 0;
string   sndFile = "";
int      sndLeft = 0;
ulong    sndNextMs = 0;
ulong    sndGapMs = 2000;
datetime lastPushTime = 0;

// v5.5: kitaran
int      cycleNo = 1;
double   cycleBase = 0;           // equity semasa kitaran bermula
datetime cycleStartTime = 0;
datetime cyclePauseUntil = 0;
bool     cycleClosing = false;    // sedang menutup semua untuk kunci kitaran
double   flowCycle = 0;           // deposit/withdraw sejak kitaran bermula
datetime lastCycleClose = 0;
bool     weekLockValidated = false;   // v5.5.1
bool     lotRecalcPending = false;    // v5.5.6: setting lot berubah, tunggu basket tutup

//+------------------------------------------------------------------+
void SetupTrader(CTrade &t, ulong magic)
{
   t.SetExpertMagicNumber(magic);
   t.SetDeviationInPoints(100);
   long fm = SymbolInfoInteger(_Symbol, SYMBOL_FILLING_MODE);
   if((fm & SYMBOL_FILLING_IOC) != 0)      fillType = ORDER_FILLING_IOC;
   else if((fm & SYMBOL_FILLING_FOK) != 0) fillType = ORDER_FILLING_FOK;
   else                                    fillType = ORDER_FILLING_RETURN;
   t.SetTypeFilling(fillType);
}

//+------------------------------------------------------------------+
//| v5.4: NOTIFIKASI BUNYI (tidak mengubah logik dagangan)           |
//+------------------------------------------------------------------+
bool AlertsActive()
{
   return (!MQLInfoInteger(MQL_TESTER) && !MQLInfoInteger(MQL_OPTIMIZATION));
}

void ProcessSound()
{
   if(sndLeft <= 0 || sndFile == "") return;
   ulong now = GetTickCount64();
   if(now < sndNextMs) return;
   if(!PlaySound(sndFile))
   {
      Print("Bunyi gagal dimainkan: ", sndFile, " (pastikan fail ada dalam folder Sounds MT5)");
      sndLeft = 0;
      return;
   }
   sndLeft--;
   sndNextMs = now + sndGapMs;
}

void QueueSound(string file)
{
   if(!UseSoundAlerts || file == "") return;
   sndFile   = file;
   sndLeft   = MathMax(1, MathMin(SoundRepeat, 5));
   sndGapMs  = (ulong)MathMax(1, SoundRepeatGapSec) * 1000;
   // jika popup aktif, tunggu sekejap supaya bunyi Alert tidak menenggelamkan bunyi pilihan
   sndNextMs = GetTickCount64() + (UsePopupAlert ? 1200 : 0);
   ProcessSound();
}

void Notify(string msg, string sound, int tgKind = 0)
{
   string full = "WSU " + _Symbol + ": " + msg;
   Print("NOTIFIKASI: ", full);
   TgEvent(tgKind, msg, false);   // v1.1: Telegram (bebas daripada bunyi)
   if(!AlertsActive()) return;
   if(UsePopupAlert) Alert(full);
   QueueSound(sound);
   if(UsePushAlert && TimeLocal() - lastPushTime >= 10)
   {
      lastPushTime = TimeLocal();
      if(!SendNotification(full)) Print("Push gagal (semak MetaQuotes ID dalam Tools > Options > Notifications)");
   }
}

// v1.1: bunyi ikut gate, Telegram ikut tetapan Telegram sendiri
void NotifyX(bool soundOn, string msg, string sound, int tgKind)
{
   if(soundOn) Notify(msg, sound, 0);
   else        Print("NOTIFIKASI: WSU ", _Symbol, ": ", msg);
   TgEvent(tgKind, msg, false);
}

//+------------------------------------------------------------------+
//| v1.1: TELEGRAM                                                   |
//|  - Mesej beratur, dihantar dari OnTimer maks 1 sesaat            |
//|  - Gagal -> cuba sekali lagi -> buang (dagangan tidak terjejas)  |
//|  - Tiada kaitan dengan server broker (tiada permintaan dagangan) |
//+------------------------------------------------------------------+
#define TG_SIGNAL   1
#define TG_ENTRY    2
#define TG_LAYER    3
#define TG_TRAIL    4
#define TG_CLOSE    5
#define TG_CYCLE    6
#define TG_WARN     7
#define TG_START    8
#define TG_SUMMARY  9

string tgQText[];
string tgQPhoto[];
int    tgQTry[];
ulong  tgNextMs = 0;
bool   tgUrlWarned = false;
bool   tgCfgWarned = false;

string Emo(int cp)
{
   if(cp < 0x10000) return ShortToString((ushort)cp);
   int v = cp - 0x10000;
   return ShortToString((ushort)(0xD800 + (v >> 10))) + ShortToString((ushort)(0xDC00 + (v & 0x3FF)));
}

string HtmlEsc(string s)
{
   StringReplace(s, "&", "&amp;");
   StringReplace(s, "<", "&lt;");
   StringReplace(s, ">", "&gt;");
   return s;
}

string TrendTxt(int t) { return (t == 1) ? ShortToString(0x2191) : ((t == -1) ? ShortToString(0x2193) : "-"); }

int Utf8Bytes(string s, uchar &out[])
{
   uchar tmp[];
   int n = StringToCharArray(s, tmp, 0, WHOLE_ARRAY, CP_UTF8);
   if(n > 0 && tmp[n - 1] == 0) n--;
   if(n < 0) n = 0;
   ArrayResize(out, n);
   for(int i = 0; i < n; i++) out[i] = tmp[i];
   return n;
}

void AppendBytes(uchar &buf[], const uchar &src[], int n)
{
   int old = ArraySize(buf);
   ArrayResize(buf, old + n);
   for(int i = 0; i < n; i++) buf[old + i] = src[i];
}

void AppendStr(uchar &buf[], string s)
{
   uchar t[];
   int n = Utf8Bytes(s, t);
   AppendBytes(buf, t, n);
}

string UrlEnc(string s)
{
   uchar b[];
   int n = Utf8Bytes(s, b);
   string r = "";
   for(int i = 0; i < n; i++)
   {
      uchar c = b[i];
      if((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') ||
         c == '-' || c == '_' || c == '.' || c == '~')
         r += CharToString(c);
      else
         r += StringFormat("%%%02X", (int)c);
   }
   return r;
}

int TgPost(string method, const uchar &body[], string contentType, string &resp)
{
   string url = "https://api.telegram.org/bot" + TgToken + "/" + method;
   int n = ArraySize(body);
   char data[];
   ArrayResize(data, n);
   for(int i = 0; i < n; i++) data[i] = (char)body[i];
   char result[];
   string rh = "";
   ResetLastError();
   int code = WebRequest("POST", url, "Content-Type: " + contentType + "\r\n", 3000, data, result, rh);
   if(code == -1)
   {
      int err = GetLastError();
      if(err == 4014)
      {
         if(!tgUrlWarned)
         {
            tgUrlWarned = true;
            Print("Telegram: benarkan WebRequest untuk https://api.telegram.org (Tools > Options > Expert Advisors)");
         }
      }
      else Print("Telegram gagal dihantar (ralat ", err, ")");
      return -1;
   }
   int rn = ArraySize(result);
   uchar ru[];
   ArrayResize(ru, rn);
   for(int i = 0; i < rn; i++) ru[i] = (uchar)result[i];
   resp = CharArrayToString(ru, 0, WHOLE_ARRAY, CP_UTF8);
   return code;
}

int TgSendText(string text, string &resp)
{
   string bodyStr = "chat_id=" + UrlEnc(TgChatId) + "&parse_mode=HTML&disable_web_page_preview=true&text=" + UrlEnc(text);
   uchar b[];
   Utf8Bytes(bodyStr, b);
   return TgPost("sendMessage", b, "application/x-www-form-urlencoded", resp);
}

int TgSendPhoto(string file, string caption, string &resp)
{
   int h = FileOpen(file, FILE_READ | FILE_BIN);
   if(h == INVALID_HANDLE) return TgSendText(caption, resp);   // gambar tiada -> hantar teks
   int sz = (int)FileSize(h);
   uchar img[];
   if(sz > 0) FileReadArray(h, img, 0, sz);
   FileClose(h);
   FileDelete(file);
   if(sz <= 0) return TgSendText(caption, resp);

   string bd = "----WSSBoundary" + IntegerToString((long)GetTickCount64());
   uchar body[];
   AppendStr(body, "--" + bd + "\r\nContent-Disposition: form-data; name=\"chat_id\"\r\n\r\n" + TgChatId + "\r\n");
   AppendStr(body, "--" + bd + "\r\nContent-Disposition: form-data; name=\"parse_mode\"\r\n\r\nHTML\r\n");
   AppendStr(body, "--" + bd + "\r\nContent-Disposition: form-data; name=\"caption\"\r\n\r\n" + caption + "\r\n");
   AppendStr(body, "--" + bd + "\r\nContent-Disposition: form-data; name=\"photo\"; filename=\"chart.png\"\r\n" +
                   "Content-Type: image/png\r\n\r\n");
   AppendBytes(body, img, sz);
   AppendStr(body, "\r\n--" + bd + "--\r\n");
   return TgPost("sendPhoto", body, "multipart/form-data; boundary=" + bd, resp);
}

void TgDrop(int i)
{
   int n = ArraySize(tgQText);
   if(i < 0 || i >= n) return;
   if(tgQPhoto[i] != "") FileDelete(tgQPhoto[i]);
   for(int k = i; k < n - 1; k++)
   {
      tgQText[k]  = tgQText[k + 1];
      tgQPhoto[k] = tgQPhoto[k + 1];
      tgQTry[k]   = tgQTry[k + 1];
   }
   ArrayResize(tgQText, n - 1);
   ArrayResize(tgQPhoto, n - 1);
   ArrayResize(tgQTry, n - 1);
}

bool TgReady()
{
   if(!UseTelegram || !AlertsActive()) return false;
   if(TgToken == "" || TgChatId == "")
   {
      if(!tgCfgWarned) { tgCfgWarned = true; Print("Telegram: isi TgToken dan TgChatId dalam tab Inputs."); }
      return false;
   }
   return true;
}

void TgEnqueue(string html, bool photo)
{
   if(!TgReady()) return;
   string pf = "";
   if(photo && TgScreenshot)
   {
      pf = "wss_tg_" + IntegerToString((long)GetTickCount64()) + ".png";
      if(!ChartScreenShot(0, pf, 1024, 576, ALIGN_RIGHT)) pf = "";
   }
   int n = ArraySize(tgQText);
   if(n >= 30) { TgDrop(0); n = ArraySize(tgQText); }   // barisan penuh: buang paling lama
   ArrayResize(tgQText, n + 1);
   ArrayResize(tgQPhoto, n + 1);
   ArrayResize(tgQTry, n + 1);
   tgQText[n]  = html;
   tgQPhoto[n] = pf;
   tgQTry[n]   = 0;
}

bool TgKindOn(int kind)
{
   switch(kind)
   {
      case TG_SIGNAL:  return TgOnSignal;
      case TG_ENTRY:   return TgOnEntry;
      case TG_LAYER:   return TgOnLayer;
      case TG_TRAIL:   return TgOnTrail;
      case TG_CLOSE:   return TgOnClose;
      case TG_CYCLE:   return TgOnCycle;
      case TG_WARN:    return TgOnWarn;
      case TG_START:   return true;
      case TG_SUMMARY: return TgDailySummary;
   }
   return false;
}

int TgIcon(int kind)
{
   switch(kind)
   {
      case TG_SIGNAL:  return 0x1F514;   // loceng
      case TG_TRAIL:   return 0x1F3AF;   // sasaran
      case TG_CYCLE:   return 0x1F3C6;   // piala
      case TG_WARN:    return 0x26A0;    // amaran
      case TG_SUMMARY: return 0x1F4CA;   // carta
   }
   return 0x2139;                        // info
}

// teks biasa (di-escape) dengan ikon ikut jenis
void TgEvent(int kind, string text, bool photo = false)
{
   WebEventTg(kind, text, false);   // v1.5
   if(kind == 0 || !UseTelegram || !TgKindOn(kind)) return;
   TgEnqueue(Emo(TgIcon(kind)) + " <b>" + HtmlEsc(_Symbol) + "</b> | " + HtmlEsc(text), photo);
}

// teks HTML siap (pemanggil bertanggungjawab escape)
void TgEventHtml(int kind, string html, bool photo = false)
{
   WebEventTg(kind, html, true);    // v1.5
   if(kind == 0 || !UseTelegram || !TgKindOn(kind)) return;
   TgEnqueue(html, photo);
}

void ProcessTelegram()
{
   if(ArraySize(tgQText) == 0) return;
   if(GetTickCount64() < tgNextMs) return;
   tgNextMs = GetTickCount64() + 1100;

   string resp = "";
   string pf   = tgQPhoto[0];
   tgQPhoto[0] = "";                                         // fail dipadam oleh TgSendPhoto
   int code = (pf != "") ? TgSendPhoto(pf, tgQText[0], resp) : TgSendText(tgQText[0], resp);
   if(code == 200) { TgDrop(0); return; }
   if(code == 429) { tgNextMs = GetTickCount64() + 5000; return; }   // had kadar Telegram: cuba lagi
   if(code == 401) Print("Telegram 401: token salah. Buat token baru di @BotFather dan masukkan dalam TgToken.");
   else if(code == 400 || code == 403)
      Print("Telegram ", code, ": semak TgChatId & pastikan anda sudah tekan Start pada bot. ", StringSubstr(resp, 0, 160));
   else if(code > 0) Print("Telegram HTTP ", code, ": ", StringSubstr(resp, 0, 160));
   tgQTry[0]++;
   if(tgQTry[0] >= 2 || code == 400 || code == 401 || code == 403 || code == 404) TgDrop(0);
   else tgNextMs = GetTickCount64() + 3000;
}

// statistik harian untuk ringkasan (disimpan supaya kekal selepas restart)
void TgStatAdd(string key, double v)
{
   string g = GVName(key);
   GlobalVariableSet(g, (GlobalVariableCheck(g) ? GlobalVariableGet(g) : 0) + v);
}
double TgStat(string key) { string g = GVName(key); return GlobalVariableCheck(g) ? GlobalVariableGet(g) : 0; }

void CheckDailySummary()
{
   if(!UseTelegram || !TgDailySummary || !TgReady()) return;
   if(ScheduleState() != 2) return;                 // waktu tutup (04:30-07:00 MY)
   if(TotalLots() > 0) return;                      // tunggu semua ditutup
   if(GlobalVariableCheck(GVName("TGSUM"))) return; // sudah dihantar hari ini
   GlobalVariableSet(GVName("TGSUM"), 1);

   double base = DayCapital();
   double pl   = CurEquity() - base;
   int    w = (int)TgStat("SWIN"), be = (int)TgStat("SBE"), l = (int)TgStat("SLOSS");
   int    tot = w + be + l;
   double gw = TgStat("SGW"), gl = TgStat("SGL");
   string cur = AccountInfoString(ACCOUNT_CURRENCY);
   string html = Emo(0x1F4CA) + " <b>RINGKASAN HARIAN " + HtmlEsc(_Symbol) + "</b>\n" +
                 "P/L: <b>" + (pl >= 0 ? "+" : "") + DoubleToString(pl, 2) + " " + cur + "</b> (" +
                 (pl >= 0 ? "+" : "") + DoubleToString(base > 0 ? pl / base * 100.0 : 0, 2) + "%)\n" +
                 "Basket: " + IntegerToString(tot) + " | Menang " + IntegerToString(w) + " / BE " + IntegerToString(be) +
                 " / Kalah " + IntegerToString(l) + "\n" +
                 "Win rate: " + (tot > 0 ? DoubleToString(100.0 * w / tot, 0) + "%" : "-") +
                 " | PF: " + (gl > 0 ? DoubleToString(gw / gl, 2) : (gw > 0 ? "tiada rugi" : "-")) + "\n" +
                 "Kitaran: " + IntegerToString(cycleNo) + " | Equity: " + DoubleToString(CurEquity(), 2) + " " + cur;
   TgEventHtml(TG_SUMMARY, html, false);
}

// Bunyi isyarat BUY/SELL baru (sekali bagi setiap bar M1 & arah). Baca sahaja - tiada order.
void CheckSignalAlert()
{
   if(!AlertOnSignal || !AlertsActive()) return;

   datetime barT = 0;
   int s = ScalpSignal(barT);
   if(s == 0 || barT == 0 || barT <= alertInitBar) return;
   if(s ==  1 && barT == alertBarBuy)  return;
   if(s == -1 && barT == alertBarSell) return;

   string note = "";
   string why  = "";
   bool   fOK  = FiltersCheck(why);
   bool   stop = dayLocked || weekLocked || (UseRecoveryMode && TimeCurrent() < recoveryUntil) ||
                 cycleClosing || TimeCurrent() < cyclePauseUntil;   // v5.5
   if(AlertOnlyWhenTradable)
   {
      if(stop || !fOK) return;
   }
   else
   {
      if(stop)      note = " (EA berhenti/jeda - tiada entri)";
      else if(!fOK) note = " (filter GAGAL: " + why + ")";
   }

   if(s == 1) alertBarBuy = barT; else alertBarSell = barT;

   BasketInfo bb, bs;
   bool hB = ScanBasket(POSITION_TYPE_BUY, bb);
   bool hS = ScanBasket(POSITION_TYPE_SELL, bs);
   string bTxt = "";
   if(s ==  1 && hS) bTxt = " | BERLAWANAN basket SELL";
   if(s == -1 && hB) bTxt = " | BERLAWANAN basket BUY";
   if(s ==  1 && hB) bTxt = " | basket BUY sedia ada";
   if(s == -1 && hS) bTxt = " | basket SELL sedia ada";

   double px = (s == 1) ? SymbolInfoDouble(_Symbol, SYMBOL_ASK) : SymbolInfoDouble(_Symbol, SYMBOL_BID);
   Notify("ISYARAT " + (s == 1 ? "BUY" : "SELL") + " @ " + Px(px) + " | skor " + IntegerToString(lastSigScore) +
          " (" + lastSigTrig + ")" + bTxt + note, (s == 1) ? SoundBuy : SoundSell, TG_SIGNAL);
   WebEventAdd("signal", s, px, (s == 1 ? "BUY" : "SELL") + string(" @ ") + Px(px) + " | skor " +
               IntegerToString(lastSigScore) + " (" + lastSigTrig + ")" + bTxt + note, WebSignalPlan(s, px));   // v1.5/v1.6
}

//+------------------------------------------------------------------+
//| v1.5: PANEL WEB                                                  |
//|  - Setiap WebSyncSec saat: hantar status + event ke website,     |
//|    ambil arahan (BUY / SELL / TUTUP / JEDA) dan laksanakan.      |
//|  - Arahan BUY/SELL buka L1 guna lot, SL & layer EA sendiri.      |
//|  - Gagal sambung -> dagangan EA berjalan seperti biasa.          |
//+------------------------------------------------------------------+
string   webEvQ[];
string   webAckQ[];
ulong    webNextMs = 0;
int      webFails = 0;
bool     webUrlWarned = false;
bool     webCfgWarned = false;
bool     webPaused = false;        // auto-entri dijeda dari web (disimpan)
long     webLastCmd = 0;           // id arahan terakhir dilaksana (disimpan)
int      sigScoreW = 0;            // skor isyarat semasa BuildPlan (untuk web)
string   sigTrigW = "";

string WebGV(string suffix) { return "WSS_" + IntegerToString((long)AccountInfoInteger(ACCOUNT_LOGIN)) + "_WEB_" + suffix; }

bool WebReady()
{
   if(!UseWebPanel || !AlertsActive()) return false;
   if(WebURL == "" || WebKey == "")
   {
      if(!webCfgWarned) { webCfgWarned = true; Print("Panel Web: isi WebURL dan WebKey dalam tab Inputs."); }
      return false;
   }
   return true;
}

string JEsc(string s)
{
   StringReplace(s, "\\", "\\\\");
   StringReplace(s, "\"", "\\\"");
   StringReplace(s, "\r", "");
   StringReplace(s, "\n", "\\n");
   StringReplace(s, "\t", " ");
   return s;
}

string JNum(double v, int d)
{
   if(!MathIsValidNumber(v)) return "0";
   return DoubleToString(v, d);
}

string StripHtml(string s)
{
   string r = "";
   bool tag = false;
   int n = StringLen(s);
   for(int i = 0; i < n; i++)
   {
      ushort c = StringGetCharacter(s, i);
      if(c == '<') { tag = true; continue; }
      if(c == '>') { tag = false; continue; }
      if(!tag) r += ShortToString(c);
   }
   StringReplace(r, "&lt;", "<");
   StringReplace(r, "&gt;", ">");
   StringReplace(r, "&amp;", "&");
   return r;
}

void WebEventAdd(string kind, int dir, double price, string text, string dataJson = "")
{
   if(!UseWebPanel || !AlertsActive()) return;
   int n = ArraySize(webEvQ);
   if(n >= 100)   // barisan penuh (website lama tak dapat dihubungi): buang paling lama
   {
      for(int k = 0; k < n - 1; k++) webEvQ[k] = webEvQ[k + 1];
      n--;
   }
   ArrayResize(webEvQ, n + 1);
   webEvQ[n] = "{\"t\":" + IntegerToString((long)TimeGMT()) + ",\"kind\":\"" + kind + "\",\"dir\":" + IntegerToString(dir) +
               ",\"price\":" + JNum(price, _Digits) + ",\"text\":\"" + JEsc(text) + "\"" +
               (dataJson != "" ? ",\"data\":" + dataJson : "") + "}";
}

// semua notifikasi Telegram juga dihantar ke web (tanpa bergantung pada tetapan Telegram)
void WebEventTg(int kind, string text, bool isHtml)
{
   if(kind == 0 || kind == TG_SIGNAL) return;   // isyarat dihantar sendiri (dengan arah & harga)
   string k = "info";
   switch(kind)
   {
      case TG_ENTRY:   k = "entry";   break;
      case TG_LAYER:   k = "layer";   break;
      case TG_TRAIL:   k = "trail";   break;
      case TG_CLOSE:   k = "close";   break;
      case TG_CYCLE:   k = "cycle";   break;
      case TG_WARN:    k = "warn";    break;
      case TG_START:   k = "start";   break;
      case TG_SUMMARY: k = "summary"; break;
   }
   string t = isHtml ? StripHtml(text) : text;
   int dir = 0;
   if(StringFind(t, "BUY") >= 0 && StringFind(t, "SELL") < 0) dir = 1;
   if(StringFind(t, "SELL") >= 0 && StringFind(t, "BUY") < 0) dir = -1;
   WebEventAdd(k, dir, 0, t);
}

// v1.6: pelan dagangan isyarat (sama seperti L1 EA): SL basket, TP 2xATR, trailing rapat, mod counter, henti masa
string WebSignalPlan(int dir, double px)
{
   double atr5 = ReadATR5();
   if(atr5 <= 0 || px <= 0) return "";
   double planGrid = 0.5 * (GridMinPips + GridMaxPips) * GridPip();
   int    nFit     = FitLayers(DayBaseLot(), atr5, planGrid);
   double ms       = MinStopDist();
   double slDist   = MathMax(Scalp_SL_ATR * atr5 + (SLPlanN(MathMax(nFit, 1)) - 1) * planGrid, ms * 1.2);
   double tpDist   = MathMax(Scalp_TP_ATR * atr5, ms * 1.2);
   double sl = (dir == 1) ? px - slDist : px + slDist;
   double tp = (dir == 1) ? px + tpDist : px - tpDist;
   double adx[];
   double adxV = GetBuf(h_adx_m15, 1, 1, adx) ? adx[0] : 0;
   return "{\"entry\":" + JNum(px, _Digits) + ",\"sl\":" + JNum(sl, _Digits) + ",\"tp\":" + JNum(tp, _Digits) +
          ",\"atr\":" + JNum(atr5, _Digits + 1) + ",\"pip\":" + JNum(GetPip(), 5) +
          ",\"ts\":" + JNum(UseTightTrail ? TightStartPips : 0, 1) + ",\"td\":" + JNum(TightDistPips, 1) +
          ",\"tda\":" + JNum(TightDistUseATR ? TightDistATR : 0, 3) +
          ",\"cnt\":" + JNum(UseCounterMode ? CounterSL_ATR : 0, 2) +
          ",\"tmax\":" + IntegerToString(UseLossTimeStop ? MaxBasketLossMinutes : 0) +
          ",\"trig\":\"" + JEsc(lastSigTrig) + "\",\"score\":" + IntegerToString(lastSigScore) +
          ",\"m5\":" + IntegerToString(M5Trend()) + ",\"m15\":" + IntegerToString(MTFTrend()) + ",\"h1\":" + IntegerToString(H1Trend()) +
          ",\"adx\":" + JNum(adxV, 1) + "}";
}

void WebAck(long id, bool ok, string msg)
{
   int n = ArraySize(webAckQ);
   ArrayResize(webAckQ, n + 1);
   webAckQ[n] = "{\"id\":" + IntegerToString(id) + ",\"ok\":" + (ok ? "true" : "false") + ",\"msg\":\"" + JEsc(msg) + "\"}";
}

string WebBasketJson(ENUM_POSITION_TYPE type)
{
   BasketInfo b;
   if(!ScanBasket(type, b)) return "";
   int d = (type == POSITION_TYPE_BUY) ? 0 : 1;
   double sl = basketSL[d];
   if(sl <= 0) sl = GetAnySL(type);
   return "{\"d\":" + (d == 0 ? "1" : "-1") + ",\"n\":" + IntegerToString(b.count) + ",\"lot\":" + JNum(b.volume, 2) +
          ",\"avg\":" + JNum(b.avg, _Digits) + ",\"pl\":" + JNum(b.profit, 2) + ",\"sl\":" + JNum(sl, _Digits) +
          ",\"tp\":" + JNum(basketTP[d], _Digits) + "}";
}

string WebStatusJson()
{
   UpdateSignalState();   // pastikan pelan isyarat terkini walaupun dashboard dimatikan
   double dcap = DayCapital();
   double eq   = CurEquity();
   string lk   = weekLocked ? "MINGGU" : (dayLocked ? "HARI" : "");

   string sig = "null";
   if(sigDir != 0)
   {
      int  age   = (int)MathMax(0.0, (double)(TimeCurrent() - (sigBarTime + 60)));
      bool valid = (age <= SignalValidMin * 60 && PendingStillValid(sigDir));
      sig = "{\"dir\":" + IntegerToString(sigDir) + ",\"age\":" + IntegerToString(age) + ",\"valid\":" + (valid ? "true" : "false") +
            ",\"entry\":" + JNum(sigEntry, _Digits) + ",\"tp\":" + JNum(sigTP, _Digits) + ",\"sl\":" + JNum(sigSL, _Digits) +
            ",\"slb\":" + JNum(sigSLBasket, _Digits) + ",\"score\":" + IntegerToString(sigScoreW) +
            ",\"trig\":\"" + JEsc(sigFromPending ? "COUNTER" : sigTrigW) + "\"}";
   }

   string bk = "";
   string jb = WebBasketJson(POSITION_TYPE_BUY);
   string js = WebBasketJson(POSITION_TYPE_SELL);
   if(jb != "") bk = jb;
   if(js != "") bk += (bk != "" ? "," : "") + js;

   return "{\"v\":\"1.6\",\"sym\":\"" + JEsc(_Symbol) + "\",\"dg\":" + IntegerToString(_Digits) +
          ",\"cur\":\"" + JEsc(AccountInfoString(ACCOUNT_CURRENCY)) + "\"" +
          ",\"bid\":" + JNum(SymbolInfoDouble(_Symbol, SYMBOL_BID), _Digits) +
          ",\"ask\":" + JNum(SymbolInfoDouble(_Symbol, SYMBOL_ASK), _Digits) +
          ",\"spr\":" + IntegerToString((int)SymbolInfoInteger(_Symbol, SYMBOL_SPREAD)) +
          ",\"bal\":" + JNum(AccountInfoDouble(ACCOUNT_BALANCE), 2) + ",\"eq\":" + JNum(eq, 2) +
          ",\"dcap\":" + JNum(dcap, 2) + ",\"dpl\":" + JNum(dcap > 0 ? eq - dcap : 0, 2) +
          ",\"cyc\":" + IntegerToString(cycleNo) +
          ",\"sch\":\"" + JEsc(ScheduleText(ScheduleState())) + "\",\"lock\":\"" + lk + "\"" +
          ",\"block\":\"" + JEsc(blockReason) + "\",\"news\":\"" + JEsc(newsBlocked ? newsInfo : "-") + "\"" +
          ",\"paused\":" + (webPaused ? "true" : "false") +
          ",\"tmy\":\"" + TimeToString(MYNow(), TIME_DATE | TIME_MINUTES) + "\"" +
          ",\"tr\":{\"m5\":" + IntegerToString(M5Trend()) + ",\"m15\":" + IntegerToString(MTFTrend()) + ",\"h1\":" + IntegerToString(H1Trend()) + "}" +
          ",\"sig\":" + sig + ",\"bk\":[" + bk + "]}";
}

//--- arahan dari web
bool WebOpen(bool isBuy, string &msg)
{
   if(dayLocked || weekLocked)                       { msg = "EA berhenti: had harian/mingguan dicapai"; return false; }
   if(cycleClosing)                                  { msg = "EA sedang kunci kitaran - cuba sebentar lagi"; return false; }
   if(ScheduleState() == 2)                          { msg = "Waktu tutup (rollover) - tiada entri"; return false; }
   if(basketEndSeen[0] > 0 || basketEndSeen[1] > 0)  { msg = "EA sedang rekod basket yang baru tutup - cuba lagi"; return false; }
   BasketInfo bb, bs;
   if(ScanBasket(POSITION_TYPE_BUY, bb) || ScanBasket(POSITION_TYPE_SELL, bs))
   { msg = "Basket sudah terbuka - tutup dulu sebelum buka yang baru"; return false; }
   if(!ReqAllowed(REQ_OPEN))                         { msg = blockReason; return false; }

   double atr5 = ReadATR5();
   if(atr5 <= 0) { msg = "Data ATR M5 belum sedia"; return false; }

   string fw = "";
   bool fok = FiltersCheck(fw);
   if(!fok && StringFind(fw, "Spread") == 0) { msg = fw + " - entri dibatalkan"; return false; }

   double planGrid = 0.5 * (GridMinPips + GridMaxPips) * GridPip();
   entryScore = 0;
   entryTrig  = "WEB";
   string before = blockReason;
   blockReason = "";
   if(!OpenScalpLayer(isBuy, 0, atr5, planGrid))
   {
      msg = (blockReason != "") ? blockReason : ("Order ditolak: " + IntegerToString((int)trade.ResultRetcode()) + " " +
                                                 trade.ResultRetcodeDescription());
      if(blockReason == "") blockReason = before;
      return false;
   }
   blockReason = before;
   pendingDir = 0;
   counterMode[0] = counterMode[1] = false;
   msg = "L1 " + (isBuy ? "BUY " : "SELL ") + DoubleToString(trade.ResultVolume(), 2) + " lot @ " + Px(trade.ResultPrice()) +
         (fok ? "" : " | amaran: " + fw);
   return true;
}

bool WebClose(int which, string &msg)   // 0 = BUY, 1 = SELL, 2 = semua
{
   if(TimeCurrent() < closePauseUntil)
   { msg = "Penutupan dijeda " + IntegerToString((int)(closePauseUntil - TimeCurrent())) + " s (ralat server tadi)"; return false; }
   BasketInfo bb, bs;
   bool hB = ScanBasket(POSITION_TYPE_BUY, bb);
   bool hS = ScanBasket(POSITION_TYPE_SELL, bs);
   bool wantB = (which != 1 && hB), wantS = (which != 0 && hS);
   if(!wantB && !wantS) { msg = "Tiada posisi untuk ditutup"; return true; }

   double pl = (wantB ? bb.profit : 0) + (wantS ? bs.profit : 0);
   if(wantB) closeReason[0] = "Tutup dari web";
   if(wantS) closeReason[1] = "Tutup dari web";
   if(which == 2)      CloseAll();
   else if(which == 0) CloseBasket(POSITION_TYPE_BUY);
   else                CloseBasket(POSITION_TYPE_SELL);

   bool leftB = wantB && ScanBasket(POSITION_TYPE_BUY, bb);
   bool leftS = wantS && ScanBasket(POSITION_TYPE_SELL, bs);
   if(leftB || leftS)
   {
      msg = "Sebahagian posisi gagal ditutup (" + IntegerToString((int)trade.ResultRetcode()) + " " +
            trade.ResultRetcodeDescription() + "). EA akan cuba lagi jika arahan dihantar semula.";
      return false;
   }
   msg = "Ditutup | anggaran P/L " + (pl >= 0 ? "+" : "") + DoubleToString(pl, 2) + " " + AccountInfoString(ACCOUNT_CURRENCY);
   return true;
}

void WebExec(long id, string type)
{
   string msg = "";
   bool ok = false;
   bool tradeCmd = (type == "BUY" || type == "SELL" || StringFind(type, "CLOSE_") == 0);
   if(tradeCmd && !WebAllowTrade) { WebAck(id, false, "WebAllowTrade = false dalam input EA"); return; }

   if(type == "BUY")             ok = WebOpen(true, msg);
   else if(type == "SELL")       ok = WebOpen(false, msg);
   else if(type == "CLOSE_BUY")  ok = WebClose(0, msg);
   else if(type == "CLOSE_SELL") ok = WebClose(1, msg);
   else if(type == "CLOSE_ALL")  ok = WebClose(2, msg);
   else if(type == "PAUSE" || type == "RESUME")
   {
      webPaused = (type == "PAUSE");
      GlobalVariableSet(WebGV("PAUSE"), webPaused ? 1 : 0);
      ok  = true;
      msg = webPaused ? "Auto-entri dijeda. Basket sedia ada masih diurus." : "Auto-entri disambung.";
   }
   else msg = "Arahan tidak dikenali: " + type;

   Print("PANEL WEB: arahan #", id, " ", type, " -> ", ok ? "OK" : "GAGAL", " | ", msg);
   WebAck(id, ok, msg);
}

void WebSync()
{
   if(!WebReady()) return;
   ulong now = GetTickCount64();
   if(now < webNextMs) return;
   int gap = MathMax(WebSyncSec, 2) * 1000;
   webNextMs = now + (ulong)gap;

   int nEv  = ArraySize(webEvQ);
   int nAck = ArraySize(webAckQ);
   string ev = "", ak = "";
   for(int i = 0; i < nEv; i++)  ev += (i > 0 ? "," : "") + webEvQ[i];
   for(int i = 0; i < nAck; i++) ak += (i > 0 ? "," : "") + webAckQ[i];
   string body = "{\"after\":" + IntegerToString(webLastCmd) + ",\"status\":" + WebStatusJson() +
                 ",\"events\":[" + ev + "],\"acks\":[" + ak + "]}";

   uchar u[];
   int n = Utf8Bytes(body, u);
   char data[];
   ArrayResize(data, n);
   for(int i = 0; i < n; i++) data[i] = (char)u[i];
   char result[];
   string rh = "";
   string url = WebURL;
   if(StringLen(url) > 0 && StringGetCharacter(url, StringLen(url) - 1) == '/') url = StringSubstr(url, 0, StringLen(url) - 1);
   ResetLastError();
   int code = WebRequest("POST", url + "/api/ea/sync", "Content-Type: application/json\r\nX-EA-Key: " + WebKey + "\r\n",
                         2500, data, result, rh);
   if(code != 200)
   {
      webFails++;
      webNextMs = GetTickCount64() + (ulong)MathMin(gap * (1 + webFails), 30000);   // sambungan gagal: perlahankan
      if(code == -1)
      {
         int err = GetLastError();
         if(err == 4014 && !webUrlWarned)
         {
            webUrlWarned = true;
            Print("Panel Web: benarkan WebRequest untuk ", url, " (Tools > Options > Expert Advisors)");
         }
         else if(err != 4014 && webFails % 20 == 1) Print("Panel Web: gagal sambung (ralat ", err, ")");
      }
      else if(code == 401 && webFails % 20 == 1) Print("Panel Web 401: WebKey tidak sama dengan EA_KEY di Cloudflare.");
      else if(webFails % 20 == 1) Print("Panel Web HTTP ", code);
      return;
   }
   if(webFails > 0) Print("Panel Web: bersambung semula.");
   webFails = 0;

   // buang event & jawapan yang sudah dihantar (yang baru masuk semasa hantar dikekalkan)
   int left = ArraySize(webEvQ) - nEv;
   for(int i = 0; i < left; i++) webEvQ[i] = webEvQ[nEv + i];
   ArrayResize(webEvQ, MathMax(left, 0));
   left = ArraySize(webAckQ) - nAck;
   for(int i = 0; i < left; i++) webAckQ[i] = webAckQ[nAck + i];
   ArrayResize(webAckQ, MathMax(left, 0));

   int rn = ArraySize(result);
   uchar ru[];
   ArrayResize(ru, rn);
   for(int i = 0; i < rn; i++) ru[i] = (uchar)result[i];
   string resp = CharArrayToString(ru, 0, WHOLE_ARRAY, CP_UTF8);
   string lines[];
   int nl = StringSplit(resp, '\n', lines);
   for(int i = 0; i < nl; i++)
   {
      string p[];
      if(StringSplit(lines[i], '|', p) < 3 || p[0] != "CMD") continue;
      long id = StringToInteger(p[1]);
      string type = p[2];
      StringTrimRight(type);
      if(id <= webLastCmd) continue;   // sudah dilaksana (elak buka dua kali)
      webLastCmd = id;
      GlobalVariableSet(WebGV("CMD"), (double)webLastCmd);
      WebExec(id, type);
   }
   if(ArraySize(webAckQ) > 0) webNextMs = GetTickCount64() + 200;   // hantar keputusan arahan segera
}

void OnTimer()
{
   ProcessSound();
   ProcessTelegram();     // v1.1
   CheckDailySummary();   // v1.1
   WebSync();             // v1.5
}

//+------------------------------------------------------------------+
//| v5.3: WAKTU MALAYSIA                                             |
//+------------------------------------------------------------------+
int ServerOffsetHours()
{
   if(ServerGMTOffsetManual > -24) return ServerGMTOffsetManual;
   if(MQLInfoInteger(MQL_TESTER))  return TesterServerGMT;
   long diff = (long)TimeTradeServer() - (long)TimeGMT();
   return (int)MathRound(diff / 3600.0);
}

datetime ServerToMY(datetime t)
{
   return (datetime)((long)t + (long)(8 - ServerOffsetHours()) * 3600);
}

datetime MYNow() { return ServerToMY(TimeCurrent()); }

int MYMinutes()
{
   MqlDateTime dt;
   TimeToStruct(MYNow(), dt);
   return dt.hour * 60 + dt.min;
}

bool InWindow(int m, int a, int b)
{
   if(a == b) return true;
   if(a < b)  return (m >= a && m < b);
   return (m >= a || m < b);
}

// 0 = dagang, 1 = tiada entri baru (urus basket sahaja), 2 = waktu tutup (tutup semua)
int ScheduleState()
{
   if(!UseSchedule) return 0;
   int m     = MYMinutes();
   int start = TradeStartMY_H * 60 + TradeStartMY_M;
   int stop  = StopEntryMY_H  * 60 + StopEntryMY_M;
   int fc    = ForceCloseMY_H * 60 + ForceCloseMY_M;
   if(UseForceClose && InWindow(m, fc, start)) return 2;
   if(!InWindow(m, start, stop)) return 1;
   return 0;
}

string ScheduleText(int s)
{
   if(s == 0) return "DAGANG";
   if(s == 1) return "TIADA ENTRI";
   return "TUTUP (rollover)";
}

//+------------------------------------------------------------------+
//| Pengurusan modal awal hari / minggu (dikekalkan walaupun restart)|
//+------------------------------------------------------------------+
string GVName(string suffix)
{
   // Super Scalp: data hari/kitaran/lot SENDIRI (mula segar walaupun v5.5.9 dah kunci hari ini)
   return "WSS_" + IntegerToString((long)AccountInfoInteger(ACCOUNT_LOGIN)) + "_" +
          IntegerToString(dayKey) + "_" + suffix;
}
// Super Scalp: kiraan permintaan harian DIKONGSI dengan WallStreet Ultra (lindung had server Vantage)
string SharedGVName(string suffix)
{
   return "WSU_" + IntegerToString((long)AccountInfoInteger(ACCOUNT_LOGIN)) + "_" +
          IntegerToString(dayKey) + "_" + suffix;
}

string WGVName(string suffix)
{
   return "WSU_" + IntegerToString((long)AccountInfoInteger(ACCOUNT_LOGIN)) + "_W" +
          IntegerToString(weekIdx) + "_" + suffix;
}

string VSLName(int d, string suffix)
{
   return "WSU_" + IntegerToString((long)AccountInfoInteger(ACCOUNT_LOGIN)) + "_" +
          IntegerToString((long)MagicScalp) + "_VSL" + IntegerToString(d) + "_" + suffix;
}

double CurEquity()
{
   double e = AccountInfoDouble(ACCOUNT_EQUITY);
   if(e <= 0) e = AccountInfoDouble(ACCOUNT_BALANCE);
   return e;
}

void LoadOrInitDayState()
{
   string gStart  = GVName("START");
   string gStartT = GVName("STARTT");
   string gLock   = GVName("LOCK");
   string gReq    = SharedGVName("REQ");   // Super Scalp: dikongsi
   string gLot    = GVName("DAYLOT");
   double saved   = GlobalVariableCheck(gStart) ? GlobalVariableGet(gStart) : 0;

   if(saved > 0)
   {
      startBalance = saved;
      if(GlobalVariableCheck(gStartT)) dayStartTime = (datetime)GlobalVariableGet(gStartT);
      else
      {
         dayStartTime = TimeCurrent();
         GlobalVariableSet(gStartT, (double)dayStartTime);
      }
   }
   else
   {
      double e = CurEquity();
      if(e > 0)
      {
         startBalance = e;
         dayStartTime = TimeCurrent();
         GlobalVariableSet(gStart, e);
         GlobalVariableSet(gStartT, (double)dayStartTime);
      }
      else startBalance = 0;
   }
   dayLocked  = (GlobalVariableCheck(gLock) && GlobalVariableGet(gLock) > 0);
   reqDay     = GlobalVariableCheck(gReq) ? (int)GlobalVariableGet(gReq) : 0;
   dayBaseLot = GlobalVariableCheck(gLot) ? GlobalVariableGet(gLot) : 0;
   // v5.5.6: setting lot berubah sejak lot hari ini dikira? -> kira semula
   if(dayBaseLot > 0 && (!GlobalVariableCheck(GVName("DAYLOTSIG")) || GlobalVariableGet(GVName("DAYLOTSIG")) != LotSig()))
   {
      if(TotalLots() <= 0) ResetDayLot("setting lot berubah");
      else
      {
         lotRecalcPending = true;
         Print("Setting lot berubah: lot dasar baru akan dikira selepas semua basket ditutup.");
      }
   }
   lastFlowCheck = 0;
   LoadCycleState();
}

//+------------------------------------------------------------------+
//| v5.5: KEADAAN KITARAN (disimpan supaya kekal selepas restart)    |
//+------------------------------------------------------------------+
void SaveCycleState()
{
   GlobalVariableSet(GVName("CYCN"), (double)cycleNo);
   GlobalVariableSet(GVName("CYCB"), cycleBase);
   GlobalVariableSet(GVName("CYCT"), (double)cycleStartTime);
   GlobalVariableSet(GVName("CYCP"), (double)cyclePauseUntil);
   GlobalVariableSet(GVName("CYCX"), cycleClosing ? 1.0 : 0.0);
}

// v5.5.6: cap jari setting yang mempengaruhi lot dasar
double LotSig()
{
   string s = "f12|" + IntegerToString(SLPlanLayers) + "|" + IntegerToString(LayerCap()) + "|" + DoubleToString(RiskPerBasketPct, 2) + "|" + (UseRiskLot ? "1" : "0") + "|" +
              IntegerToString((int)LotMode) + "|" + DoubleToString(BaseLot, 2) + "|" + DoubleToString(CapitalPerLotStep, 2) + "|" +
              DoubleToString(MaxLayerLot, 2) + "|" + DoubleToString(MaxTotalLot, 2) + "|" + DoubleToString(Scalp_SL_ATR, 2) + "|" +
              IntegerToString(GridMinPips) + "|" + IntegerToString(GridMaxPips);
   ulong h = 5381;
   for(int i = 0; i < StringLen(s); i++) h = (h * 33 + (ulong)StringGetCharacter(s, i)) % 1099511627776;
   return (double)h;
}

void ResetDayLot(string why)
{
   double old = dayBaseLot;
   dayBaseLot = 0;
   lotRecalcPending = false;
   GlobalVariableDel(GVName("DAYLOT"));
   GlobalVariableDel(GVName("DAYLOTSIG"));
   Print("Lot dasar dikira semula (", why, ") | lama: ", DoubleToString(old, 2));
}

void LoadCycleState()
{
   if(startBalance <= 0) return;
   if(GlobalVariableCheck(GVName("CYCB")) && GlobalVariableGet(GVName("CYCB")) > 0)
   {
      cycleBase       = GlobalVariableGet(GVName("CYCB"));
      cycleNo         = GlobalVariableCheck(GVName("CYCN")) ? (int)GlobalVariableGet(GVName("CYCN")) : 1;
      cycleStartTime  = GlobalVariableCheck(GVName("CYCT")) ? (datetime)GlobalVariableGet(GVName("CYCT")) : dayStartTime;
      cyclePauseUntil = GlobalVariableCheck(GVName("CYCP")) ? (datetime)GlobalVariableGet(GVName("CYCP")) : 0;
      cycleClosing    = GlobalVariableCheck(GVName("CYCX")) && GlobalVariableGet(GVName("CYCX")) > 0;
      if(cycleNo < 1) cycleNo = 1;
   }
   else
   {
      cycleNo         = 1;
      cycleBase       = startBalance;
      cycleStartTime  = dayStartTime;
      cyclePauseUntil = 0;
      cycleClosing    = false;
      SaveCycleState();
   }
}

// Modal rujukan kitaran semasa (ditambah deposit, ditolak withdraw sejak kitaran bermula)
double CycleCapital()
{
   if(cycleBase <= 0) return DayCapital();
   return MathMax(cycleBase + flowCycle, 0.01);
}

void StartNewCycle()
{
   double prevBase = CycleCapital();
   double eq = CurEquity();
   cycleNo++;
   cycleBase       = eq;
   cycleStartTime  = TimeCurrent();
   flowCycle       = 0;
   cyclePauseUntil = TimeCurrent() + MathMax(0, CyclePauseMin) * 60;
   cycleClosing    = false;
   SaveCycleState();
   Print("KITARAN ", cycleNo, " bermula | modal kitaran ", DoubleToString(eq, 2),
         " (sebelum: ", DoubleToString(prevBase, 2), ") | rehat ", CyclePauseMin, " minit");
}

long CurWeekIdx() { return ((long)TimeCurrent() / 86400 + 3) / 7; }   // minggu bermula Isnin (waktu server)

void LoadOrInitWeekState()
{
   string gStart  = WGVName("START");
   string gStartT = WGVName("STARTT");
   string gLock   = WGVName("LOCK");
   double saved   = GlobalVariableCheck(gStart) ? GlobalVariableGet(gStart) : 0;

   if(saved > 0)
   {
      weekStart = saved;
      if(GlobalVariableCheck(gStartT)) weekStartTime = (datetime)GlobalVariableGet(gStartT);
      else
      {
         weekStartTime = TimeCurrent();
         GlobalVariableSet(gStartT, (double)weekStartTime);
      }
   }
   else
   {
      double e = CurEquity();
      if(e > 0)
      {
         weekStart = e;
         weekStartTime = TimeCurrent();
         GlobalVariableSet(gStart, e);
         GlobalVariableSet(gStartT, (double)weekStartTime);
      }
      else weekStart = 0;
   }
   weekLocked = (GlobalVariableCheck(gLock) && GlobalVariableGet(gLock) > 0);
   lastFlowCheck = 0;
}

void WeekRollover()
{
   long idx = CurWeekIdx();
   if(idx != weekIdx)
   {
      weekIdx    = idx;
      weekStart  = 0;
      weekLocked = false;
      LoadOrInitWeekState();
      Print("Minggu baru | Equity mula minggu: ", weekStart);
   }
   if(weekStart <= 0) LoadOrInitWeekState();
}

// Jumlah deposit (+) / withdraw (-) sejak masa 'from' (sejarah lokal, tiada permintaan server)
double NetFlowSince(datetime from)
{
   if(from <= 0) return 0;
   if(!HistorySelect(from + 1, TimeCurrent() + 7 * 86400)) return 0;
   double sum = 0;
   int total = HistoryDealsTotal();
   for(int i = 0; i < total; i++)
   {
      ulong tk = HistoryDealGetTicket(i);
      if(tk == 0) continue;
      ENUM_DEAL_TYPE tp = (ENUM_DEAL_TYPE)HistoryDealGetInteger(tk, DEAL_TYPE);
      if(tp == DEAL_TYPE_BALANCE || tp == DEAL_TYPE_CREDIT)
         sum += HistoryDealGetDouble(tk, DEAL_PROFIT);
   }
   return sum;
}

// v5.5.1: paksa semakan deposit/withdraw sekarang (abaikan jeda 30 saat)
void ForceFlows()
{
   lastFlowCheck = 0;
   UpdateFlows();
}

// v5.5.1: sahkan semula kunci mingguan yang tersimpan (buang kunci palsu akibat deposit)
void ValidateWeekLock()
{
   if(!weekLocked) return;
   if(!UseWeeklyLimits)
   {
      weekLocked = false;   // had mingguan dimatikan -> jangan sekat (GV dibiarkan)
      Print("Had mingguan dimatikan: kunci mingguan diabaikan.");
      return;
   }
   double base = WeekCapital();
   if(base <= 0) return;
   double pl  = CurEquity() - base;
   int    why = GlobalVariableCheck(WGVName("LOCKR")) ? (int)GlobalVariableGet(WGVName("LOCKR")) : 0;
   bool   keep;
   if(why == 2)      keep = true;                         // had rugi sebenar
   else if(why == 1) keep = (WeeklyTargetPct > 0);        // sasaran: kekal hanya jika sasaran masih aktif
   else              keep = (pl <= -base * WeeklyMaxLossPct * 0.8 / 100.0) ||
                            (WeeklyTargetPct > 0 && pl >= base * WeeklyTargetPct / 100.0);
   if(keep) return;
   weekLocked = false;
   GlobalVariableDel(WGVName("LOCK"));
   GlobalVariableDel(WGVName("LOCKR"));
   Print("Kunci mingguan lama DIBUANG (tidak sah sekarang) | P/L minggu ", DoubleToString(pl, 2),
         " | modal minggu ", DoubleToString(base, 2));
}

void UpdateFlows()
{
   if(lastFlowCheck > 0 && TimeCurrent() - lastFlowCheck < 30) return;
   lastFlowCheck = TimeCurrent();
   double fd = NetFlowSince(dayStartTime);
   double fw = NetFlowSince(weekStartTime);
   double fc = NetFlowSince(cycleStartTime);   // v5.5
   if(MathAbs(fd - flowDay) > 0.001 || MathAbs(fw - flowWeek) > 0.001)
      Print("Deposit/withdraw dikesan | hari ini: ", DoubleToString(fd, 2),
            " | minggu ini: ", DoubleToString(fw, 2), " (had harian/mingguan dilaraskan)");
   flowDay   = fd;
   flowWeek  = fw;
   flowCycle = fc;
}

// Modal rujukan hari ini / minggu ini (ditambah deposit, ditolak withdraw)
double DayCapital()
{
   if(startBalance <= 0) return 0;
   return MathMax(startBalance + flowDay, 0.01);
}

double WeekCapital()
{
   if(weekStart <= 0) return 0;
   return MathMax(weekStart + flowWeek, 0.01);
}

int OnInit()
{
   SetupTrader(trade, MagicScalp);

   h_ma9_m1   = iMA(_Symbol, PERIOD_M1,  MA_Fast, 0, MODE_EMA, PRICE_CLOSE);
   h_ma21_m1  = iMA(_Symbol, PERIOD_M1,  MA_Slow, 0, MODE_EMA, PRICE_CLOSE);
   h_rsi_m1   = iRSI(_Symbol, PERIOD_M1, RSI_Period, PRICE_CLOSE);
   h_atr_m1   = iATR(_Symbol, PERIOD_M1, 14);
   h_atr_m5   = iATR(_Symbol, PERIOD_M5, 14);
   h_adx_m15  = iADX(_Symbol, PERIOD_M15, 14);
   h_atr_m15  = iATR(_Symbol, PERIOD_M15, 14);
   h_emaf_m5  = iMA(_Symbol, PERIOD_M15, MTF_Fast, 0, MODE_EMA, PRICE_CLOSE);   // Super Scalp: trend M15
   h_emas_m5  = iMA(_Symbol, PERIOD_M15, MTF_Slow, 0, MODE_EMA, PRICE_CLOSE);
   h_emaf_h1  = iMA(_Symbol, PERIOD_H1, H1_Fast, 0, MODE_EMA, PRICE_CLOSE);
   h_emas_h1  = iMA(_Symbol, PERIOD_H1, H1_Slow, 0, MODE_EMA, PRICE_CLOSE);
   h_emaf_h4  = iMA(_Symbol, PERIOD_H4, H1_Fast, 0, MODE_EMA, PRICE_CLOSE);
   h_emas_h4  = iMA(_Symbol, PERIOD_H4, H1_Slow, 0, MODE_EMA, PRICE_CLOSE);
   h_ema21_m5x = iMA(_Symbol, PERIOD_M5, H1_Fast, 0, MODE_EMA, PRICE_CLOSE);   // v1.4: EMA21 M5
   h_ema50_m5x = iMA(_Symbol, PERIOD_M5, H1_Slow, 0, MODE_EMA, PRICE_CLOSE);   // v1.4: EMA50 M5

   if(h_ma9_m1==INVALID_HANDLE || h_ma21_m1==INVALID_HANDLE || h_rsi_m1==INVALID_HANDLE ||
      h_atr_m1==INVALID_HANDLE || h_atr_m5==INVALID_HANDLE ||
      h_adx_m15==INVALID_HANDLE || h_atr_m15==INVALID_HANDLE ||
      h_emaf_m5==INVALID_HANDLE || h_emas_m5==INVALID_HANDLE ||
      h_emaf_h1==INVALID_HANDLE || h_emas_h1==INVALID_HANDLE ||
      h_emaf_h4==INVALID_HANDLE || h_emas_h4==INVALID_HANDLE ||
      h_ema21_m5x==INVALID_HANDLE || h_ema50_m5x==INVALID_HANDLE)
   {
      Print("Gagal memuatkan indikator.");
      return INIT_FAILED;
   }

   MqlDateTime dt;
   TimeToStruct(TimeCurrent(), dt);
   dayKey = dt.year * 1000 + dt.day_of_year;
   dayPeak = 0;
   LoadOrInitDayState();
   weekIdx = CurWeekIdx();
   LoadOrInitWeekState();
   ForceFlows();
   weekLockValidated = false;   // v5.5.1: sahkan kunci mingguan pada tick pertama (data akaun sudah sedia)

   vpReady = false;
   vpDirty = true;
   vpDrawAnchor = 0;
   vpDrawWidth = 0;
   dashRowsDrawn = 0;
   ObjectsDeleteAll(0, SIG_PREFIX);

   // v5.4: notifikasi - abaikan isyarat bar yang sudah ada semasa EA dipasang
   alertInitBar = iTime(_Symbol, PERIOD_M1, 1);
   alertBarBuy = 0; alertBarSell = 0;
   sndLeft = 0;
   if(AlertsActive()) EventSetMillisecondTimer(250);

   // v1.5: panel web
   webPaused  = GlobalVariableCheck(WebGV("PAUSE")) && GlobalVariableGet(WebGV("PAUSE")) > 0.5;
   webLastCmd = GlobalVariableCheck(WebGV("CMD")) ? (long)GlobalVariableGet(WebGV("CMD")) : 0;
   webNextMs  = 0;
   if(UseWebPanel && webPaused) Print("Panel Web: auto-entri masih DIJEDA (tekan Sambung di website).");

   if(AccountInfoInteger(ACCOUNT_MARGIN_MODE) == ACCOUNT_MARGIN_MODE_RETAIL_NETTING)
      Print("AMARAN: Akaun NETTING. EA direka untuk akaun HEDGING (layer akan digabung).");
   if(GridPipMode == PIP_ORIGINAL)
      Print("AMARAN: GridPipMode = PIP_ORIGINAL. Gap layer sangat rapat untuk emas. Disyorkan PIP_GOLD.");
   if(TrailStartR * Scalp_SL_ATR >= Scalp_TP_ATR)
      Print("AMARAN: trailing bermula selepas TP (TrailStartR x Scalp_SL_ATR >= Scalp_TP_ATR). Trailing tidak akan aktif.");

   Print("=== WallStreet SUPER SCALP v1.6 | ", _Symbol,
         " | kitaran ", cycleNo, " (modal kitaran ", DoubleToString(CycleCapital(), 2), ", kunci +",
         DoubleToString(CycleTargetPct, 0), "% / henti -", DoubleToString(DailyLossPct, 0), "%, sasaran hari ",
         DoubleToString(DailyMaxTargetPct, 0), "%)",
         " | SL/TP ", UseVirtualStops ? "VIRTUAL" : "SERVER",
         " | gap scalp=", DoubleToString(GridMinPips * GridPip(), 2), " hingga ", DoubleToString(GridMaxPips * GridPip(), 2),
         " | risiko basket=", DoubleToString(RiskPerBasketPct, 1), "%",
         " | server GMT", (ServerOffsetHours() >= 0 ? "+" : ""), ServerOffsetHours(),
         " | waktu MY ", TimeToString(MYNow(), TIME_MINUTES), " (", ScheduleText(ScheduleState()), ")",
         " | modal hari ", DoubleToString(startBalance, 2), " | modal minggu ", DoubleToString(weekStart, 2), " ===");
   // v1.1: mesej ujian Telegram
   if(TgReady())
      TgEventHtml(TG_START, Emo(0x2705) + " <b>Super Scalp v1.6 bersambung</b>\n" + HtmlEsc(_Symbol) + " | equity " +
                  DoubleToString(CurEquity(), 2) + " " + AccountInfoString(ACCOUNT_CURRENCY) + " | kitaran " +
                  IntegerToString(cycleNo), false);
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason)
{
   EventKillTimer();
   for(int q = ArraySize(tgQText) - 1; q >= 0; q--) TgDrop(q);   // v1.1
   IndicatorRelease(h_ma9_m1);  IndicatorRelease(h_ma21_m1); IndicatorRelease(h_rsi_m1);
   IndicatorRelease(h_atr_m1);  IndicatorRelease(h_atr_m5);
   IndicatorRelease(h_adx_m15); IndicatorRelease(h_atr_m15);
   IndicatorRelease(h_emaf_m5); IndicatorRelease(h_emas_m5);
   IndicatorRelease(h_emaf_h1); IndicatorRelease(h_emas_h1);
   IndicatorRelease(h_emaf_h4); IndicatorRelease(h_emas_h4);
   IndicatorRelease(h_ema21_m5x); IndicatorRelease(h_ema50_m5x);
   ObjectsDeleteAll(0, DASH_PREFIX);
   ObjectsDeleteAll(0, SIG_PREFIX);
   ObjectsDeleteAll(0, VP_PREFIX);
   ObjectsDeleteAll(0, LVL_PREFIX);   // v5.5.3
   Comment("");
}

//+------------------------------------------------------------------+
//| Utiliti                                                          |
//+------------------------------------------------------------------+
double GetPip()
{
   string s = _Symbol;
   StringToUpper(s);
   if(StringFind(s, "XAU") >= 0 || StringFind(s, "GOLD") >= 0) return 0.10;
   double point = SymbolInfoDouble(_Symbol, SYMBOL_POINT);
   int d = (int)SymbolInfoInteger(_Symbol, SYMBOL_DIGITS);
   if(d == 3 || d == 5) return point * 10.0;
   return point;
}

double GridPip()
{
   if(GridPipMode == PIP_GOLD) return GetPip();
   double point = SymbolInfoDouble(_Symbol, SYMBOL_POINT);
   int d = (int)SymbolInfoInteger(_Symbol, SYMBOL_DIGITS);
   if(d == 3 || d == 5) return point * 10.0;
   return point;
}

double MinStopDist()
{
   double pt  = SymbolInfoDouble(_Symbol, SYMBOL_POINT);
   long   sl  = SymbolInfoInteger(_Symbol, SYMBOL_TRADE_STOPS_LEVEL);
   long   fr  = SymbolInfoInteger(_Symbol, SYMBOL_TRADE_FREEZE_LEVEL);
   double spr = SymbolInfoDouble(_Symbol, SYMBOL_ASK) - SymbolInfoDouble(_Symbol, SYMBOL_BID);
   return (double)MathMax(sl, fr) * pt + spr + 2.0 * pt;
}

double N(double price) { return NormalizeDouble(price, _Digits); }

string Px(double v) { return DoubleToString(v, _Digits); }

bool GetBuf(int h, int shift, int count, double &arr[], int buf = 0)
{
   ArraySetAsSeries(arr, true);
   return CopyBuffer(h, buf, shift, count, arr) == count;
}

double ReadATR15()
{
   double a[];
   return GetBuf(h_atr_m15, 0, 1, a) ? a[0] : 0;
}

double ReadATR5()
{
   double a[];
   return GetBuf(h_atr_m5, 0, 1, a) ? a[0] : 0;
}

double TotalLots()
{
   double total = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      if(PositionGetTicket(i) == 0) continue;
      if(PositionGetString(POSITION_SYMBOL) != _Symbol) continue;
      if((ulong)PositionGetInteger(POSITION_MAGIC) != MagicScalp) continue;
      total += PositionGetDouble(POSITION_VOLUME);
   }
   return total;
}

bool ScanBasket(ENUM_POSITION_TYPE type, BasketInfo &b)
{
   b.count = 0; b.volume = 0; b.avg = 0; b.profit = 0;
   b.lastPrice = 0; b.lastTime = 0; b.firstTime = 0; b.firstPrice = 0; b.minPrice = DBL_MAX; b.maxPrice = 0;
   double pv = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      if(PositionGetTicket(i) == 0) continue;
      if(PositionGetString(POSITION_SYMBOL) != _Symbol) continue;
      if((ulong)PositionGetInteger(POSITION_MAGIC) != MagicScalp) continue;
      if((ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE) != type) continue;

      double vol = PositionGetDouble(POSITION_VOLUME);
      double op  = PositionGetDouble(POSITION_PRICE_OPEN);
      datetime t = (datetime)PositionGetInteger(POSITION_TIME);
      b.count++;
      b.volume += vol;
      pv += op * vol;
      b.profit += PositionGetDouble(POSITION_PROFIT) + PositionGetDouble(POSITION_SWAP);
      if(t >= b.lastTime) { b.lastTime = t; b.lastPrice = op; }
      if(b.firstTime == 0 || t < b.firstTime) { b.firstTime = t; b.firstPrice = op; }
      if(op < b.minPrice) b.minPrice = op;
      if(op > b.maxPrice) b.maxPrice = op;
   }
   if(b.count > 0 && b.volume > 0) b.avg = pv / b.volume;
   return b.count > 0;
}

double GetAnySL(ENUM_POSITION_TYPE type)
{
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      if(PositionGetTicket(i) == 0) continue;
      if(PositionGetString(POSITION_SYMBOL) != _Symbol) continue;
      if((ulong)PositionGetInteger(POSITION_MAGIC) != MagicScalp) continue;
      if((ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE) != type) continue;
      double sl = PositionGetDouble(POSITION_SL);
      if(sl > 0) return sl;
   }
   return 0;
}

//+------------------------------------------------------------------+
//| v5.3: LOG CSV                                                    |
//+------------------------------------------------------------------+
void LogRow(string line)
{
   if(!UseSignalLog) return;
   string fn = "WSS_v10_" + IntegerToString((long)AccountInfoInteger(ACCOUNT_LOGIN)) + ".csv";   // Super Scalp
   int h = FileOpen(fn, FILE_READ | FILE_WRITE | FILE_TXT | FILE_ANSI | FILE_SHARE_READ);
   if(h == INVALID_HANDLE) return;
   if(FileSize(h) == 0)
      FileWriteString(h, "jenis,masa_MY,arah,skor/layer,pencetus/untung,harga/minit,atr_pip/MFE_pip,lot/MAE_pip,sebab\r\n");
   FileSeek(h, 0, SEEK_END);
   FileWriteString(h, line + "\r\n");
   FileClose(h);
}

//+------------------------------------------------------------------+
//| PERLINDUNGAN SERVER                                              |
//+------------------------------------------------------------------+
bool TradingAllowed(string &why)
{
   if(!TerminalInfoInteger(TERMINAL_CONNECTED))      { why = "Terminal tiada sambungan";      return false; }
   if(!TerminalInfoInteger(TERMINAL_TRADE_ALLOWED))  { why = "AutoTrading terminal dimatikan"; return false; }
   if(!MQLInfoInteger(MQL_TRADE_ALLOWED))            { why = "EA tidak dibenarkan berdagang"; return false; }
   if(!AccountInfoInteger(ACCOUNT_TRADE_ALLOWED))    { why = "Akaun tidak dibenarkan berdagang"; return false; }
   if(!AccountInfoInteger(ACCOUNT_TRADE_EXPERT))     { why = "Akaun tidak membenarkan EA";   return false; }
   if(SymbolInfoInteger(_Symbol, SYMBOL_TRADE_MODE) != SYMBOL_TRADE_MODE_FULL)
   { why = "Simbol tidak dibuka untuk dagangan"; return false; }
   long age = (long)(TimeCurrent() - (datetime)SymbolInfoInteger(_Symbol, SYMBOL_TIME));
   if(age > 120) { why = "Harga lapuk (pasaran tutup?)"; return false; }
   return true;
}

bool PreCheckOpen(bool isBuy, double lot, double sl, double tp, string &why)
{
   MqlTradeRequest rq;
   MqlTradeCheckResult ck;
   ZeroMemory(rq);
   ZeroMemory(ck);
   rq.action       = TRADE_ACTION_DEAL;
   rq.symbol       = _Symbol;
   rq.volume       = lot;
   rq.type         = isBuy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
   rq.price        = isBuy ? SymbolInfoDouble(_Symbol, SYMBOL_ASK) : SymbolInfoDouble(_Symbol, SYMBOL_BID);
   rq.sl           = N(sl);
   rq.tp           = N(tp);
   rq.deviation    = 100;
   rq.magic        = MagicScalp;
   rq.type_filling = fillType;

   bool ok = OrderCheck(rq, ck);
   if(!ok || (ck.retcode != 0 && ck.retcode != TRADE_RETCODE_DONE))
   {
      why = IntegerToString((int)ck.retcode) + " " + ck.comment;
      return false;
   }
   return true;
}

bool IsSeriousRetcode(uint rc)
{
   return (rc == TRADE_RETCODE_NO_MONEY           ||
           rc == TRADE_RETCODE_TRADE_DISABLED     ||
           rc == TRADE_RETCODE_MARKET_CLOSED      ||
           rc == TRADE_RETCODE_CLIENT_DISABLES_AT ||
           rc == TRADE_RETCODE_SERVER_DISABLES_AT ||
           rc == TRADE_RETCODE_TOO_MANY_REQUESTS  ||
           rc == TRADE_RETCODE_LIMIT_ORDERS       ||
           rc == TRADE_RETCODE_LIMIT_VOLUME       ||
           rc == TRADE_RETCODE_LIMIT_POSITIONS    ||
           rc == TRADE_RETCODE_CONNECTION);
}

void NoteResult(bool ok)
{
   if(ok) { failStreak = 0; return; }

   failStreak++;
   uint rc = trade.ResultRetcode();
   if(IsSeriousRetcode(rc))
   {
      breakerUntil  = TimeCurrent() + SeriousBreakerMin * 60;
      breakerReason = "Ralat serius " + IntegerToString((int)rc) + " " + trade.ResultRetcodeDescription();
      failStreak = 0;
      Print("PEMUTUS LITAR (serius): ", breakerReason, " | jeda ", SeriousBreakerMin, " minit.");
      NotifyX(AlertOnWarning, "PEMUTUS LITAR: " + breakerReason + " | jeda " + IntegerToString(SeriousBreakerMin) + " minit", SoundWarn, TG_WARN);
      return;
   }
   if(failStreak >= MaxConsecFails)
   {
      breakerUntil  = TimeCurrent() + FailBreakerMin * 60;
      breakerReason = IntegerToString(failStreak) + " permintaan gagal berturut-turut (" +
                      IntegerToString((int)rc) + ")";
      Print("PEMUTUS LITAR: ", breakerReason, " | jeda ", FailBreakerMin, " minit.");
      NotifyX(AlertOnWarning, "PEMUTUS LITAR: " + breakerReason + " | jeda " + IntegerToString(FailBreakerMin) + " minit", SoundWarn, TG_WARN);
      failStreak = 0;
   }
}

void RollReqHour()
{
   long hk = (long)(TimeCurrent() / 3600);
   if(hk != reqHourKey)
   {
      if(reqHourKey >= 0 && reqHour > 0)
         Print("Ringkasan permintaan jam lepas: ", reqHour, " | hari ini: ", reqDay);
      reqHourKey = hk;
      reqHour = 0;
   }
}

// v5.3: tiada lagi 'urgent' yang melangkau bajet. Penutupan sentiasa dibenarkan (dengan jeda sendiri).
bool ReqAllowed(ENUM_REQ kind)
{
   if(kind == REQ_CLOSE) return true;
   RollReqHour();
   if(TimeCurrent() < breakerUntil) { blockReason = "Pemutus litar: " + breakerReason; return false; }
   if(reqHour >= MaxRequestsPerHour) { blockReason = "Had permintaan sejam dicapai"; return false; }
   if(reqDay  >= MaxRequestsPerDay)  { blockReason = "Had permintaan sehari dicapai"; return false; }
   return true;
}

void ReqCount()
{
   RollReqHour();
   reqHour++;
   reqDay++;
   GlobalVariableSet(SharedGVName("REQ"), (double)reqDay);   // Super Scalp: dikongsi

   // v5.5: amaran awal sebelum had permintaan (sekali setiap jam / hari)
   if(ReqWarnPct > 0 && AlertOnWarning)
   {
      int wH = (int)MathCeil(MaxRequestsPerHour * ReqWarnPct / 100.0);
      int wD = (int)MathCeil(MaxRequestsPerDay  * ReqWarnPct / 100.0);
      if(reqHour == wH)
         Notify("AMARAN PERMINTAAN: " + IntegerToString(reqHour) + "/" + IntegerToString(MaxRequestsPerHour) +
                " jam ini. Semak EA jika luar biasa.", SoundWarn, TG_WARN);
      else if(reqDay == wD)
         Notify("AMARAN PERMINTAAN: " + IntegerToString(reqDay) + "/" + IntegerToString(MaxRequestsPerDay) +
                " hari ini. Semak EA jika luar biasa.", SoundWarn, TG_WARN);
   }
}

bool SendModify(ulong ticket, double sl, double tp)
{
   ReqCount();
   bool ok = trade.PositionModify(ticket, N(sl), N(tp));
   NoteResult(ok);
   if(!ok)
      Print("Modify gagal #", ticket, " | ", trade.ResultRetcode(), " ", trade.ResultRetcodeDescription());
   return ok;
}

// v5.3: semak terminal dulu; ralat serius -> jeda lebih lama
bool SendClose(ulong ticket)
{
   string why = "";
   if(!TradingAllowed(why))
   {
      closePauseUntil = TimeCurrent() + CloseSeriousPauseSec;
      Print("Tutup ditangguh #", ticket, " | ", why, " | cuba semula selepas ", CloseSeriousPauseSec, " saat");
      return false;
   }
   ReqCount();
   bool ok = trade.PositionClose(ticket);
   NoteResult(ok);
   if(!ok)
   {
      uint rc = trade.ResultRetcode();
      int pause = IsSeriousRetcode(rc) ? CloseSeriousPauseSec : CloseRetrySec;
      closePauseUntil = TimeCurrent() + pause;
      Print("Tutup gagal #", ticket, " | ", rc, " ", trade.ResultRetcodeDescription(), " | jeda ", pause, " saat");
   }
   return ok;
}

//+------------------------------------------------------------------+
//| Penutupan                                                        |
//+------------------------------------------------------------------+
void CloseBasket(ENUM_POSITION_TYPE type)
{
   if(TimeCurrent() < closePauseUntil) return;
   ulong tickets[];
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong t = PositionGetTicket(i);
      if(t == 0) continue;
      if(PositionGetString(POSITION_SYMBOL) != _Symbol) continue;
      if((ulong)PositionGetInteger(POSITION_MAGIC) != MagicScalp) continue;
      if((ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE) != type) continue;
      int n = ArraySize(tickets);
      ArrayResize(tickets, n + 1);
      tickets[n] = t;
   }
   for(int k = 0; k < ArraySize(tickets); k++)
      if(!SendClose(tickets[k])) break;
}

void CloseAll()
{
   if(TimeCurrent() < closePauseUntil) return;
   ulong tickets[];
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong t = PositionGetTicket(i);
      if(t == 0) continue;
      if(PositionGetString(POSITION_SYMBOL) != _Symbol) continue;
      if((ulong)PositionGetInteger(POSITION_MAGIC) != MagicScalp) continue;
      int n = ArraySize(tickets);
      ArrayResize(tickets, n + 1);
      tickets[n] = t;
   }
   bool allOk = true;
   for(int k = 0; k < ArraySize(tickets); k++)
   {
      if(!SendClose(tickets[k])) { allOk = false; break; }
   }
   if(allOk)
   {
      counterMode[0] = counterMode[1] = false;
      urgentMod[0] = urgentMod[1] = false;
      syncMod[0] = syncMod[1] = false;
      pendingDir = 0;
   }
}

void LockedCleanup()
{
   if(TimeCurrent() - lastLockClose < 30) return;
   if(TotalLots() <= 0) return;
   lastLockClose = TimeCurrent();
   closeReason[0] = "Had harian/mingguan"; closeReason[1] = "Had harian/mingguan";
   CloseAll();
}

//+------------------------------------------------------------------+
//| Gap layer dinamik ikut kelajuan candle M1                        |
//+------------------------------------------------------------------+
double CandleSpeedRatio()
{
   double a[];
   if(!GetBuf(h_atr_m1, 1, 1, a) || a[0] <= 0) return 1.0;
   double hi[], lo[];
   ArraySetAsSeries(hi, true);
   ArraySetAsSeries(lo, true);
   if(CopyHigh(_Symbol, PERIOD_M1, 0, 2, hi) < 2) return 1.0;
   if(CopyLow(_Symbol, PERIOD_M1, 0, 2, lo)  < 2) return 1.0;
   double r0 = hi[0] - lo[0];
   double r1 = hi[1] - lo[1];
   return MathMax(r0, r1) / a[0];
}

double DynamicGridDist()
{
   double ratio = CandleSpeedRatio();
   double span  = MathMax(GridSpeedFast - GridSpeedSlow, 0.01);
   double t     = (ratio - GridSpeedSlow) / span;
   t = MathMax(0.0, MathMin(1.0, t));
   double lo = MathMin(GridMinPips, GridMaxPips);
   double hi = MathMax(GridMinPips, GridMaxPips);
   double pips = lo + (hi - lo) * t;
   curSpeed    = ratio;
   curGridPips = pips;
   return pips * GridPip();
}

//+------------------------------------------------------------------+
//| Anggaran rugi basket jika semua kena SL (negatif = rugi)         |
//+------------------------------------------------------------------+
double WorstLossAtSL(ENUM_POSITION_TYPE type, double sl, double newLot, double newPrice)
{
   double total = 0;
   ENUM_ORDER_TYPE ot = (type == POSITION_TYPE_BUY) ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      if(PositionGetTicket(i) == 0) continue;
      if(PositionGetString(POSITION_SYMBOL) != _Symbol) continue;
      if((ulong)PositionGetInteger(POSITION_MAGIC) != MagicScalp) continue;
      if((ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE) != type) continue;
      double p = 0;
      if(OrderCalcProfit(ot, _Symbol, PositionGetDouble(POSITION_VOLUME),
                         PositionGetDouble(POSITION_PRICE_OPEN), sl, p))
         total += p;
   }
   if(newLot > 0)
   {
      double p = 0;
      if(OrderCalcProfit(ot, _Symbol, newLot, newPrice, sl, p)) total += p;
   }
   return total;
}

//+------------------------------------------------------------------+
//| Lot dasar (layer 1) berdasarkan modal + risiko                   |
//+------------------------------------------------------------------+
double RiskBaseLot(double atr5, double planGrid)
{
   double minL = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
   double maxL = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MAX);
   double step = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);
   if(step <= 0) step = 0.01;
   int dg = (int)MathMax(0, MathRound(-MathLog10(step)));

   if(!UseRiskLot) return NormalizeDouble(MathMax(BaseLot, minL), dg);
   if(atr5 <= 0)   return NormalizeDouble(MathMax(BaseLot, minL), dg);

   double px = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   double vpu = 0;
   if(!OrderCalcProfit(ORDER_TYPE_BUY, _Symbol, 1.0, px, px + 1.0, vpu) || vpu <= 0)
      return NormalizeDouble(MathMax(BaseLot, minL), dg);

   double capital   = (DayCapital() > 0) ? DayCapital() : AccountInfoDouble(ACCOUNT_BALANCE);
   double riskMoney = capital * RiskPerBasketPct / 100.0;
   int    n   = MathMax(1, LayerCap());

   // v5.5.8: lot dasar b supaya SEMUA layer (b, 2b, 3b, 4b) kena SL basket = RiskPerBasketPct modal hari ini
   // v1.2: SL basket ikut SLPlanLayers; layer yang jatuh di luar SL tidak akan dibuka (tidak dikira)
   int    sN = SLPlanN(n);
   double denom = 0;
   for(int k = 0; k < n; k++)
   {
      double dk = Scalp_SL_ATR * atr5 + (sN - 1 - k) * planGrid;
      if(dk > 0) denom += (k + 1) * dk;
   }
   if(denom <= 0) return NormalizeDouble(minL, dg);
   double b = riskMoney / (vpu * denom);

   // had pilihan (hanya jika ditetapkan > 0) + had broker
   if(MaxLayerLot > 0) b = MathMin(b, MaxLayerLot / n);
   if(MaxTotalLot > 0) b = MathMin(b, MaxTotalLot / (n * (n + 1) / 2.0));
   b = MathMin(b, maxL / n);
   b = MathFloor(b / step + 1e-8) * step;
   return NormalizeDouble(MathMax(b, minL), dg);
}

double RefATR5()
{
   double a[];
   ArraySetAsSeries(a, true);
   int got = CopyBuffer(h_atr_m5, 0, 1, 288, a);
   if(got >= 50)
   {
      double sum = 0;
      for(int i = 0; i < got; i++) sum += a[i];
      return sum / got;
   }
   return ReadATR5();
}

double DayBaseLot()
{
   if(dayBaseLot > 0) return dayBaseLot;

   double minL = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
   double step = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);
   if(step <= 0) step = 0.01;
   int dg = (int)MathMax(0, MathRound(-MathLog10(step)));

   double refAtr = RefATR5();
   double plan   = 0.5 * (GridMinPips + GridMaxPips) * GridPip();
   double lot    = RiskBaseLot(refAtr, plan);

   if(UseRiskLot && LotMode == LOT_CAPITAL && CapitalPerLotStep > 0 && DayCapital() > 0)
   {
      double capLot = MathFloor(DayCapital() / CapitalPerLotStep) * step;
      capLot = MathMax(capLot, minL);
      lot = MathMin(lot, capLot);
   }
   lot = NormalizeDouble(MathMax(lot, minL), dg);

   bool valid = (!UseRiskLot) || (refAtr > 0 && startBalance > 0);
   if(valid)
   {
      dayBaseLot = lot;
      GlobalVariableSet(GVName("DAYLOT"), lot);
      GlobalVariableSet(GVName("DAYLOTSIG"), LotSig());   // v5.5.6
      Print("LOT DASAR HARI INI: ", DoubleToString(lot, dg), " | modal ", DoubleToString(DayCapital(), 2),
            " | mod ", LotMode == LOT_CAPITAL ? "MODAL" : "RISIKO", " | dikunci hingga esok");
   }
   return lot;
}

double LayerLot(int layers, double baseLot)
{
   double lot = baseLot * (layers + 1);
   if(MaxLayerLot > 0) lot = MathMin(lot, MaxLayerLot);           // v5.5.8: 0 = auto

   double total = TotalLots();
   if(MaxTotalLot > 0 && total + lot > MaxTotalLot) lot = MaxTotalLot - total;

   double minL = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
   double maxL = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MAX);
   double step = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);
   if(step <= 0) step = 0.01;

   lot = MathFloor(lot / step + 1e-8) * step;
   if(lot < minL - 1e-8) return 0;
   if(lot > maxL) lot = maxL;

   double lvl = AccountInfoDouble(ACCOUNT_MARGIN_LEVEL);
   if(lvl > 0 && lvl < MinMarginLevel) return 0;

   double need = 0;
   if(!OrderCalcMargin(ORDER_TYPE_BUY, _Symbol, lot, SymbolInfoDouble(_Symbol, SYMBOL_ASK), need)) return 0;
   if(need > AccountInfoDouble(ACCOUNT_MARGIN_FREE) * MarginUsePct / 100.0) return 0;

   int dg = (int)MathMax(0, MathRound(-MathLog10(step)));
   return NormalizeDouble(lot, dg);
}

//+------------------------------------------------------------------+
//| v5.3: FILTER BERITA (kalendar MT5, waktu server)                 |
//+------------------------------------------------------------------+
void UpdateNews()
{
   if(!UseNewsFilter)              { newsBlocked = false; newsInfo = "mati"; return; }
   if(MQLInfoInteger(MQL_TESTER))  { newsBlocked = false; newsInfo = "tidak aktif (tester)"; return; }
   if(lastNewsCheck > 0 && TimeCurrent() - lastNewsCheck < 60) return;
   lastNewsCheck = TimeCurrent();

   datetime now = TimeTradeServer();
   MqlCalendarValue v[];
   newsBlocked = false;
   newsInfo    = "tiada berita besar 6 jam";
   datetime nextT = 0;
   string   nextName = "";

   int n = CalendarValueHistory(v, now - NewsMinAfter * 60, now + 6 * 3600, NULL, NewsCurrency);
   for(int i = 0; i < n; i++)
   {
      MqlCalendarEvent ev;
      if(!CalendarEventById(v[i].event_id, ev)) continue;
      if(ev.importance != CALENDAR_IMPORTANCE_HIGH) continue;
      datetime t = v[i].time;
      if(t >= now - NewsMinAfter * 60 && t <= now + NewsMinBefore * 60)
      {
         newsBlocked = true;
         newsInfo = "SEKAT: " + ev.name + " (" + TimeToString(ServerToMY(t), TIME_MINUTES) + " MY)";
         return;
      }
      if(t > now && (nextT == 0 || t < nextT)) { nextT = t; nextName = ev.name; }
   }
   if(nextT > 0) newsInfo = "seterusnya: " + nextName + " (" + TimeToString(ServerToMY(nextT), TIME_MINUTES) + " MY)";
}

//+------------------------------------------------------------------+
//| Filter                                                           |
//+------------------------------------------------------------------+
bool FiltersCheck(string &why)
{
   int sch = ScheduleState();
   if(sch != 0) { why = "Luar waktu dagangan (" + ScheduleText(sch) + ")"; return false; }
   if(newsBlocked) { why = "Berita: " + newsInfo; return false; }

   double a[];
   if(!GetBuf(h_atr_m15, 0, 1, a)) { why = "Menunggu data ATR"; return false; }
   double atr15 = a[0];
   if(atr15 <= 0) { why = "ATR tidak sah"; return false; }

   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double spread = ask - bid;
   if(spread > atr15 * MaxSpreadATRPct / 100.0) { why = "Spread terlalu besar"; return false; }
   if(MaxSpreadAbsPoints > 0 && spread / SymbolInfoDouble(_Symbol, SYMBOL_POINT) > MaxSpreadAbsPoints)
   { why = "Spread melebihi had mutlak"; return false; }

   if(UseATRFilter)
   {
      double p = atr15 / GetPip();
      if(p < ATR_Min_Pips) { why = "ATR terlalu rendah"; return false; }
      if(p > ATR_Max_Pips) { why = "ATR terlalu tinggi"; return false; }
   }
   if(UseADXFilter)
   {
      double adx[];
      if(!GetBuf(h_adx_m15, 0, 1, adx)) { why = "Menunggu data ADX"; return false; }
      if(adx[0] < ADX_Min) { why = "ADX rendah (pasaran mendatar)"; return false; }
   }
   return true;
}

bool FiltersOK()
{
   string why = "";
   if(FiltersCheck(why)) return true;
   blockReason = why;
   return false;
}

//+------------------------------------------------------------------+
//| Trend M5 / H1, +DI/-DI, Volume Profile                           |
//+------------------------------------------------------------------+
// Super Scalp: trend satu TF = EMA21 vs EMA50 (bar tertutup) + harga tutup vs EMA21
int TFTrend(int hFast, int hSlow, ENUM_TIMEFRAMES tf)
{
   double f[], sl[];
   if(!GetBuf(hFast, 1, 1, f) || !GetBuf(hSlow, 1, 1, sl)) return 0;
   double c = iClose(_Symbol, tf, 1);
   if(f[0] > sl[0] && (!TrendNeedPriceAboveFast || c > f[0])) return 1;
   if(f[0] < sl[0] && (!TrendNeedPriceAboveFast || c < f[0])) return -1;
   return 0;
}

int MTFTrend() { return TFTrend(h_emaf_m5, h_emas_m5, PERIOD_M15); }   // M15

bool MTFAligned(int dir)
{
   if(!UseMTFFilter) return true;
   return (MTFTrend() == dir);
}

int H1Trend() { return TFTrend(h_emaf_h1, h_emas_h1, PERIOD_H1); }
int H4Trend() { return TFTrend(h_emaf_h4, h_emas_h4, PERIOD_H4); }

bool H4Aligned(int dir)
{
   if(!UseH4Filter) return true;
   return (H4Trend() == dir);
}

bool H1Aligned(int dir)
{
   if(!UseH1Filter) return true;
   return (H1Trend() == dir);
}

// v1.4: trend M5
int M5Trend() { return TFTrend(h_ema21_m5x, h_ema50_m5x, PERIOD_M5); }

// v1.4: penapis arah scalp (mod A / mod B)
bool ScalpTrendOK(int dir)
{
   if(!UseMTFFilter) return true;
   if(ScalpMode == SCALP_ALIGNED)
      return (M5Trend() == dir && MTFTrend() == dir && H1Trend() == dir);

   // ---- Mod B: berlapis ----
   // 1. Bias H1: harga tutup H1 di sebelah EMA50 H1
   double e50h1[];
   if(!GetBuf(h_emas_h1, 1, 1, e50h1)) return false;
   double c1 = iClose(_Symbol, PERIOD_H1, 1);
   if(dir ==  1 && !(c1 > e50h1[0])) return false;
   if(dir == -1 && !(c1 < e50h1[0])) return false;
   // 2. Trend M15: EMA21 vs EMA50 + ADX M15 cukup kuat
   double f15[], s15[], adx[];
   if(!GetBuf(h_emaf_m5, 1, 1, f15) || !GetBuf(h_emas_m5, 1, 1, s15) || !GetBuf(h_adx_m15, 1, 1, adx)) return false;
   if(dir ==  1 && !(f15[0] > s15[0])) return false;
   if(dir == -1 && !(f15[0] < s15[0])) return false;
   if(adx[0] < ScalpADXMin) return false;
   // 3. Setup M5: harga pullback dekat EMA21 M5 (tidak kejar harga yang sudah lari)
   double e21m5[];
   if(!GetBuf(h_ema21_m5x, 1, 1, e21m5)) return false;
   double atr5 = ReadATR5();
   if(atr5 <= 0) return false;
   double px = (dir == 1) ? SymbolInfoDouble(_Symbol, SYMBOL_ASK) : SymbolInfoDouble(_Symbol, SYMBOL_BID);
   return (MathAbs(px - e21m5[0]) <= PullbackATR * atr5);
}

bool DIAligned(int dir)
{
   if(!UseDIFilter) return true;
   double pd[], md[];
   if(!GetBuf(h_adx_m15, 1, 1, pd, 1) || !GetBuf(h_adx_m15, 1, 1, md, 2)) return false;
   return (dir == 1) ? (pd[0] > md[0]) : (md[0] > pd[0]);
}

bool VPAllows(int dir)
{
   if(!UseVPFilter || !vpReady) return true;
   double atr5 = ReadATR5();
   if(atr5 <= 0) return true;
   double zone = VPZoneATR * atr5;
   if(dir == 1)
   {
      double px = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
      if(vpVAH - px >= 0 && vpVAH - px <= zone) return false;   // betul-betul bawah VAH (rintangan)
      if(vpPOC - px >= 0 && vpPOC - px <= zone) return false;   // betul-betul bawah POC
   }
   else
   {
      double px = SymbolInfoDouble(_Symbol, SYMBOL_BID);
      if(px - vpVAL >= 0 && px - vpVAL <= zone) return false;   // betul-betul atas VAL (sokongan)
      if(px - vpPOC >= 0 && px - vpPOC <= zone) return false;   // betul-betul atas POC
   }
   return true;
}

//+------------------------------------------------------------------+
//| Isyarat scalp                                                    |
//+------------------------------------------------------------------+
int ScalpSignal(datetime &barTime)
{
   double f[], s[], r[], am[];
   if(!GetBuf(h_ma9_m1, 0, 4, f))  return 0;
   if(!GetBuf(h_ma21_m1, 0, 4, s)) return 0;
   if(!GetBuf(h_rsi_m1, 0, 4, r))  return 0;
   if(!GetBuf(h_atr_m1, 1, 1, am) || am[0] <= 0) return 0;

   int need = BreakoutBars + 2;
   double op[], hi[], lo[], cl[];
   datetime tm[];
   ArraySetAsSeries(op, true); ArraySetAsSeries(hi, true); ArraySetAsSeries(lo, true);
   ArraySetAsSeries(cl, true); ArraySetAsSeries(tm, true);
   if(CopyOpen(_Symbol, PERIOD_M1, 0, need, op)  < need) return 0;
   if(CopyHigh(_Symbol, PERIOD_M1, 0, need, hi)  < need) return 0;
   if(CopyLow(_Symbol, PERIOD_M1, 0, need, lo)   < need) return 0;
   if(CopyClose(_Symbol, PERIOD_M1, 0, need, cl) < need) return 0;
   if(CopyTime(_Symbol, PERIOD_M1, 0, need, tm)  < need) return 0;
   barTime = tm[1];

   bool upTrend = (f[1] > s[1]);
   bool dnTrend = (f[1] < s[1]);

   double hh = -DBL_MAX, ll = DBL_MAX;
   for(int i = 2; i < 2 + BreakoutBars; i++)
   {
      if(hi[i] > hh) hh = hi[i];
      if(lo[i] < ll) ll = lo[i];
   }

   bool rsiBuy  = (r[1] >= RSI_BuyMin  && r[1] <= RSI_BuyMax);
   bool rsiSell = (r[1] >= RSI_SellMin && r[1] <= RSI_SellMax);

   int trigB = 0, trigS = 0;
   string tB = "", tS = "";
   if(TrigCross)
   {
      if(f[2] <= s[2] && f[1] > s[1]) { trigB++; tB += "X"; }
      if(f[2] >= s[2] && f[1] < s[1]) { trigS++; tS += "X"; }
   }
   if(TrigPullback)
   {
      if(upTrend && lo[1] <= f[1] && cl[1] > f[1] && r[1] > r[2]) { trigB++; tB += "P"; }
      if(dnTrend && hi[1] >= f[1] && cl[1] < f[1] && r[1] < r[2]) { trigS++; tS += "P"; }
   }
   if(TrigBreakout)
   {
      if(upTrend && cl[1] > hh) { trigB++; tB += "B"; }
      if(dnTrend && cl[1] < ll) { trigS++; tS += "B"; }
   }
   double rng = hi[1] - lo[1];
   if(UseMomentumCandle)
   {
      double body = MathAbs(cl[1] - op[1]);
      if(rng > 0 && body >= MomentumBodyATR * am[0])
      {
         if(upTrend && cl[1] > op[1] && (cl[1] - lo[1]) / rng >= 0.75) { trigB++; tB += "M"; }
         if(dnTrend && cl[1] < op[1] && (hi[1] - cl[1]) / rng >= 0.75) { trigS++; tS += "M"; }
      }
   }

   int sb = trigB, ss = trigS;
   if(trigB > 0) { if(r[1] > r[2]) sb++; if(cl[1] > f[1]) sb++; }
   if(trigS > 0) { if(r[1] < r[2]) ss++; if(cl[1] < f[1]) ss++; }

   // v5.3: elak masuk selepas candle terlalu panjang (kejar harga di hujung pergerakan)
   bool longCandle = (MaxSignalCandleATR > 0 && rng > MaxSignalCandleATR * am[0]);

   bool buy  = (!longCandle && trigB > 0 && sb >= MinScore && rsiBuy  &&
                ScalpTrendOK(1)  && DIAligned(1)  && VPAllows(1));    // v1.4
   bool sell = (!longCandle && trigS > 0 && ss >= MinScore && rsiSell &&
                ScalpTrendOK(-1) && DIAligned(-1) && VPAllows(-1));    // v1.4

   if(buy && !sell)  { lastSigScore = sb; lastSigTrig = tB; return 1; }
   if(sell && !buy)  { lastSigScore = ss; lastSigTrig = tS; return -1; }
   return 0;
}

bool PendingStillValid(int dir)
{
   double f[], s[], r[];
   if(!GetBuf(h_ma9_m1, 0, 1, f))  return false;
   if(!GetBuf(h_ma21_m1, 0, 1, s)) return false;
   if(!GetBuf(h_rsi_m1, 0, 1, r))  return false;
   if(dir == 1)  return (f[0] > s[0] && r[0] >= RSI_BuyMin  && r[0] <= RSI_BuyMax  && ScalpTrendOK(1));    // v1.4
   if(dir == -1) return (f[0] < s[0] && r[0] >= RSI_SellMin && r[0] <= RSI_SellMax && ScalpTrendOK(-1));   // v1.4
   return false;
}

bool LayerBounceOK(bool isBuy, double beyond, double grid)
{
   if(!LayerNeedBounce) return true;
   if(grid > 0 && beyond >= LayerForceGridMult * grid) return true;
   double o[], c[];
   ArraySetAsSeries(o, true); ArraySetAsSeries(c, true);
   if(CopyOpen(_Symbol, PERIOD_M1, 1, 1, o)  < 1) return false;
   if(CopyClose(_Symbol, PERIOD_M1, 1, 1, c) < 1) return false;
   return isBuy ? (c[0] > o[0]) : (c[0] < o[0]);
}

//+------------------------------------------------------------------+
//| v5.3: simpan SL virtual (supaya kekal selepas restart)           |
//+------------------------------------------------------------------+
void SaveVSL(int d, datetime firstT)
{
   if(!UseVirtualStops || basketSL[d] <= 0 || firstT <= 0) return;
   if(MathAbs(basketSL[d] - lastSavedVSL[d]) < _Point) return;
   GlobalVariableSet(VSLName(d, "PX"), basketSL[d]);
   GlobalVariableSet(VSLName(d, "T"),  (double)firstT);
   lastSavedVSL[d] = basketSL[d];
}

double LoadVSL(int d, datetime firstT)
{
   string gp = VSLName(d, "PX"), gt = VSLName(d, "T");
   if(!GlobalVariableCheck(gp) || !GlobalVariableCheck(gt)) return 0;
   if((datetime)GlobalVariableGet(gt) != firstT) return 0;    // milik basket lama
   return GlobalVariableGet(gp);
}

void ClearVSL(int d)
{
   GlobalVariableDel(VSLName(d, "PX"));
   GlobalVariableDel(VSLName(d, "T"));
   GlobalVariableDel(VSLName(d, "N"));   // v5.5.2
   GlobalVariableDel(VSLName(d, "BL"));  // v5.5.6
   lastSavedVSL[d] = 0;
}

//+------------------------------------------------------------------+
//| Buka layer scalp                                                 |
//| v5.3: mod virtual -> hard SL kecemasan dipasang sekali, TP = 0   |
//+------------------------------------------------------------------+
bool OpenScalpLayer(bool isBuy, int layers, double atr5, double planGrid)
{
   int d = isBuy ? 0 : 1;
   string why = "";

   if(!TradingAllowed(why))
   {
      blockReason = why;
      nextOpenAllowed = TimeCurrent() + BlockPauseSec;
      return false;
   }

   if(layers == 0 || basketBaseLot[d] <= 0)
      basketBaseLot[d] = DayBaseLot();

   double lot = LayerLot(layers, basketBaseLot[d]);
   if(lot <= 0)
   {
      blockReason = "Margin/lot tidak mencukupi";
      nextOpenAllowed = TimeCurrent() + BlockPauseSec;
      return false;
   }

   ENUM_POSITION_TYPE ptype = isBuy ? POSITION_TYPE_BUY : POSITION_TYPE_SELL;
   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double ms  = MinStopDist();
   double buf = HardSLBufferATR * atr5;
   double vsl, hsl, tp;

   int nFit = BasketCap(d);
   if(layers == 0)
   {
      nFit = FitLayers(lot, atr5, planGrid);   // v5.5.2
      if(nFit <= 0)
      {
         blockReason = "L1 ditahan: SL 1 layer pun melebihi had risiko " + DoubleToString(LayerRiskPct, 0) + "%";
         nextOpenAllowed = TimeCurrent() + BlockPauseSec;
         return false;
      }
      double slDist = Scalp_SL_ATR * atr5 + (SLPlanN(nFit) - 1) * planGrid;   // v1.2: SL macam SLPlanLayers
      vsl = isBuy ? ask - slDist : bid + slDist;
      hsl = UseVirtualStops ? (isBuy ? vsl - buf : vsl + buf) : vsl;
   }
   else
   {
      vsl = basketSL[d];
      if(vsl <= 0 && !UseVirtualStops) vsl = GetAnySL(ptype);
      if(vsl <= 0) { nextOpenAllowed = TimeCurrent() + BlockPauseSec; return false; }
      if((isBuy && vsl > bid - ms) || (!isBuy && vsl < ask + ms))
      {
         blockReason = "SL basket terlalu dekat (layer ditahan)";
         nextOpenAllowed = TimeCurrent() + BlockPauseSec;
         return false;
      }
      if(UseVirtualStops)
      {
         hsl = hardSL[d];
         if(hsl <= 0) hsl = GetAnySL(ptype);
         if(hsl <= 0) hsl = isBuy ? vsl - buf : vsl + buf;
      }
      else hsl = vsl;
   }

   double entryPx = isBuy ? ask : bid;
   double worst   = WorstLossAtSL(ptype, vsl, lot, entryPx);
   double limit   = DayCapital() * LayerRiskPct / 100.0;
   if(worst < -limit)
   {
      blockReason = "Layer " + IntegerToString(layers + 1) + " ditahan (had risiko modal " +
                    DoubleToString(LayerRiskPct, 0) + "%)";
      nextOpenAllowed = TimeCurrent() + BlockPauseSec;
      return false;
   }

   if(UseVirtualStops) tp = 0;
   else                tp = isBuy ? ask + Scalp_TP_ATR * atr5 : bid - Scalp_TP_ATR * atr5;

   if(!PreCheckOpen(isBuy, lot, hsl, tp, why))
   {
      blockReason = "Semakan order gagal: " + why;
      nextOpenAllowed = TimeCurrent() + OrderFailPauseSec;
      Print("OrderCheck tolak layer ", layers + 1, " | ", why);
      return false;
   }

   string cmt = (isBuy ? "S Buy L" : "S Sell L") + IntegerToString(layers + 1);
   ReqCount();
   bool ok = isBuy ? trade.Buy(lot, _Symbol, 0, N(hsl), N(tp), cmt)
                   : trade.Sell(lot, _Symbol, 0, N(hsl), N(tp), cmt);
   NoteResult(ok);
   if(ok)
   {
      if(layers == 0)
      {
         basketSL[d]  = vsl;
         hardSL[d]    = hsl;
         basketATR[d] = atr5;
         lastSavedVSL[d] = 0;
         basketLayerCap[d] = nFit;                                   // v5.5.2
         GlobalVariableSet(VSLName(d, "BL"), basketBaseLot[d]);     // v5.5.6: lot dasar basket ini
         GlobalVariableSet(VSLName(d, "N"), (double)nFit);
         if(nFit < LayerCap())
            Print("Pasaran laju: basket ini dihadkan ", nFit, " layer (SL ", LayerCap(), " layer melebihi had risiko ",
                  DoubleToString(LayerRiskPct, 0), "%)");
         LogRow("OPEN," + TimeToString(MYNow(), TIME_DATE | TIME_MINUTES) + "," + (isBuy ? "BUY" : "SELL") + "," +
                IntegerToString(entryScore) + "," + entryTrig + "," + Px(entryPx) + "," +
                DoubleToString(atr5 / GetPip(), 1) + "," + DoubleToString(lot, 2) + ",");
      }
      if(!UseVirtualStops) syncMod[d] = true;
      lastTradeTime = TimeCurrent();
      nextOpenAllowed = TimeCurrent() + CooldownSeconds;
      entriesThisHour++;
      Print(cmt, " | lot ", lot, " (dasar ", basketBaseLot[d], ") | SL ", UseVirtualStops ? "virtual " : "", N(vsl),
            UseVirtualStops ? " (hard " + Px(hsl) + ")" : "", " | gap ", DoubleToString(curGridPips, 1),
            " pip | rugi maks di SL ", DoubleToString(worst, 2));

      // v5.4: notifikasi entri / layer
      double fillPx = trade.ResultPrice();
      if(fillPx <= 0) fillPx = entryPx;
      if((layers == 0 && AlertOnEntry) || (layers > 0 && AlertOnLayer))
         Notify((layers == 0 ? "ENTRI " : "LAYER ") + (isBuy ? "BUY" : "SELL") + " L" + IntegerToString(layers + 1) +
                " " + DoubleToString(lot, 2) + " lot @ " + Px(fillPx) + " | SL " + (UseVirtualStops ? "virtual " : "") +
                Px(vsl), SoundEntry);

      // v1.1: Telegram entri / layer
      if(layers == 0)
      {
         double tpE = isBuy ? fillPx + Scalp_TP_ATR * atr5 : fillPx - Scalp_TP_ATR * atr5;
         TgEventHtml(TG_ENTRY, Emo(isBuy ? 0x1F7E2 : 0x1F534) + " <b>" + (isBuy ? "BUY" : "SELL") + " " + HtmlEsc(_Symbol) +
                     "</b> L1 " + DoubleToString(lot, 2) + " lot @ " + Px(fillPx) + "\n" +
                     "Trend M5 " + TrendTxt(M5Trend()) + "  M15 " + TrendTxt(MTFTrend()) + "  H1 " + TrendTxt(H1Trend()) +
                     (ScalpMode == SCALP_LAYERED ? " (mod B)" : " (mod A)") + "\n" +
                     "SL " + (UseVirtualStops ? "virtual " : "") + Px(vsl) + " | TP ~" + Px(tpE) + "\n" +
                     "Kitaran " + IntegerToString(cycleNo) + " | lot dasar " + DoubleToString(basketBaseLot[d], 2), true);
      }
      else
         TgEventHtml(TG_LAYER, Emo(0x2795) + " <b>L" + IntegerToString(layers + 1) + " " + (isBuy ? "BUY" : "SELL") + "</b> " +
                     DoubleToString(lot, 2) + " lot @ " + Px(fillPx) + " | SL " + Px(vsl), false);
   }
   else
   {
      nextOpenAllowed = TimeCurrent() + OrderFailPauseSec;
      Print("Order gagal: ", cmt, " | ", trade.ResultRetcode(), " ", trade.ResultRetcodeDescription());
   }
   return ok;
}

//+------------------------------------------------------------------+
//| Mod counter                                                      |
//+------------------------------------------------------------------+
void ApplyCounter(bool buyBasket, datetime barT, double atr5, int newDir)
{
   int d = buyBasket ? 0 : 1;
   if(barT == counterBar[d]) return;
   counterBar[d] = barT;

   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double ms  = MinStopDist();
   double dist = MathMax(CounterSL_ATR * atr5, ms * 1.2);

   if(basketSL[d] <= 0 && !UseVirtualStops) basketSL[d] = GetAnySL(buyBasket ? POSITION_TYPE_BUY : POSITION_TYPE_SELL);
   double cand = buyBasket ? bid - dist : ask + dist;

   if(basketSL[d] > 0)
   {
      if(buyBasket  && cand > basketSL[d]) basketSL[d] = cand;
      if(!buyBasket && cand < basketSL[d]) basketSL[d] = cand;
   }
   else basketSL[d] = cand;

   counterMode[d] = true;
   if(!UseVirtualStops) urgentMod[d] = true;
   pendingDir     = newDir;
   pendingUntil   = TimeCurrent() + CounterPendingMin * 60;
   Print("COUNTER: basket ", buyBasket ? "BUY" : "SELL", " diketatkan | SL baru ", N(basketSL[d]),
         " | menunggu entri ", newDir == 1 ? "BUY" : "SELL");
}

void ScalpLogic()
{
   // v5.3: tunggu rekod basket yang baru tutup selesai (recovery + log)
   if(basketEndSeen[0] > 0 || basketEndSeen[1] > 0) { blockReason = "Merekod basket yang ditutup"; return; }

   double atr5 = ReadATR5();
   if(atr5 <= 0) return;

   double grid     = DynamicGridDist();
   double planGrid = 0.5 * (GridMinPips + GridMaxPips) * GridPip();

   datetime barT = 0;
   int sig = ScalpSignal(barT);
   int    sigScore = lastSigScore;
   string sigTrig  = lastSigTrig;

   BasketInfo bb, bs;
   bool hasB = ScanBasket(POSITION_TYPE_BUY, bb);
   bool hasS = ScanBasket(POSITION_TYPE_SELL, bs);
   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   datetime curBar = iTime(_Symbol, PERIOD_M1, 0);

   if(pendingDir != 0 && TimeCurrent() >= pendingUntil)
   {
      pendingDir = 0;
      counterMode[0] = false;
      counterMode[1] = false;
   }

   if(UseCounterMode && sig != 0)
   {
      if(sig == -1 && hasB && !hasS) ApplyCounter(true,  barT, atr5, -1);
      if(sig ==  1 && hasS && !hasB) ApplyCounter(false, barT, atr5,  1);
   }

   bool canOpen = (TimeCurrent() >= nextOpenAllowed) && ReqAllowed(REQ_OPEN);

   if(!hasB && !hasS)
   {
      if(!canOpen) return;
      if(webPaused) { blockReason = "Auto-entri dijeda dari web"; return; }   // v1.5

      int  entrySig    = sig;
      bool fromPending = false;
      if(entrySig == 0 && pendingDir != 0 && PendingStillValid(pendingDir))
      {
         entrySig    = pendingDir;
         fromPending = true;
      }
      entryScore = fromPending ? 0 : sigScore;
      entryTrig  = fromPending ? "COUNTER" : sigTrig;

      if(entrySig == 1)
      {
         bool fresh = fromPending ? (curBar != pendingTryBar) : (barT != lastBuySigBar);
         if(fresh)
         {
            if(fromPending) pendingTryBar = curBar; else lastBuySigBar = barT;
            if(OpenScalpLayer(true, 0, atr5, planGrid))
            {
               pendingDir = 0;
               counterMode[0] = counterMode[1] = false;
            }
         }
      }
      else if(entrySig == -1)
      {
         bool fresh = fromPending ? (curBar != pendingTryBar) : (barT != lastSellSigBar);
         if(fresh)
         {
            if(fromPending) pendingTryBar = curBar; else lastSellSigBar = barT;
            if(OpenScalpLayer(false, 0, atr5, planGrid))
            {
               pendingDir = 0;
               counterMode[0] = counterMode[1] = false;
            }
         }
      }
      return;
   }

   if(hasB && !hasS)
   {
      if(canOpen && !counterMode[0] && bb.count < BasketCap(0) && ask <= bb.lastPrice - grid && LayerBounceOK(true, bb.lastPrice - ask, grid) &&
         !(layerTryCnt[0] == bb.count && layerTryBar[0] == curBar))
      {
         layerTryCnt[0] = bb.count;
         layerTryBar[0] = curBar;
         OpenScalpLayer(true, bb.count, atr5, planGrid);
      }
      return;
   }

   if(hasS && !hasB)
   {
      if(canOpen && !counterMode[1] && bs.count < BasketCap(1) && bid >= bs.lastPrice + grid && LayerBounceOK(false, bid - bs.lastPrice, grid) &&
         !(layerTryCnt[1] == bs.count && layerTryBar[1] == curBar))
      {
         layerTryCnt[1] = bs.count;
         layerTryBar[1] = curBar;
         OpenScalpLayer(false, bs.count, atr5, planGrid);
      }
      return;
   }
}

//+------------------------------------------------------------------+
//| v5.3: keputusan basket daripada sejarah (lokal)                  |
//+------------------------------------------------------------------+
double BasketResult(int d, datetime from)
{
   if(from <= 0) return 0;
   if(!HistorySelect(from - 5, TimeCurrent() + 3600)) return 0;
   ENUM_DEAL_TYPE inType  = (d == 0) ? DEAL_TYPE_BUY  : DEAL_TYPE_SELL;
   ENUM_DEAL_TYPE outType = (d == 0) ? DEAL_TYPE_SELL : DEAL_TYPE_BUY;
   double sum = 0;
   int total = HistoryDealsTotal();
   for(int i = 0; i < total; i++)
   {
      ulong tk = HistoryDealGetTicket(i);
      if(tk == 0) continue;
      if(HistoryDealGetString(tk, DEAL_SYMBOL) != _Symbol) continue;
      if((ulong)HistoryDealGetInteger(tk, DEAL_MAGIC) != MagicScalp) continue;
      ENUM_DEAL_TYPE   tp = (ENUM_DEAL_TYPE)HistoryDealGetInteger(tk, DEAL_TYPE);
      ENUM_DEAL_ENTRY  en = (ENUM_DEAL_ENTRY)HistoryDealGetInteger(tk, DEAL_ENTRY);
      double comm = HistoryDealGetDouble(tk, DEAL_COMMISSION);
      if(en == DEAL_ENTRY_IN && tp == inType) sum += comm;
      else if((en == DEAL_ENTRY_OUT || en == DEAL_ENTRY_OUT_BY) && tp == outType)
         sum += HistoryDealGetDouble(tk, DEAL_PROFIT) + HistoryDealGetDouble(tk, DEAL_SWAP) + comm;
   }
   return sum;
}

void FinalizeBasket(int d)
{
   double res = BasketResult(d, basketFirst[d]);
   int    mins = (basketFirst[d] > 0) ? (int)((TimeCurrent() - basketFirst[d]) / 60) : 0;
   string why  = (closeReason[d] != "") ? closeReason[d] : "SL/TP server atau manual";
   bool   recTrig = false;   // v5.4

   if(res < 0)
   {
      consecutiveLosses++;
      if(UseRecoveryMode && consecutiveLosses >= MaxConsecutiveLoss)
      {
         recoveryUntil = TimeCurrent() + RecoveryPauseMin * 60;
         consecutiveLosses = 0;
         Print("Recovery Mode aktif ", RecoveryPauseMin, " minit (", MaxConsecutiveLoss, " basket rugi berturut-turut).");
         recTrig = true;
         NotifyX(AlertOnWarning, "RECOVERY aktif " + IntegerToString(RecoveryPauseMin) + " minit (" +
                                   IntegerToString(MaxConsecutiveLoss) + " basket rugi berturut-turut)", SoundWarn, TG_WARN);
      }
   }
   else if(res > 0) consecutiveLosses = 0;

   Print("Basket ", d == 0 ? "BUY" : "SELL", " selesai | ", basketMaxCnt[d], " layer | keputusan ",
         DoubleToString(res, 2), " | ", mins, " minit | ", why);
   LogRow("CLOSE," + TimeToString(MYNow(), TIME_DATE | TIME_MINUTES) + "," + (d == 0 ? "BUY" : "SELL") + "," +
          IntegerToString(basketMaxCnt[d]) + "," + DoubleToString(res, 2) + "," + IntegerToString(mins) + "," +
          DoubleToString(basketMFE[d] / GetPip(), 1) + "," + DoubleToString(basketMAE[d] / GetPip(), 1) + "," + why);

   // v5.4: notifikasi basket tutup (amaran recovery di atas lebih penting - jangan tindih bunyinya)
   // v5.5: tiada bunyi basket jika ditutup oleh kunci kitaran / had (sudah ada bunyi ringkasan sendiri)
   bool summaryClose = (why == "Kunci kitaran" || why == "Sasaran harian" || why == "Had rugi kitaran" ||
                        why == "Sasaran mingguan" || why == "Had rugi mingguan" || why == "Kunci untung harian" ||
                        why == "Had harian/mingguan");
   if(AlertOnClose && !summaryClose && !(recTrig && AlertOnWarning))
      Notify("BASKET " + (d == 0 ? "BUY" : "SELL") + " TUTUP | " + (res >= 0 ? "+" : "") + DoubleToString(res, 2) + " " +
             AccountInfoString(ACCOUNT_CURRENCY) + " | " + IntegerToString(basketMaxCnt[d]) + " layer | " +
             IntegerToString(mins) + " minit | " + why, SoundClose);

   // v1.1: statistik harian + Telegram basket tutup
   {
      double capT = DayCapital();
      double beTh = (capT > 0) ? capT * 0.0005 : 0;   // BE = untung/rugi < 0.05% modal
      if(res > beTh)       { TgStatAdd("SWIN", 1);  TgStatAdd("SGW", res); }
      else if(res < -beTh) { TgStatAdd("SLOSS", 1); TgStatAdd("SGL", -res); }
      else                   TgStatAdd("SBE", 1);
      double dayPl = CurEquity() - capT;
      string cur = AccountInfoString(ACCOUNT_CURRENCY);
      TgEventHtml(TG_CLOSE, Emo(res >= 0 ? 0x2705 : 0x274C) + " <b>BASKET " + (d == 0 ? "BUY" : "SELL") + " TUTUP " +
                  (res >= 0 ? "+" : "") + DoubleToString(res, 2) + " " + cur + "</b> (" + (res >= 0 ? "+" : "") +
                  DoubleToString(capT > 0 ? res / capT * 100.0 : 0, 2) + "%)\n" +
                  IntegerToString(basketMaxCnt[d]) + " layer | " + IntegerToString(mins) + " minit | " + HtmlEsc(why) + "\n" +
                  "Hari ini: " + (dayPl >= 0 ? "+" : "") + DoubleToString(dayPl, 2) + " " + cur + " (" +
                  (dayPl >= 0 ? "+" : "") + DoubleToString(capT > 0 ? dayPl / capT * 100.0 : 0, 2) + "%)",
                  TgScreenshot && !summaryClose);
   }

   basketActive[d]  = false;
   basketEndSeen[d] = 0;
   basketFirst[d]   = 0;
   basketMFE[d] = 0; basketMAE[d] = 0; basketMaxCnt[d] = 0;
   closeReason[d] = "";
   ClearVSL(d);
}

void CloseBasketWhy(ENUM_POSITION_TYPE type, string why)
{
   int d = (type == POSITION_TYPE_BUY) ? 0 : 1;
   if(closeReason[d] == "") closeReason[d] = why;
   CloseBasket(type);
}

//+------------------------------------------------------------------+
//| (mod bukan virtual sahaja) modify SL/TP di server                |
//+------------------------------------------------------------------+
int ModifyBasket(ENUM_POSITION_TYPE type, double sl, double tp, double atr)
{
   int d = (type == POSITION_TYPE_BUY) ? 0 : 1;
   string why = "";
   if(!TradingAllowed(why)) return -1;
   if(!ReqAllowed(REQ_MODIFY)) return -1;

   double pt = SymbolInfoDouble(_Symbol, SYMBOL_POINT);
   double minStep = MathMax(ModifyMinStepATR * atr, 10.0 * pt);
   long   fr = SymbolInfoInteger(_Symbol, SYMBOL_TRADE_FREEZE_LEVEL);
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   double px  = (type == POSITION_TYPE_BUY) ? bid : ask;

   int sent = 0;
   bool attempted = false;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong t = PositionGetTicket(i);
      if(t == 0) continue;
      if(PositionGetString(POSITION_SYMBOL) != _Symbol) continue;
      if((ulong)PositionGetInteger(POSITION_MAGIC) != MagicScalp) continue;
      if((ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE) != type) continue;

      double cs = PositionGetDouble(POSITION_SL);
      double ct = PositionGetDouble(POSITION_TP);

      bool needSL = (sl > 0) && (cs <= 0 || MathAbs(cs - sl) >= minStep);
      bool needTP = (tp > 0) && (ct <= 0 || MathAbs(ct - tp) >= minStep);
      if(!needSL && !needTP) continue;

      if(fr > 0)
      {
         if(cs > 0 && MathAbs(px - cs) <= fr * pt) continue;
         if(ct > 0 && MathAbs(px - ct) <= fr * pt) continue;
      }

      if(!ReqAllowed(REQ_MODIFY)) break;
      attempted = true;
      if(!SendModify(t, needSL ? sl : cs, needTP ? tp : ct)) break;
      sent++;
   }
   if(attempted) lastModTime[d] = TimeCurrent();
   return sent;
}

void ResetBasketVars(int d)
{
   basketSL[d] = 0; hardSL[d] = 0; basketATR[d] = 0; basketBaseLot[d] = 0;
   basketLayerCap[d] = 0;   // v5.5.2
   basketTP[d] = 0;         // v5.5.3
   tightOn[d] = false;      // Super Scalp
   counterMode[d] = false;
   urgentMod[d] = false; syncMod[d] = false;
   lastModBar[d] = 0;
}

//+------------------------------------------------------------------+
//| Pengurusan basket                                                |
//+------------------------------------------------------------------+
void ManageScalpBasket(ENUM_POSITION_TYPE type)
{
   bool isBuy = (type == POSITION_TYPE_BUY);
   int  d = isBuy ? 0 : 1;
   BasketInfo b;
   if(!ScanBasket(type, b))
   {
      if(basketActive[d])
      {
         if(basketEndSeen[d] == 0) basketEndSeen[d] = TimeCurrent();
         else if(TimeCurrent() - basketEndSeen[d] >= 3) FinalizeBasket(d);
      }
      ResetBasketVars(d);
      return;
   }

   if(!basketActive[d])
   {
      basketActive[d] = true;
      basketMFE[d] = 0; basketMAE[d] = 0; basketMaxCnt[d] = 0;
      closeReason[d] = "";
   }
   basketEndSeen[d] = 0;
   basketFirst[d]   = b.firstTime;
   if(b.count > basketMaxCnt[d]) basketMaxCnt[d] = b.count;

   double capital = DayCapital();

   // basket stop loss (rugi floating)
   if(capital > 0 && b.profit <= -(capital * BasketMaxLossPct / 100.0))
   {
      Print("Basket ", isBuy ? "BUY" : "SELL", " ditutup: rugi maksimum basket (", b.profit, ").");
      CloseBasketWhy(type, "Rugi maks basket");
      return;
   }

   // keluar pantas
   if(capital > 0)
   {
      if(UseQuickProfit && b.count >= 2 && b.profit >= capital * BasketProfitPct / 100.0)
      {
         Print("Basket ", isBuy ? "BUY" : "SELL", " ditutup: untung pantas (", DoubleToString(b.profit, 2), ").");
         CloseBasketWhy(type, "Untung pantas");
         return;
      }
      long ageSec = (b.firstTime > 0) ? (long)(TimeCurrent() - b.firstTime) : 0;
      if(UseTimeStop && ageSec >= MaxBasketMinutes * 60 && b.profit >= capital * TimeStopMinProfitPct / 100.0)
      {
         Print("Basket ", isBuy ? "BUY" : "SELL", " ditutup: henti masa ", MaxBasketMinutes,
               " minit (", DoubleToString(b.profit, 2), ").");
         CloseBasketWhy(type, "Henti masa (untung)");
         return;
      }
      if(UseLossTimeStop && ageSec >= MaxBasketLossMinutes * 60)
      {
         Print("Basket ", isBuy ? "BUY" : "SELL", " ditutup: terlalu lama ", MaxBasketLossMinutes,
               " minit (", DoubleToString(b.profit, 2), ").");
         CloseBasketWhy(type, "Henti masa (lama)");
         return;
      }
   }

   double atrNow = ReadATR5();
   if(basketATR[d] <= 0) basketATR[d] = atrNow;
   if(basketATR[d] <= 0) return;
   double atr = basketATR[d];

   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double ms  = MinStopDist();

   // pulihkan SL selepas restart
   if(basketSL[d] <= 0)
   {
      double sl0 = UseVirtualStops ? LoadVSL(d, b.firstTime) : GetAnySL(type);
      if(sl0 <= 0) sl0 = isBuy ? b.minPrice - Scalp_SL_ATR * atr : b.maxPrice + Scalp_SL_ATR * atr;
      basketSL[d] = sl0;
   }
   if(UseVirtualStops && hardSL[d] <= 0) hardSL[d] = GetAnySL(type);
   if(basketLayerCap[d] <= 0 && GlobalVariableCheck(VSLName(d, "N")) && GlobalVariableCheck(VSLName(d, "T")) &&
      (datetime)GlobalVariableGet(VSLName(d, "T")) == b.firstTime)
      basketLayerCap[d] = (int)GlobalVariableGet(VSLName(d, "N"));   // v5.5.2
   if(basketBaseLot[d] <= 0 && GlobalVariableCheck(VSLName(d, "BL")) && GlobalVariableCheck(VSLName(d, "T")) &&
      (datetime)GlobalVariableGet(VSLName(d, "T")) == b.firstTime)
      basketBaseLot[d] = GlobalVariableGet(VSLName(d, "BL"));        // v5.5.6: layer seterusnya guna lot basket asal

   double R = Scalp_SL_ATR * atr;
   double profitDist = isBuy ? (bid - b.avg) : (b.avg - ask);
   if(profitDist > basketMFE[d]) basketMFE[d] = profitDist;
   if(profitDist < basketMAE[d]) basketMAE[d] = profitDist;

   // Break-even
   if(UseBreakEven && profitDist >= BE_TriggerR * R)
   {
      double cand = isBuy ? b.avg + BE_LockATR * atr : b.avg - BE_LockATR * atr;
      if(isBuy  && cand > basketSL[d] && cand < bid - ms) basketSL[d] = cand;
      if(!isBuy && cand < basketSL[d] && cand > ask + ms) basketSL[d] = cand;
   }
   // Trailing ATR
   if(UseTrailing && profitDist >= TrailStartR * R)
   {
      double cand = isBuy ? bid - TrailATR * atr : ask + TrailATR * atr;
      if(isBuy  && cand > basketSL[d] && cand < bid - ms) basketSL[d] = cand;
      if(!isBuy && cand < basketSL[d] && cand > ask + ms) basketSL[d] = cand;
   }
   // v5.5.5: TRAILING ikut HARGA PURATA basket (SL hanya bergerak ke arah untung, semua virtual)
   if((UseStepTrail || UseEarlyLock) && b.avg > 0)
   {
      double pip    = GetPip();
      double moved  = isBuy ? (bid - b.avg) : (b.avg - ask);   // untung dari purata (termasuk spread)
      double lockD  = -1;
      string stage  = "";

      // kunci awal (pilihan)
      if(UseEarlyLock && moved >= EarlyLockStartPips * pip)
      {
         lockD = EarlyLockPips * pip;
         stage = "kunci awal";
      }
      // trailing: +StepStart -> kunci (StepStart - StepLock); setiap +StepEvery lagi -> +StepAdd
      if(UseStepTrail && StepEveryPips > 0 && moved >= StepStartPips * pip)
      {
         int    steps = (int)MathFloor((moved - StepStartPips * pip) / (StepEveryPips * pip) + 1e-9);
         double tl    = (StepStartPips - StepLockPips) * pip + steps * StepAddPips * pip;
         if(tl > lockD) { lockD = tl; stage = "trailing"; }
      }
      if(lockD >= 0)
      {
         double cand   = isBuy ? b.avg + lockD : b.avg - lockD;
         double before = basketSL[d];
         if(isBuy  && cand > basketSL[d] && cand < bid - ms) basketSL[d] = cand;
         if(!isBuy && cand < basketSL[d] && cand > ask + ms) basketSL[d] = cand;
         if(basketSL[d] != before)
            Print("TRAIL ", isBuy ? "BUY" : "SELL", " (", stage, "): untung ", DoubleToString(moved / pip, 0),
                  " pip dari purata ", Px(b.avg), " (", b.count, " layer) -> SL virtual ", Px(basketSL[d]),
                  " (+", DoubleToString(lockD / pip, 0), " pip dari purata)");
      }
   }

   // Super Scalp: TRAILING RAPAT - untung +TightStart pip dari purata -> SL ikut harga TightDist pip (virtual)
   if(UseTightTrail && b.avg > 0 && TightDistPips > 0)
   {
      double pip   = GetPip();
      double moved = isBuy ? (bid - b.avg) : (b.avg - ask);
      if(moved >= TightStartPips * pip)
      {
         double atrNow = ReadATR5();
         if(atrNow <= 0) atrNow = atr;
         double distP  = TightDistPips * pip;                                    // v1.4
         if(TightDistUseATR) distP = MathMax(distP, TightDistATR * atrNow);
         double cand = isBuy ? bid - distP : ask + distP;
         if(isBuy  && cand > basketSL[d] && cand < bid - ms) basketSL[d] = cand;
         if(!isBuy && cand < basketSL[d] && cand > ask + ms) basketSL[d] = cand;
         if(!tightOn[d])
         {
            tightOn[d] = true;
            TgEventHtml(TG_TRAIL, Emo(0x1F3AF) + " <b>TRAILING AKTIF " + (isBuy ? "BUY" : "SELL") + "</b> | untung " +
                        DoubleToString(moved / pip, 0) + " pip dari purata " + Px(b.avg) + " | SL ikut " +
                        DoubleToString(distP / pip, 1) + " pip", false);   // v1.1 / v1.4
            Print("TRAIL RAPAT ", isBuy ? "BUY" : "SELL", " AKTIF: untung ", DoubleToString(moved / pip, 0),
                  " pip dari purata ", Px(b.avg), " (", b.count, " layer) -> SL virtual ", Px(basketSL[d]),
                  " (", DoubleToString(distP / pip, 1), " pip di belakang harga)");
         }
      }
   }

   double tpPx = isBuy ? b.avg + Scalp_TP_ATR * atr : b.avg - Scalp_TP_ATR * atr;
   basketTP[d] = tpPx;   // v5.5.3: paparan sahaja

   // ===================== v5.3: MOD VIRTUAL =====================
   if(UseVirtualStops)
   {
      SaveVSL(d, b.firstTime);
      // v1.3: SL awal = hard SL di server. EA hanya tutup sendiri bila SL sudah diketatkan
      //       (trailing/BE/counter) - elak EA & server berebut tutup posisi yang sama.
      bool slTight = (hardSL[d] <= 0) ||
                     (isBuy ? basketSL[d] > hardSL[d] + GetPip() : basketSL[d] < hardSL[d] - GetPip());
      bool eaCloseSL = (!LetServerHitSL || slTight);
      if(isBuy)
      {
         if(bid <= basketSL[d] && eaCloseSL)
         {
            Print("Basket BUY ditutup: SL virtual ", Px(basketSL[d]), " | untung ", DoubleToString(b.profit, 2));
            CloseBasketWhy(type, profitDist > 0 ? "SL virtual (BE/trailing)" : "SL virtual");
         }
         else if(bid >= tpPx)
         {
            Print("Basket BUY ditutup: TP virtual ", Px(tpPx), " | untung ", DoubleToString(b.profit, 2));
            CloseBasketWhy(type, "TP virtual");
         }
      }
      else
      {
         if(ask >= basketSL[d] && eaCloseSL)
         {
            Print("Basket SELL ditutup: SL virtual ", Px(basketSL[d]), " | untung ", DoubleToString(b.profit, 2));
            CloseBasketWhy(type, profitDist > 0 ? "SL virtual (BE/trailing)" : "SL virtual");
         }
         else if(ask <= tpPx)
         {
            Print("Basket SELL ditutup: TP virtual ", Px(tpPx), " | untung ", DoubleToString(b.profit, 2));
            CloseBasketWhy(type, "TP virtual");
         }
      }
      return;
   }

   // ===================== mod lama: SL/TP di server =====================
   double tp = tpPx;
   if(isBuy  && tp < ask + ms) tp = 0;
   if(!isBuy && tp > bid - ms) tp = 0;

   double sl = basketSL[d];
   if(isBuy  && sl >= bid - ms) return;
   if(!isBuy && sl <= ask + ms) return;

   datetime curBar = iTime(_Symbol, PERIOD_M1, 0);
   bool floorOK = (TimeCurrent() - lastModTime[d] >= ModifyMinSeconds);
   bool allow   = urgentMod[d];
   if(!allow && floorOK)
   {
      if(!UseBarModify)               allow = true;
      else if(curBar != lastModBar[d]) allow = true;
      else if(syncMod[d])              allow = true;
   }
   if(!allow) return;

   int sent = ModifyBasket(type, sl, tp, atr);
   if(sent < 0) return;
   lastModBar[d] = curBar;
   urgentMod[d]  = false;
   syncMod[d]    = false;
}

//+------------------------------------------------------------------+
//| Had harian & mingguan                                            |
//+------------------------------------------------------------------+
void DayRollover()
{
   MqlDateTime dt;
   TimeToStruct(TimeCurrent(), dt);
   int key = dt.year * 1000 + dt.day_of_year;
   if(key != dayKey)
   {
      Print("Ringkasan permintaan hari lepas: ", reqDay);
      dayKey = key;
      dayPeak = 0;
      dayLocked = false;
      consecutiveLosses = 0;
      recoveryUntil = 0;
      startBalance = 0;
      reqDay = 0;
      dayBaseLot = 0;
      flowDay = 0;
      // v5.5: reset kitaran untuk hari baru
      cycleNo = 1; cycleBase = 0; cycleStartTime = 0; cyclePauseUntil = 0; cycleClosing = false; flowCycle = 0;
      LoadOrInitDayState();
      Print("Hari baru | Equity mula: ", startBalance);
   }
   if(startBalance <= 0) LoadOrInitDayState();
}

bool CheckDailyLimits()
{
   double base = DayCapital();
   if(base <= 0) return false;
   double eq = AccountInfoDouble(ACCOUNT_EQUITY);
   double pl = eq - base;

   // v5.5: sedang kunci kitaran -> pastikan semua ditutup, kemudian mula kitaran baru
   if(cycleClosing)
   {
      if(TotalLots() > 0)
      {
         if(TimeCurrent() - lastCycleClose >= 10)
         {
            lastCycleClose = TimeCurrent();
            closeReason[0] = "Kunci kitaran"; closeReason[1] = "Kunci kitaran";
            CloseAll();
         }
         return false;
      }
      StartNewCycle();
      return false;
   }

   double cBase = CycleCapital();
   if(cBase <= 0) cBase = base;
   double cpl = eq - cBase;

   // v5.5.1: sebelum mengunci apa-apa, semak semula deposit/withdraw SERTA-MERTA
   // (elak deposit dikira untung / withdraw dikira rugi dalam jurang 30 saat)
   bool anyHit = (cpl <= -cBase * DailyLossPct / 100.0) ||
                 (DailyMaxTargetPct > 0 && pl >= base * DailyMaxTargetPct / 100.0) ||
                 (UseCycleLock && CycleTargetPct > 0 && cpl >= cBase * CycleTargetPct / 100.0);
   if(anyHit)
   {
      ForceFlows();
      base  = DayCapital();
      if(base <= 0) return false;
      pl    = eq - base;
      cBase = CycleCapital();
      if(cBase <= 0) cBase = base;
      cpl   = eq - cBase;
   }

   // 1. Had rugi: % daripada modal KITARAN semasa
   if(cpl <= -cBase * DailyLossPct / 100.0)
   {
      closeReason[0] = "Had rugi kitaran"; closeReason[1] = "Had rugi kitaran";
      CloseAll();
      dayLocked = true;
      GlobalVariableSet(GVName("LOCK"), 1);
      Print("Had rugi ", DailyLossPct, "% kitaran ", cycleNo, " dicapai (", DoubleToString(cpl, 2),
            "). Hari ini: ", DoubleToString(pl, 2), ". EA berhenti hari ini.");
      NotifyX(AlertOnWarning, "HAD RUGI KITARAN " + IntegerToString(cycleNo) + " (-" + DoubleToString(DailyLossPct, 1) +
                                "%) | hari ini " + (pl >= 0 ? "+" : "") + DoubleToString(pl / base * 100.0, 1) +
                                "%. EA berhenti hari ini.", SoundWarn, TG_CYCLE);
      return false;
   }

   // 2. Sasaran maksimum hari (dari modal pagi)
   if(DailyMaxTargetPct > 0 && pl >= base * DailyMaxTargetPct / 100.0)
   {
      closeReason[0] = "Sasaran harian"; closeReason[1] = "Sasaran harian";
      CloseAll();
      dayLocked = true;
      GlobalVariableSet(GVName("LOCK"), 1);
      Print("SASARAN HARIAN ", DailyMaxTargetPct, "% dicapai (+", DoubleToString(pl, 2), "). EA berhenti hari ini.");
      NotifyX(AlertOnCycle, "SASARAN HARIAN " + DoubleToString(DailyMaxTargetPct, 0) + "% DICAPAI (+" +
                              DoubleToString(pl / base * 100.0, 1) + "%). EA berhenti hari ini.", SoundCycle, TG_CYCLE);
      return false;
   }

   // 3. Kunci kitaran
   if(UseCycleLock && CycleTargetPct > 0 && cpl >= cBase * CycleTargetPct / 100.0)
   {
      cycleClosing   = true;
      lastCycleClose = TimeCurrent();
      SaveCycleState();
      closeReason[0] = "Kunci kitaran"; closeReason[1] = "Kunci kitaran";
      CloseAll();
      Print("KITARAN ", cycleNo, " DIKUNCI | +", DoubleToString(cpl, 2), " (", DoubleToString(cpl / cBase * 100.0, 1),
            "%) | hari ini +", DoubleToString(pl / base * 100.0, 1), "%");
      NotifyX(AlertOnCycle, "KITARAN " + IntegerToString(cycleNo) + " DIKUNCI +" + DoubleToString(cpl / cBase * 100.0, 1) +
                              "% | hari ini +" + DoubleToString(pl / base * 100.0, 1) + "% | rehat " +
                              IntegerToString(CyclePauseMin) + " minit", SoundCycle, TG_CYCLE);
      return false;
   }

   // 4. Kunci untung lama (pilihan, default mati)
   if(!UseTrailLock) return true;
   if(pl > dayPeak) dayPeak = pl;
   double target = base * DailyTargetPct / 100.0;
   if(dayPeak >= target && pl <= dayPeak * DailyLockPct / 100.0)
   {
      ForceFlows();   // v5.5.1
      base = DayCapital();
      if(base <= 0) return false;
      pl = eq - base;
      if(!(dayPeak >= base * DailyTargetPct / 100.0 && pl <= dayPeak * DailyLockPct / 100.0)) return true;
      closeReason[0] = "Kunci untung harian"; closeReason[1] = "Kunci untung harian";
      CloseAll();
      dayLocked = true;
      GlobalVariableSet(GVName("LOCK"), 1);
      Print("Untung harian dikunci. Puncak: ", dayPeak, " | Kini: ", pl);
      NotifyX(AlertOnWarning, "UNTUNG HARIAN DIKUNCI | puncak " + DoubleToString(dayPeak, 2) + " | kini " +
                                DoubleToString(pl, 2) + ". EA berhenti hari ini.", SoundWarn, TG_WARN);
      return false;
   }
   return true;
}

bool CheckWeeklyLimits()
{
   if(!UseWeeklyLimits) return true;
   double base = WeekCapital();
   if(base <= 0) return true;
   double pl = AccountInfoDouble(ACCOUNT_EQUITY) - base;

   // v5.5.1: semak semula deposit/withdraw serta-merta sebelum mengunci
   if((WeeklyTargetPct > 0 && pl >= base * WeeklyTargetPct / 100.0) || pl <= -base * WeeklyMaxLossPct / 100.0)
   {
      ForceFlows();
      base = WeekCapital();
      if(base <= 0) return true;
      pl = AccountInfoDouble(ACCOUNT_EQUITY) - base;
   }

   if(WeeklyTargetPct > 0 && pl >= base * WeeklyTargetPct / 100.0)
   {
      closeReason[0] = "Sasaran mingguan"; closeReason[1] = "Sasaran mingguan";
      CloseAll();
      weekLocked = true;
      GlobalVariableSet(WGVName("LOCK"), 1);
      GlobalVariableSet(WGVName("LOCKR"), 1);   // v5.5.1: sebab kunci = sasaran
      Print("SASARAN MINGGUAN ", WeeklyTargetPct, "% dicapai (", DoubleToString(pl, 2), "). EA berhenti hingga minggu depan.");
      NotifyX(AlertOnWarning, "SASARAN MINGGUAN " + DoubleToString(WeeklyTargetPct, 1) + "% dicapai (+" +
                                DoubleToString(pl, 2) + "). EA berhenti hingga minggu depan.", SoundWarn, TG_WARN);
      return false;
   }
   if(pl <= -base * WeeklyMaxLossPct / 100.0)
   {
      closeReason[0] = "Had rugi mingguan"; closeReason[1] = "Had rugi mingguan";
      CloseAll();
      weekLocked = true;
      GlobalVariableSet(WGVName("LOCK"), 1);
      GlobalVariableSet(WGVName("LOCKR"), 2);   // v5.5.1: sebab kunci = had rugi
      Print("Had rugi mingguan ", WeeklyMaxLossPct, "% dicapai (", DoubleToString(pl, 2), "). EA berhenti hingga minggu depan.");
      NotifyX(AlertOnWarning, "HAD RUGI MINGGUAN " + DoubleToString(WeeklyMaxLossPct, 1) + "% dicapai (" +
                                DoubleToString(pl, 2) + "). EA berhenti hingga minggu depan.", SoundWarn, TG_WARN);
      return false;
   }
   return true;
}

//+------------------------------------------------------------------+
//| ISYARAT (pelan layer) - paparan sahaja                           |
//+------------------------------------------------------------------+
void BuildPlan(int dir, datetime barT)
{
   double atr5 = ReadATR5();
   if(atr5 <= 0) return;

   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double ms  = MinStopDist();
   int    n   = MathMax(1, LayerCap());
   double gridPx = 0.5 * (GridMinPips + GridMaxPips) * GridPip();

   double entry  = (dir == 1) ? ask : bid;
   double tpDist = MathMax(Scalp_TP_ATR * atr5, ms * 1.2);
   double slOne  = MathMax(Scalp_SL_ATR * atr5, ms * 1.2);
   int    nFitP  = FitLayers(DayBaseLot(), atr5, gridPx);           // v5.5.2: ikut pelarasan layer
   double slBask = slOne + (SLPlanN(MathMax(nFitP, 1)) - 1) * gridPx;   // v1.2

   sigDir      = dir;
   sigBarTime  = barT;
   sigScoreW   = lastSigScore;   // v1.5
   sigTrigW    = lastSigTrig;
   sigEntry    = entry;
   sigATR      = atr5;
   sigTP       = (dir == 1) ? entry + tpDist : entry - tpDist;
   sigSL       = (dir == 1) ? entry - slOne  : entry + slOne;
   sigSLBasket = (dir == 1) ? entry - slBask : entry + slBask;

   double minL = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
   double maxL = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MAX);
   double step = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);
   if(step <= 0) step = 0.01;

   double base = DayBaseLot();
   double vpu = 0;
   if(!OrderCalcProfit(ORDER_TYPE_BUY, _Symbol, 1.0, entry, entry + 1.0, vpu) || vpu <= 0) vpu = 0;
   double bal   = (DayCapital() > 0) ? DayCapital() : AccountInfoDouble(ACCOUNT_BALANCE);
   double limit = bal * LayerRiskPct / 100.0;

   ArrayResize(sigLayerPx,  n);
   ArrayResize(sigLayerLot, n);
   ArrayResize(sigLayerTP,  n);
   ArrayResize(sigLayerBlk, n);

   double cumLot = 0, cumPV = 0, cumLoss = 0;
   bool   blocked = false;
   for(int k = 0; k < n; k++)
   {
      double px  = (dir == 1) ? entry - k * gridPx : entry + k * gridPx;
      double lot = base * (k + 1);
      if(MaxLayerLot > 0) lot = MathMin(lot, MaxLayerLot);           // v5.5.8
      if(MaxTotalLot > 0 && cumLot + lot > MaxTotalLot) lot = MaxTotalLot - cumLot;
      lot = MathFloor(lot / step + 1e-8) * step;
      if(lot < minL - 1e-8) lot = 0;
      if(lot > maxL) lot = maxL;

      int blk = (lot <= 0) ? 1 : 0;
      if(blk == 0 && k >= nFitP) blk = 2;   // v5.5.2: layer ini dibuang kerana pasaran laju
      if(blk == 0 && k > 0 && MathAbs(px - entry) >= slBask - ms) blk = 2;   // v1.2: layer di luar SL basket
      double layerLoss = lot * MathAbs(px - slBask) * vpu;
      if(!blocked && blk == 0 && vpu > 0 && limit > 0 && cumLoss + layerLoss > limit) blocked = true;
      if(blocked && blk == 0) blk = 2;

      if(blk == 0) { cumLot += lot; cumPV += px * lot; cumLoss += layerLoss; }
      double avg = (cumLot > 0) ? cumPV / cumLot : px;

      sigLayerPx[k]  = px;
      sigLayerLot[k] = lot;
      sigLayerBlk[k] = blk;
      sigLayerTP[k]  = (dir == 1) ? avg + tpDist : avg - tpDist;
   }
   sigLayers  = n;
   sigMaxLoss = cumLoss;
}

void UpdateSignalState()
{
   datetime barT = 0;
   int s = ScalpSignal(barT);
   if(s == 0 || barT == 0 || barT == sigBarTime) return;

   if(s == sigDir && sigDir != 0 && !sigFromPending)
   {
      int ageNow = (int)(TimeCurrent() - (sigBarTime + 60));
      double pxNow = (s == 1) ? SymbolInfoDouble(_Symbol, SYMBOL_ASK) : SymbolInfoDouble(_Symbol, SYMBOL_BID);
      if(ageNow <= SignalValidMin * 60 && sigATR > 0 && MathAbs(pxNow - sigEntry) <= sigATR)
      {
         sigBarTime = barT;
         return;
      }
   }
   BuildPlan(s, barT);
   sigFromPending = false;
}

//+------------------------------------------------------------------+
//| VOLUME PROFILE (paparan + filter v5.3)                           |
//+------------------------------------------------------------------+
bool CalcVolumeProfile()
{
   ENUM_TIMEFRAMES tf = (ENUM_TIMEFRAMES)_Period;

   int bars = MathMax(10, VPBars);
   if(VPMode == VP_TODAY)
   {
      MqlDateTime d0;
      TimeToStruct(TimeCurrent(), d0);
      d0.hour = 0; d0.min = 0; d0.sec = 0;
      int sh = iBarShift(_Symbol, tf, StructToTime(d0), false);
      if(sh >= 0) bars = MathMax(24, MathMin(sh + 1, 1500));
   }

   MqlRates rt[];
   ArraySetAsSeries(rt, true);
   int got = CopyRates(_Symbol, tf, 0, bars, rt);
   if(got < 10) return false;

   double hi = -DBL_MAX, lo = DBL_MAX;
   datetime ht = 0, lt = 0;
   for(int i = 0; i < got; i++)
   {
      if(rt[i].high > hi) { hi = rt[i].high; ht = rt[i].time; }
      if(rt[i].low  < lo) { lo = rt[i].low;  lt = rt[i].time; }
   }
   if(hi <= lo) return false;

   double pt   = SymbolInfoDouble(_Symbol, SYMBOL_POINT);
   int    n    = MathMax(10, MathMin(VPRows, 300));
   double rowH = (hi - lo) / n;
   if(rowH < pt)
   {
      rowH = pt;
      n = (int)MathMax(1, MathCeil((hi - lo) / rowH));
   }
   if(n < 3) return false;

   ArrayResize(vpVol, n);
   ArrayInitialize(vpVol, 0.0);
   double total = 0;

   for(int i = 0; i < got; i++)
   {
      double v = (double)rt[i].tick_volume;
      if(v <= 0) v = 1;
      double bl = rt[i].low, bh = rt[i].high;
      int r0 = (int)MathFloor((bl - lo) / rowH);
      int r1 = (int)MathFloor((bh - lo) / rowH);
      r0 = MathMax(0, MathMin(n - 1, r0));
      r1 = MathMax(0, MathMin(n - 1, r1));
      double rg = bh - bl;
      if(r1 <= r0 || rg <= 0)
      {
         vpVol[r0] += v;
      }
      else
      {
         for(int r = r0; r <= r1; r++)
         {
            double rLo = lo + r * rowH;
            double rHi = rLo + rowH;
            double ov  = MathMin(bh, rHi) - MathMax(bl, rLo);
            if(ov > 0) vpVol[r] += v * ov / rg;
         }
      }
      total += v;
   }
   if(total <= 0) return false;

   int poc = 0;
   for(int r = 1; r < n; r++)
      if(vpVol[r] > vpVol[poc]) poc = r;

   double target = total * MathMax(1.0, MathMin(100.0, VPValueAreaPct)) / 100.0;
   int up = poc, dn = poc;
   double acc = vpVol[poc];
   while(acc < target && (up < n - 1 || dn > 0))
   {
      double upSum = 0, dnSum = 0;
      if(up < n - 1) { upSum += vpVol[up + 1]; if(up + 2 <= n - 1) upSum += vpVol[up + 2]; }
      if(dn > 0)     { dnSum += vpVol[dn - 1]; if(dn - 2 >= 0)     dnSum += vpVol[dn - 2]; }

      bool goUp;
      if(up >= n - 1)    goUp = false;
      else if(dn <= 0)   goUp = true;
      else               goUp = (upSum >= dnSum);

      if(goUp)
      {
         int add = MathMin(2, n - 1 - up);
         for(int k = 1; k <= add; k++) acc += vpVol[up + k];
         up += add;
      }
      else
      {
         int add = MathMin(2, dn);
         for(int k = 1; k <= add; k++) acc += vpVol[dn - k];
         dn -= add;
      }
   }

   vpN = n; vpLo = lo; vpHi = hi; vpRowH = rowH; vpTotal = total;
   vpPocIdx = poc; vpVahIdx = up; vpValIdx = dn;
   vpPOC = lo + (poc + 0.5) * rowH;
   vpVAH = lo + (up + 1) * rowH;
   vpVAL = lo + dn * rowH;
   vpHiTime = ht; vpLoTime = lt;
   vpReady = true;
   return true;
}

void VPRect(string name, datetime t1, double p1, datetime t2, double p2, color clr)
{
   if(ObjectFind(0, name) < 0)
   {
      ObjectCreate(0, name, OBJ_RECTANGLE, 0, t1, p1, t2, p2);
      ObjectSetInteger(0, name, OBJPROP_FILL, true);
      ObjectSetInteger(0, name, OBJPROP_BACK, true);
      ObjectSetInteger(0, name, OBJPROP_WIDTH, 1);
      ObjectSetInteger(0, name, OBJPROP_SELECTABLE, false);
      ObjectSetInteger(0, name, OBJPROP_HIDDEN, true);
   }
   else
   {
      ObjectSetInteger(0, name, OBJPROP_TIME,  0, t1);
      ObjectSetDouble (0, name, OBJPROP_PRICE, 0, p1);
      ObjectSetInteger(0, name, OBJPROP_TIME,  1, t2);
      ObjectSetDouble (0, name, OBJPROP_PRICE, 1, p2);
   }
   ObjectSetInteger(0, name, OBJPROP_COLOR, clr);
}

void VPRay(string name, datetime t1, double price, color clr, ENUM_LINE_STYLE style, int width)
{
   datetime t2 = t1 + (datetime)MathMax(60, PeriodSeconds(_Period));
   if(ObjectFind(0, name) < 0)
   {
      ObjectCreate(0, name, OBJ_TREND, 0, t1, price, t2, price);
      ObjectSetInteger(0, name, OBJPROP_RAY_RIGHT, true);
      ObjectSetInteger(0, name, OBJPROP_RAY_LEFT, false);
      ObjectSetInteger(0, name, OBJPROP_BACK, false);
      ObjectSetInteger(0, name, OBJPROP_SELECTABLE, false);
      ObjectSetInteger(0, name, OBJPROP_HIDDEN, true);
   }
   else
   {
      ObjectSetInteger(0, name, OBJPROP_TIME,  0, t1);
      ObjectSetDouble (0, name, OBJPROP_PRICE, 0, price);
      ObjectSetInteger(0, name, OBJPROP_TIME,  1, t2);
      ObjectSetDouble (0, name, OBJPROP_PRICE, 1, price);
   }
   ObjectSetInteger(0, name, OBJPROP_COLOR, clr);
   ObjectSetInteger(0, name, OBJPROP_STYLE, style);
   ObjectSetInteger(0, name, OBJPROP_WIDTH, width);
}

void VPText(string name, datetime t, double price, string text, color clr, ENUM_ANCHOR_POINT anchor)
{
   if(ObjectFind(0, name) < 0)
   {
      ObjectCreate(0, name, OBJ_TEXT, 0, t, price);
      ObjectSetString(0, name, OBJPROP_FONT, "Consolas");
      ObjectSetInteger(0, name, OBJPROP_FONTSIZE, 8);
      ObjectSetInteger(0, name, OBJPROP_BACK, false);
      ObjectSetInteger(0, name, OBJPROP_SELECTABLE, false);
      ObjectSetInteger(0, name, OBJPROP_HIDDEN, true);
   }
   ObjectSetInteger(0, name, OBJPROP_TIME, 0, t);
   ObjectSetDouble (0, name, OBJPROP_PRICE, 0, price);
   ObjectSetInteger(0, name, OBJPROP_ANCHOR, anchor);
   ObjectSetString (0, name, OBJPROP_TEXT, text);
   ObjectSetInteger(0, name, OBJPROP_COLOR, clr);
}

void DrawVolumeProfile()
{
   if(!vpReady || vpN < 3 || vpPocIdx < 0) return;

   long firstVis = ChartGetInteger(0, CHART_FIRST_VISIBLE_BAR);
   long visBars  = ChartGetInteger(0, CHART_VISIBLE_BARS);
   if(visBars < 5) return;

   int psec = MathMax(60, PeriodSeconds(_Period));
   datetime anchor = iTime(_Symbol, _Period, (int)firstVis);
   if(anchor <= 0) return;
   anchor += (datetime)(MathMax(0, VPOffsetBars) * psec);

   int widthSec = (int)MathMax((double)psec, (double)visBars * MathMax(5, MathMin(80, VPWidthPct)) / 100.0 * psec);

   if(!vpDirty && anchor == vpDrawAnchor && widthSec == vpDrawWidth) return;

   double maxV = vpVol[vpPocIdx];
   if(maxV <= 0) return;

   for(int i = 0; i < vpN; i++)
   {
      double p1 = vpLo + i * vpRowH;
      double p2 = p1 + vpRowH * 0.92;
      int    w  = (int)((double)widthSec * vpVol[i] / maxV);
      datetime t2 = anchor + (datetime)MathMax(1, w);

      color c = VPColorOutside;
      if(i == vpPocIdx)                       c = VPColorPOC;
      else if(i >= vpValIdx && i <= vpVahIdx) c = VPColorValue;

      VPRect(VP_PREFIX + "R" + IntegerToString(i), anchor, p1, t2, p2, c);
   }

   datetime tLab = anchor + (datetime)widthSec + (datetime)psec;

   VPRay(VP_PREFIX + "POC", anchor, vpPOC, VPColorPOC, STYLE_SOLID, 1);
   VPText(VP_PREFIX + "POCT", tLab, vpPOC, "POC " + Px(vpPOC), VPColorPOC, ANCHOR_LEFT_LOWER);

   if(VPShowVALines)
   {
      VPRay(VP_PREFIX + "VAH", anchor, vpVAH, VPColorValue, STYLE_DOT, 1);
      VPRay(VP_PREFIX + "VAL", anchor, vpVAL, VPColorValue, STYLE_DOT, 1);
      VPText(VP_PREFIX + "VAHT", tLab, vpVAH, "VAH " + Px(vpVAH), clrDeepSkyBlue, ANCHOR_LEFT_LOWER);
      VPText(VP_PREFIX + "VALT", tLab, vpVAL, "VAL " + Px(vpVAL), clrDeepSkyBlue, ANCHOR_LEFT_UPPER);
   }

   if(VPShowRangeLabels)
   {
      VPText(VP_PREFIX + "HI", vpHiTime, vpHi, "High " + Px(vpHi), clrWhite, ANCHOR_LOWER);
      VPText(VP_PREFIX + "LO", vpLoTime, vpLo, "Low "  + Px(vpLo), clrWhite, ANCHOR_UPPER);
   }

   vpDrawAnchor = anchor;
   vpDrawWidth  = widthSec;
   vpDirty      = false;
}

void UpdateVolumeProfile(bool draw)
{
   datetime nowT = TimeCurrent();
   datetime bar0 = iTime(_Symbol, _Period, 0);
   if(!vpReady || bar0 != vpLastBar || (nowT - vpLastCalc) >= MathMax(1, VPRefreshSec))
   {
      vpLastCalc = nowT;
      vpLastBar  = bar0;
      if(CalcVolumeProfile()) vpDirty = true;
   }
   if(draw) DrawVolumeProfile();
}

//+------------------------------------------------------------------+
//| DASHBOARD                                                        |
//+------------------------------------------------------------------+
void DashLine(int idx, string text, color clr)
{
   string name = DASH_PREFIX + IntegerToString(idx);
   if(ObjectFind(0, name) < 0)
   {
      ObjectCreate(0, name, OBJ_LABEL, 0, 0, 0);
      ObjectSetInteger(0, name, OBJPROP_CORNER, CORNER_RIGHT_UPPER);
      ObjectSetInteger(0, name, OBJPROP_ANCHOR, ANCHOR_RIGHT_UPPER);
      ObjectSetInteger(0, name, OBJPROP_XDISTANCE, DashX);
      ObjectSetString(0, name, OBJPROP_FONT, "Consolas");
      ObjectSetInteger(0, name, OBJPROP_FONTSIZE, DashFontSize);
      ObjectSetInteger(0, name, OBJPROP_SELECTABLE, false);
      ObjectSetInteger(0, name, OBJPROP_HIDDEN, true);
      ObjectSetInteger(0, name, OBJPROP_BACK, false);
   }
   ObjectSetInteger(0, name, OBJPROP_YDISTANCE, DashY + idx * DashLineGap);
   ObjectSetString(0, name, OBJPROP_TEXT, text);
   ObjectSetInteger(0, name, OBJPROP_COLOR, clr);
}

void DashAdd(string text, color clr)
{
   DashLine(dashRow, text, clr);
   dashRow++;
}

void VPDashTexts(string &l1, string &l2, color &c2)
{
   if(!vpReady)
   {
      l1 = "VP: mengira profile...";
      l2 = "";
      c2 = clrSilver;
      return;
   }
   double px = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double dPips = (px - vpPOC) / GetPip();
   string pos;
   if(px > vpVAH)      { pos = "ATAS Value Area"; c2 = clrLimeGreen; }
   else if(px < vpVAL) { pos = "BAWAH Value Area"; c2 = clrTomato; }
   else                { pos = "DALAM Value Area (" + (px >= vpPOC ? "atas" : "bawah") + " POC)"; c2 = clrSilver; }

   l1 = "VP " + EnumToString((ENUM_TIMEFRAMES)_Period) + " POC " + Px(vpPOC) + " | VAH " + Px(vpVAH) + " | VAL " + Px(vpVAL);
   l2 = "Harga vs POC: " + (dPips >= 0 ? "+" : "") + DoubleToString(dPips, 0) + " pip | " + pos;
}

void AddSignalSection(bool hB, bool hS)
{
   UpdateSignalState();

   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   string cur = AccountInfoString(ACCOUNT_CURRENCY);

   bool algoOn = (TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) != 0) && (MQLInfoInteger(MQL_TRADE_ALLOWED) != 0);

   int  age = (sigDir != 0) ? (int)(TimeCurrent() - (sigBarTime + 60)) : 0;
   if(age < 0) age = 0;
   bool sigExpired = (sigDir != 0 && age > SignalValidMin * 60);
   bool sigValid   = (sigDir != 0 && !sigExpired && PendingStillValid(sigDir));

   double f[], s[], r[];
   string trendTxt = "Trend M1: -";
   if(GetBuf(h_ma9_m1, 0, 1, f) && GetBuf(h_ma21_m1, 0, 1, s) && GetBuf(h_rsi_m1, 0, 1, r))
   {
      int m5 = M5Trend();
      int mt = MTFTrend();
      int ht = H1Trend();
      trendTxt = "Trend M1: " + (f[0] > s[0] ? "NAIK" : "TURUN") + " | M5: " +
                 (m5 == 1 ? "NAIK" : (m5 == -1 ? "TURUN" : "-")) + " | M15: " +
                 (mt == 1 ? "NAIK" : (mt == -1 ? "TURUN" : "-")) + " | H1: " +
                 (ht == 1 ? "NAIK" : (ht == -1 ? "TURUN" : "-")) + " | RSI " + DoubleToString(r[0], 1) +
                 (ScalpMode == SCALP_LAYERED ? " | mod B" : " | mod A");
   }

   string fwhy = "";
   bool   fOK  = FiltersCheck(fwhy);

   DashAdd("--- ISYARAT | Algo: " + (algoOn ? "ON" : "OFF") + " ---", clrGold);

   if(hB || hS)
   {
      if(hB && hS)
      {
         DashAdd("AMARAN: BUY & SELL terbuka serentak", clrTomato);
         DashAdd("EA tiada entri baru - tutup salah satu", clrOrange);
      }
      else
      {
         int  curDir = hB ? 1 : -1;
         color cc = (curDir == 1) ? clrLimeGreen : clrTomato;
         DashAdd("ARAH EA: " + (curDir == 1 ? "BUY" : "SELL") + " (ikut posisi semasa)", cc);
         int d = hB ? 0 : 1;
         if(basketSL[d] > 0)
            DashAdd((basketTP[d] > 0 ? "TP " + (UseVirtualStops ? "virtual: " : "basket: ") + Px(basketTP[d]) + " | " : "") +
                    "SL " + (UseVirtualStops ? "virtual: " : "basket: ") + Px(basketSL[d]) +
                    (UseVirtualStops && hardSL[d] > 0 ? " | hard: " + Px(hardSL[d]) : ""), clrOrange);

         if(sigValid)
         {
            string sd = (sigDir == 1) ? "BUY" : "SELL";
            if(sigDir == curDir) DashAdd("Isyarat " + sd + " searah - tiada tindakan baru", clrSilver);
            else                 DashAdd("Isyarat " + sd + " BERLAWANAN - ketatkan SL, tunggu basket tutup", clrOrange);
         }
         if(pendingDir != 0 && TimeCurrent() < pendingUntil)
         {
            int rem = (int)(pendingUntil - TimeCurrent());
            DashAdd(StringFormat("EA tunggu entri %s (%02d:%02d)", pendingDir == 1 ? "BUY" : "SELL", rem / 60, rem % 60), clrOrange);
         }
      }
      DashAdd(trendTxt, clrSilver);
      DashAdd(fOK ? "Filter: LULUS" : "Filter: GAGAL - " + fwhy, fOK ? clrLimeGreen : clrOrange);
      return;
   }

   bool pendValid = (pendingDir != 0 && TimeCurrent() < pendingUntil && PendingStillValid(pendingDir));
   if(!sigValid && pendValid)
   {
      if(!(sigFromPending && sigDir == pendingDir && sigPendingUntil == pendingUntil))
      {
         BuildPlan(pendingDir, iTime(_Symbol, PERIOD_M1, 1));
         sigFromPending  = true;
         sigPendingUntil = pendingUntil;
      }
      age        = (int)(TimeCurrent() - (sigBarTime + 60));
      if(age < 0) age = 0;
      sigExpired = false;
      sigValid   = (sigDir == pendingDir);
   }

   bool isPending = (sigFromPending && sigDir == pendingDir && pendValid);
   color dirClr = (sigDir == 1) ? clrLimeGreen : clrTomato;

   if(sigValid)
   {
      if(isPending)
      {
         int rem = (int)(pendingUntil - TimeCurrent());
         DashAdd(StringFormat("SIGNAL: %s (tertunda, EA tunggu %02d:%02d)", sigDir == 1 ? "BUY" : "SELL", rem / 60, rem % 60), dirClr);
      }
      else
         DashAdd("SIGNAL: " + (sigDir == 1 ? "BUY" : "SELL") + "  (" +
                 StringFormat("%dm%02ds lalu", age / 60, age % 60) + ")", dirClr);
   }
   else if(sigDir != 0)
      DashAdd("Isyarat " + (sigDir == 1 ? "BUY" : "SELL") + " TAMAT (" +
              (sigExpired ? "luput" : "trend/RSI berubah") + ")", clrSilver);
   else
      DashAdd("SIGNAL: TIADA - tunggu setup", clrSilver);

   DashAdd(trendTxt, clrSilver);
   DashAdd(fOK ? "Filter: LULUS" : "Filter: GAGAL - " + fwhy, fOK ? clrLimeGreen : clrOrange);

   if(!sigValid) return;

   if(!algoOn) DashAdd("ALGO OFF - EA tidak akan masuk order", clrTomato);

   double curPx = (sigDir == 1) ? ask : bid;
   DashAdd("Masuk L1: " + Px(sigEntry) + "  (kini " + Px(curPx) + ")", clrWhite);

   double gridPips = 0.5 * (GridMinPips + GridMaxPips);
   DashAdd("Layer | lot | TP basket (gap ~" + DoubleToString(gridPips, 0) + " pip, dinamik " +
           IntegerToString(GridMinPips) + "-" + IntegerToString(GridMaxPips) + ")", clrSilver);

   int nL = ArraySize(sigLayerPx);
   for(int k = 0; k < nL; k++)
   {
      string t = "L" + IntegerToString(k + 1) + "  " + Px(sigLayerPx[k]);
      color  c = (k == 0) ? dirClr : clrWhite;
      if(sigLayerBlk[k] == 0)
         t += "  | " + DoubleToString(sigLayerLot[k], 2) + " lot | TP " + Px(sigLayerTP[k]);
      else if(sigLayerBlk[k] == 1)
      {
         t += "  | TAHAN (had lot)";
         c = clrOrange;
      }
      else
      {
         t += "  | TAHAN (had risiko " + DoubleToString(LayerRiskPct, 0) + "%)";
         c = clrOrange;
      }
      DashAdd(t, c);
   }

   DashAdd("SL basket (semua layer): " + Px(sigSLBasket) + "  [L1 sahaja: " + Px(sigSL) + "]", clrOrange);

   double bal = (DayCapital() > 0) ? DayCapital() : AccountInfoDouble(ACCOUNT_BALANCE);
   double lossPct = (bal > 0) ? sigMaxLoss / bal * 100.0 : 0;
   DashAdd("Rugi maks pelan: -" + DoubleToString(sigMaxLoss, 2) + " " + cur +
           " (" + DoubleToString(lossPct, 1) + "%)", clrOrange);
}

//+------------------------------------------------------------------+
//| v5.5.3: garisan TP/SL virtual di chart (paparan sahaja)          |
//+------------------------------------------------------------------+
void LevelLine(string name, double price, color clr, string text)
{
   if(price <= 0) { ObjectDelete(0, name); return; }
   if(ObjectFind(0, name) < 0)
   {
      ObjectCreate(0, name, OBJ_HLINE, 0, 0, price);
      ObjectSetInteger(0, name, OBJPROP_STYLE, STYLE_DASH);
      ObjectSetInteger(0, name, OBJPROP_WIDTH, 1);
      ObjectSetInteger(0, name, OBJPROP_BACK, false);
      ObjectSetInteger(0, name, OBJPROP_SELECTABLE, false);
      ObjectSetInteger(0, name, OBJPROP_HIDDEN, true);
   }
   ObjectSetDouble(0, name, OBJPROP_PRICE, 0, price);
   ObjectSetInteger(0, name, OBJPROP_COLOR, clr);
   ObjectSetString(0, name, OBJPROP_TEXT, text);
   ObjectSetString(0, name, OBJPROP_TOOLTIP, text);
}

void DrawLevelLines()
{
   if(!ShowLevelLines) { ObjectsDeleteAll(0, LVL_PREFIX); return; }
   BasketInfo bi;
   for(int d = 0; d < 2; d++)
   {
      bool has = ScanBasket(d == 0 ? POSITION_TYPE_BUY : POSITION_TYPE_SELL, bi);
      string side = (d == 0) ? "BUY" : "SELL";
      LevelLine(LVL_PREFIX + "TP" + IntegerToString(d), has ? basketTP[d] : 0, clrLimeGreen,
                "TP virtual " + side + " " + Px(basketTP[d]));
      LevelLine(LVL_PREFIX + "SL" + IntegerToString(d), has ? basketSL[d] : 0, clrTomato,
                "SL virtual " + side + " " + Px(basketSL[d]));
   }
}

void UpdateDashboard()
{
   if(!ShowDashboard && !ShowVolumeProfile) return;
   ulong nowTick = GetTickCount64();
   if(nowTick - lastDashTick < 500) return;
   lastDashTick = nowTick;

   DrawLevelLines();   // v5.5.3
   if(ShowVolumeProfile) UpdateVolumeProfile(true);
   if(!ShowDashboard) { ChartRedraw(0); return; }

   string cur = AccountInfoString(ACCOUNT_CURRENCY);
   double eq  = AccountInfoDouble(ACCOUNT_EQUITY);
   double dBase = DayCapital();
   double pl  = (dBase > 0) ? eq - dBase : 0;
   double plPct = (dBase > 0) ? pl / dBase * 100.0 : 0;
   double wBase = WeekCapital();
   double wpl = (wBase > 0) ? eq - wBase : 0;
   double wplPct = (wBase > 0) ? wpl / wBase * 100.0 : 0;

   BasketInfo bb, bs;
   bool hB = ScanBasket(POSITION_TYPE_BUY, bb);
   bool hS = ScanBasket(POSITION_TYPE_SELL, bs);

   bool breakerOn = (TimeCurrent() < breakerUntil);
   int  sch = ScheduleState();

   string st; color stClr;
   if(weekLocked)                                        { st = "BERHENTI (had mingguan)"; stClr = clrTomato; }
   else if(dayLocked)                                    { st = "BERHENTI (had harian)"; stClr = clrTomato; }
   else if(cycleClosing)                                 { st = "MENGUNCI KITARAN " + IntegerToString(cycleNo); stClr = clrGold; }
   else if(TimeCurrent() < cyclePauseUntil)
   {
      int rp = (int)(cyclePauseUntil - TimeCurrent());
      st = StringFormat("REHAT KITARAN %02d:%02d", rp / 60, rp % 60);
      stClr = clrGold;
   }
   else if(breakerOn)                                    { st = "JEDA (pemutus litar)"; stClr = clrOrange; }
   else if(UseRecoveryMode && TimeCurrent() < recoveryUntil)
   {
      int rem = (int)(recoveryUntil - TimeCurrent());
      st = StringFormat("RECOVERY %02d:%02d", rem / 60, rem % 60);
      stClr = clrOrange;
   }
   else if(sch != 0)                                     { st = ScheduleText(sch); stClr = clrOrange; }
   else                                                  { st = "AKTIF"; stClr = clrLimeGreen; }

   double worst = 0;
   if(bb.count > 0 && basketSL[0] > 0) worst += WorstLossAtSL(POSITION_TYPE_BUY,  basketSL[0], 0, 0);
   if(bs.count > 0 && basketSL[1] > 0) worst += WorstLossAtSL(POSITION_TYPE_SELL, basketSL[1], 0, 0);
   double worstPct = (dBase > 0) ? worst / dBase * 100.0 : 0;

   double baseNow = 0;
   if(bb.count > 0 && basketBaseLot[0] > 0)      baseNow = basketBaseLot[0];
   else if(bs.count > 0 && basketBaseLot[1] > 0) baseNow = basketBaseLot[1];
   else baseNow = DayBaseLot();

   string ctr = "-";
   if(pendingDir != 0 && TimeCurrent() < pendingUntil)
   {
      int rem2 = (int)(pendingUntil - TimeCurrent());
      ctr = StringFormat("tunggu entri %s (%02d:%02d)", pendingDir == 1 ? "BUY" : "SELL", rem2 / 60, rem2 % 60);
   }
   else if(counterMode[0] || counterMode[1]) ctr = "SL basket diketatkan";

   string brk = "tidak aktif";
   if(breakerOn)
   {
      int rb = (int)(breakerUntil - TimeCurrent());
      brk = StringFormat("AKTIF %02d:%02d", rb / 60, rb % 60);
   }

   double lvl = AccountInfoDouble(ACCOUNT_MARGIN_LEVEL);
   string lvlTxt = (lvl > 0) ? DoubleToString(lvl, 0) + "%" : "-";
   double atr15 = ReadATR15();
   double spreadPips = (SymbolInfoDouble(_Symbol, SYMBOL_ASK) - SymbolInfoDouble(_Symbol, SYMBOL_BID)) / GetPip();
   color plClr  = (pl >= 0) ? clrLimeGreen : clrTomato;
   color wplClr = (wpl >= 0) ? clrLimeGreen : clrTomato;
   int   off = ServerOffsetHours();

   dashRow = 0;
   DashAdd("WallStreet SUPER SCALP v1.6" + string(UseWebPanel ? (webFails == 0 ? "  | WEB OK" : "  | WEB GAGAL") : ""), clrGold);
   DashAdd("Status: " + st, stClr);
   DashAdd("Waktu MY " + TimeToString(MYNow(), TIME_MINUTES) + " | server GMT" + (off >= 0 ? "+" : "") +
           IntegerToString(off) + " | " + ScheduleText(sch), clrWhite);
   DashAdd(StringFormat("Jadual MY: entri %02d:%02d-%02d:%02d | tutup %02d:%02d",
           TradeStartMY_H, TradeStartMY_M, StopEntryMY_H, StopEntryMY_M, ForceCloseMY_H, ForceCloseMY_M), clrSilver);
   // v5.5: kitaran
   double cBaseD = CycleCapital();
   double cpl    = (cBaseD > 0) ? eq - cBaseD : 0;
   double cplPct = (cBaseD > 0) ? cpl / cBaseD * 100.0 : 0;
   string cycTgt = (UseCycleLock && CycleTargetPct > 0) ? "kunci +" + DoubleToString(CycleTargetPct, 0) + "%" : "kunci mati";
   DashAdd("Kitaran " + IntegerToString(cycleNo) + " | P/L kitaran: " + (cpl >= 0 ? "+" : "") + DoubleToString(cpl, 2) +
           " (" + DoubleToString(cplPct, 1) + "% | " + cycTgt + " / henti -" + DoubleToString(DailyLossPct, 0) + "%)",
           (cpl >= 0) ? clrLimeGreen : clrTomato);
   DashAdd("P/L hari ini: " + (pl >= 0 ? "+" : "") + DoubleToString(pl, 2) + " " + cur +
           " (" + DoubleToString(plPct, 1) + "% / sasaran " +
           (DailyMaxTargetPct > 0 ? DoubleToString(DailyMaxTargetPct, 0) + "%" : "tiada") + ")", plClr);
   if(UseWeeklyLimits)
      DashAdd("P/L minggu ini: " + (wpl >= 0 ? "+" : "") + DoubleToString(wpl, 2) + " " + cur +
              " (" + DoubleToString(wplPct, 1) + "% / " +
              (WeeklyTargetPct > 0 ? "sasaran " + DoubleToString(WeeklyTargetPct, 1) + "% / " : "") +
              "had rugi -" + DoubleToString(WeeklyMaxLossPct, 0) + "%)", wplClr);
   if(MathAbs(flowWeek) > 0.001)
      DashAdd("Deposit/withdraw minggu ini: " + DoubleToString(flowWeek, 2) + " " + cur + " (dilaraskan)", clrSilver);
   DashAdd("Equity: " + DoubleToString(eq, 2) + " " + cur + " | Modal hari: " + DoubleToString(dBase, 2), clrSilver);
   DashAdd("Scalp BUY: " + IntegerToString(bb.count) + "/" + IntegerToString(bb.count > 0 ? BasketCap(0) : LayerCap()) +
           " | SELL: " + IntegerToString(bs.count) + "/" + IntegerToString(bs.count > 0 ? BasketCap(1) : LayerCap()) +
           " | SL/TP " + (UseVirtualStops ? "VIRTUAL" : "SERVER"), clrWhite);
   DashAdd("Gap layer: " + DoubleToString(curGridPips, 0) + " pip (kelajuan " +
           DoubleToString(curSpeed, 1) + "x)", clrWhite);
   DashAdd("Rugi maks di SL: " + DoubleToString(worst, 2) + " " + cur +
           " (" + DoubleToString(worstPct, 1) + "%)", clrOrange);
   DashAdd("Lot dasar hari ini: " + DoubleToString(baseNow, 2) + " | Lot: " + DoubleToString(TotalLots(), 2) +
           " | Margin: " + lvlTxt, clrWhite);
   DashAdd("Counter: " + ctr + " | Basket rugi berturut: " + IntegerToString(consecutiveLosses) + "/" +
           IntegerToString(MaxConsecutiveLoss), clrWhite);
   DashAdd("ATR M15: " + DoubleToString(atr15 / GetPip(), 1) + " pip | Spread: " +
           DoubleToString(spreadPips, 1) + " pip", clrSilver);
   DashAdd("Berita: " + newsInfo, newsBlocked ? clrTomato : clrSilver);
   DashAdd("Entri jam ini: " + IntegerToString(entriesThisHour) + "/" + IntegerToString(MaxEntriesPerHour) +
           " | Permintaan: jam " + IntegerToString(reqHour) + "/" + IntegerToString(MaxRequestsPerHour) +
           ", hari " + IntegerToString(reqDay) + "/" + IntegerToString(MaxRequestsPerDay),
           (reqHour >= MaxRequestsPerHour || reqDay >= MaxRequestsPerDay) ? clrTomato : clrSilver);
   DashAdd("Pemutus litar: " + brk + " (gagal " + IntegerToString(failStreak) + "/" +
           IntegerToString(MaxConsecFails) + ")", breakerOn ? clrOrange : clrSilver);

   if(ShowVolumeProfile || UseVPFilter)
   {
      string vp1, vp2;
      color  vpc;
      VPDashTexts(vp1, vp2, vpc);
      DashAdd(vp1, clrGold);
      if(vp2 != "") DashAdd(vp2, vpc);
   }

   DashAdd("Info: " + blockReason, clrDeepSkyBlue);

   if(ShowSignalPanel) AddSignalSection(hB, hS);

   for(int r2 = dashRow; r2 < dashRowsDrawn; r2++) ObjectDelete(0, DASH_PREFIX + IntegerToString(r2));   // v5.5.3: elak teks "Label"
   dashRowsDrawn = dashRow;

   ChartRedraw(0);
}

//+------------------------------------------------------------------+
void OnTick()
{
   DayRollover();
   WeekRollover();
   UpdateFlows();
   UpdateNews();
   if(UseVPFilter && !ShowVolumeProfile) UpdateVolumeProfile(false);

   if(startBalance <= 0) { blockReason = "Menunggu data akaun"; UpdateDashboard(); return; }

   // v5.5.1: buang kunci mingguan palsu (contoh: deposit dikira untung oleh versi lama)
   if(!weekLockValidated && WeekCapital() > 0 && CurEquity() > 0)
   {
      weekLockValidated = true;
      ForceFlows();
      ValidateWeekLock();
   }

   if(lotRecalcPending && TotalLots() <= 0) ResetDayLot("setting lot berubah, basket sudah tutup");   // v5.5.6

   CheckSignalAlert();   // v5.4: bunyi isyarat sahaja (tiada order)

   int sch = ScheduleState();

   if(dayLocked || weekLocked)
   {
      LockedCleanup();
      blockReason = weekLocked ? "Had mingguan dicapai - sambung minggu depan" : "Had harian dicapai - sambung esok";
      UpdateDashboard();
      return;
   }
   if(!CheckDailyLimits())
   {
      blockReason = cycleClosing ? "Mengunci kitaran - tutup semua" :
                    (dayLocked ? "Had harian dicapai" : "Kitaran baru bermula");
      UpdateDashboard();
      return;
   }
   if(!CheckWeeklyLimits()) { blockReason = "Had mingguan dicapai"; UpdateDashboard(); return; }

   // v5.3: waktu tutup (sebelum rollover) -> tutup semua basket
   if(sch == 2 && TotalLots() > 0 && TimeCurrent() - lastForceClose >= 30)
   {
      lastForceClose = TimeCurrent();
      closeReason[0] = "Tutup sebelum rollover"; closeReason[1] = "Tutup sebelum rollover";
      Print("Waktu tutup (", TimeToString(MYNow(), TIME_MINUTES), " MY): tutup semua basket sebelum rollover.");
      CloseAll();
   }

   // urus basket sedia ada (sentiasa, walaupun luar waktu entri)
   if(UseScalp)
   {
      ulong nowMs = GetTickCount64();
      if(nowMs - lastManageMs >= (ulong)MathMax(ManageIntervalMs, 100))
      {
         lastManageMs = nowMs;
         ManageScalpBasket(POSITION_TYPE_BUY);
         ManageScalpBasket(POSITION_TYPE_SELL);
      }
   }

   if(sch != 0)
   {
      blockReason = (sch == 2) ? "Waktu tutup (rollover) - tiada dagangan" : "Luar waktu entri (waktu MY)";
      UpdateDashboard();
      return;
   }

   // v5.5: rehat selepas kunci kitaran (basket tetap diurus di atas)
   if(TimeCurrent() < cyclePauseUntil)
   {
      blockReason = "Rehat selepas kunci kitaran " + IntegerToString(cycleNo - 1);
      UpdateDashboard();
      return;
   }
   if(UseRecoveryMode && TimeCurrent() < recoveryUntil) { blockReason = "Jeda recovery"; UpdateDashboard(); return; }
   if(TimeCurrent() - lastTradeTime < CooldownSeconds)  { UpdateDashboard(); return; }

   long hk = (long)(TimeCurrent() / 3600);
   if(hk != hourKey) { hourKey = hk; entriesThisHour = 0; }
   if(entriesThisHour >= MaxEntriesPerHour) { blockReason = "Had entri sejam dicapai"; UpdateDashboard(); return; }

   if(!FiltersOK()) { UpdateDashboard(); return; }

   blockReason = "Mencari setup";
   if(UseScalp) ScalpLogic();

   UpdateDashboard();
}
//+------------------------------------------------------------------+