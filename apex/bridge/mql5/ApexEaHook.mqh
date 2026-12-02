//+------------------------------------------------------------------+
//|                                                ApexEaHook.mqh     |
//|  APEX control hook for strategy EAs (v2).                        |
//|  Copy to: <MT5 data folder>\MQL5\Include\Apex\ApexEaHook.mqh     |
//|                                                                  |
//|  The hook NEVER opens, closes, modifies or deletes anything.     |
//|  It only answers "may this EA open a NEW entry?" and tells the   |
//|  APEX Bridge (via terminal GlobalVariables) that the EA really   |
//|  applied a command, so APEX can show "Confirmed by EA".          |
//|                                                                  |
//|  Modes:  1 RUNNING  - entries allowed                            |
//|          2 PAUSED   - no new entries; open positions managed     |
//|          3 STOPPED  - SAFE_STOP: no new entries; the EA cancels  |
//|                       its OWN pending orders; open positions are |
//|                       managed until they close (never closed by  |
//|                       APEX).                                     |
//|  Fail-safe: no fresh bridge contact (InpApexStaleSec) -> entries |
//|  blocked, reason logged. Existing positions keep SL/TP/manager.  |
//|                                                                  |
//|  Required in every strategy EA (see ea/templates/README.md):     |
//|    #include <Apex\ApexEaHook.mqh>                                |
//|    OnInit():  ApexHookInit("EA_ID", magic);                      |
//|    OnTick() + OnTimer(): ApexHookTick();                         |
//|    before EVERY new order: if(!ApexEntriesAllowed(lot, why)) ... |
//|    SAFE_STOP: if(ApexSafeStopActive()) cancel own pending orders |
//+------------------------------------------------------------------+
#ifndef APEX_EA_HOOK_MQH
#define APEX_EA_HOOK_MQH

#define APEX_HOOK_VERSION "hook-2.0"

input group "=== APEX control (jangan ubah tanpa arahan APEX) ==="
input bool InpApexControl  = true;   // APEX control ON (PAUSE / SAFE_STOP / RESUME dari app)
input int  InpApexStaleSec = 30;     // Sekat entri jika bridge APEX senyap lebih dari x saat (min 10)

string   g_apexEaId      = "";
ulong    g_apexMagic     = 0;
int      g_apexMode      = 1;        // mode the EA has APPLIED
long     g_apexAppliedSeq = 0;       // command seq behind g_apexMode (0 = none)
bool     g_apexAckDue    = false;    // applied, ack not written yet
string   g_apexReason    = "";       // last fail-safe/blocked reason (for logs/dashboard)
datetime g_apexNextLog   = 0;
ulong    g_apexLastTickMs = 0;

string ApexHookGV(string name) { return "APEX_" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + "_" + name; }
double ApexGVGet(string name, double def) { string k = ApexHookGV(name); return GlobalVariableCheck(k) ? GlobalVariableGet(k) : def; }

void ApexHookLog(string reason)
  {
   if(reason == g_apexReason && TimeLocal() < g_apexNextLog) return;   // log on change, else once a minute
   g_apexReason  = reason;
   g_apexNextLog = TimeLocal() + 60;
   if(reason != "") Print("APEX: ", reason);
  }

bool ApexInTester() { return MQLInfoInteger(MQL_TESTER) != 0 || MQLInfoInteger(MQL_OPTIMIZATION) != 0; }

// Own pending orders (this symbol + this magic). Read-only count; the EA deletes them itself.
int ApexOwnPendingOrders()
  {
   int n = 0;
   for(int i = OrdersTotal() - 1; i >= 0; i--)
     {
      ulong t = OrderGetTicket(i);
      if(t == 0) continue;
      if(OrderGetString(ORDER_SYMBOL) != _Symbol) continue;
      if(g_apexMagic != 0 && (ulong)OrderGetInteger(ORDER_MAGIC) != g_apexMagic) continue;
      n++;
     }
   return n;
  }

// Seconds since the APEX Bridge last reached the cloud (written by ApexBridgeControl). -1 = never.
long ApexBridgeAgeSec()
  {
   if(!GlobalVariableCheck(ApexHookGV("BRIDGE_TS"))) return -1;
   return (long)TimeGMT() - (long)GlobalVariableGet(ApexHookGV("BRIDGE_TS"));
  }

bool ApexHookInit(string eaId, ulong magic)
  {
   g_apexEaId  = eaId;
   g_apexMagic = magic;
   g_apexMode  = (int)ApexGVGet("MODE", 1);
   if(g_apexMode < 1 || g_apexMode > 3) g_apexMode = 1;
   g_apexAppliedSeq = (long)ApexGVGet("ACK_SEQ", 0);
   g_apexAckDue = false;
   if(!InpApexControl) Print("APEX: AMARAN - InpApexControl = false. EA ini TIDAK patuh arahan APEX.");
   else if(ApexInTester()) Print("APEX: Strategy Tester - tiada bridge, kawalan APEX dilangkau dalam ujian sahaja.");
   else Print("APEX ", APEX_HOOK_VERSION, " aktif | EA ", eaId, " | magic ", (long)magic, " | mode ", g_apexMode);
   return true;
  }

// Call from OnTick() AND OnTimer(). Cheap (max once per 250 ms).
void ApexHookTick()
  {
   if(!InpApexControl || ApexInTester()) return;
   ulong now = GetTickCount64();
   if(now - g_apexLastTickMs < 250) return;
   g_apexLastTickMs = now;

   // 1. Ack the mode applied on an earlier call (the EA had at least one full cycle to clean up).
   if(g_apexAckDue)
     {
      bool clean = (g_apexMode != 3) || ApexOwnPendingOrders() == 0;   // SAFE_STOP: own pendings must be gone
      if(clean)
        {
         GlobalVariableSet(ApexHookGV("ACK_MODE"), g_apexMode);
         GlobalVariableSet(ApexHookGV("ACK_SEQ"), (double)g_apexAppliedSeq);   // seq last: the bridge keys on it
         GlobalVariablesFlush();
         g_apexAckDue = false;
        }
     }

   // 2. Apply a newer request written by the bridge.
   long reqSeq = (long)ApexGVGet("REQ_SEQ", 0);
   if(reqSeq > g_apexAppliedSeq)
     {
      int reqMode = (int)ApexGVGet("REQ_MODE", 0);
      if(reqMode >= 1 && reqMode <= 3)
        {
         g_apexMode = reqMode;
         g_apexAppliedSeq = reqSeq;
         g_apexAckDue = true;
         GlobalVariableSet(ApexHookGV("MODE"), g_apexMode);
         GlobalVariableSet(ApexHookGV("ENTRIES"), g_apexMode == 1 ? 1 : 0);
         Print("APEX: arahan #", reqSeq, " diterima -> ", g_apexMode == 1 ? "RUNNING (entri dibenarkan)" :
               g_apexMode == 2 ? "PAUSED (tiada entri baru)" : "SAFE_STOP (tiada entri, batal pending, urus posisi)");
        }
     }

   // 3. Heartbeat for the bridge / APEX UI.
   GlobalVariableSet(ApexHookGV("HOOK_TS"), (double)TimeGMT());
   GlobalVariableSet(ApexHookGV("EA_STATE"), g_apexMode);
  }

bool ApexSafeStopActive() { return InpApexControl && !ApexInTester() && g_apexMode == 3; }
bool ApexPaused()         { return InpApexControl && !ApexInTester() && g_apexMode != 1; }

// Local ceilings written by the bridge from the admin/customer risk profile (Phase 7). 0/absent = no ceiling.
bool ApexLocalRiskOk(double newLots, string &why)
  {
   double maxLot   = ApexGVGet("RISK_MAX_LOT", 0);
   double maxPos   = ApexGVGet("RISK_MAX_POS", 0);
   double maxDdPct = ApexGVGet("RISK_MAX_DD_PCT", 0);
   double peak     = ApexGVGet("RISK_PEAK_EQ", 0);
   double eq = AccountInfoDouble(ACCOUNT_EQUITY);
   if(eq > peak) { peak = eq; GlobalVariableSet(ApexHookGV("RISK_PEAK_EQ"), peak); }   // local peak survives cloud loss
   if(maxLot > 0 && newLots > maxLot)            { why = "APEX: lot melebihi had risiko"; return false; }
   if(maxPos > 0 && PositionsTotal() >= (int)maxPos) { why = "APEX: had bilangan posisi dicapai"; return false; }
   if(maxDdPct > 0 && peak > 0 && (peak - eq) / peak * 100.0 >= maxDdPct) { why = "APEX: had drawdown dicapai"; return false; }
   return true;
  }

// THE entry gate. Call immediately before every new market or pending order (OrderSend, trade.Buy/Sell/
// BuyLimit/SellLimit/BuyStop/SellStop/OrderOpen/PositionOpen). Never call it for closes/modifies.
bool ApexEntriesAllowed(double newLots, string &why)
  {
   why = "";
   if(!InpApexControl || ApexInTester()) return true;
   ApexHookTick();
   if(g_apexMode == 2) why = "APEX: PAUSED - tiada entri baru";
   else if(g_apexMode == 3) why = "APEX: SAFE_STOP - tiada entri baru";
   else if((long)ApexGVGet("REQ_SEQ", 0) > g_apexAppliedSeq && (int)ApexGVGet("REQ_MODE", 1) != 1)
      why = "APEX: arahan henti sedang diterima";
   else if(ApexGVGet("ENTRIES", 1) < 0.5) why = "APEX: entri dimatikan oleh bridge";
   else
     {
      long age = ApexBridgeAgeSec();
      int  lim = MathMax(10, InpApexStaleSec);
      if(age < 0)        why = "APEX fail-safe: bridge APEX tidak dijumpai (pasang ApexBridgeControl)";
      else if(age > lim) why = "APEX fail-safe: tiada sambungan APEX " + IntegerToString(age) + " s";
     }
   if(why == "") ApexLocalRiskOk(newLots, why);
   if(why != "") { ApexHookLog(why); return false; }
   if(g_apexReason != "") ApexHookLog("");
   return true;
  }

bool ApexEntriesAllowed(double newLots = 0) { string why; return ApexEntriesAllowed(newLots, why); }

string ApexStatusText()
  {
   if(!InpApexControl) return "APEX OFF";
   if(ApexInTester()) return "APEX (tester)";
   string m = g_apexMode == 1 ? "RUNNING" : g_apexMode == 2 ? "PAUSED" : "SAFE_STOP";
   return "APEX " + m + (g_apexReason != "" ? " | " + g_apexReason : "");
  }

#endif
