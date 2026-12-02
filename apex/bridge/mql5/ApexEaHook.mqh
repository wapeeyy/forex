//+------------------------------------------------------------------+
//|                                                ApexEaHook.mqh     |
//|  OPTIONAL hook for the owner's strategy EA. NOT INSTALLED.       |
//|  Adding it changes the strategy EA and REQUIRES OWNER APPROVAL.  |
//|                                                                  |
//|  It only:                                                        |
//|   1. writes a heartbeat GlobalVariable so APEX knows the EA runs |
//|   2. echoes the APEX mode as the EA state                        |
//|   3. answers "may I open a NEW entry?" (flag + local risk ceiling)|
//|  It never closes, modifies or opens anything by itself, and when |
//|  APEX/cloud is unreachable the EA's own SL/TP/basket logic keeps  |
//|  working unchanged.                                              |
//|                                                                  |
//|  Integration (3 lines in the strategy EA — see HOOK-INTEGRATION):|
//|    #include "ApexEaHook.mqh"                                     |
//|    OnTimer():            ApexHookBeat();                         |
//|    before a NEW entry:   if(!ApexEntriesAllowed()) return false; |
//+------------------------------------------------------------------+
string ApexHookGV(string name) { return "APEX_" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + "_" + name; }

void ApexHookBeat()
  {
   GlobalVariableSet(ApexHookGV("HOOK_TS"), (double)TimeGMT());
   int mode = GlobalVariableCheck(ApexHookGV("MODE")) ? (int)GlobalVariableGet(ApexHookGV("MODE")) : 1;
   GlobalVariableSet(ApexHookGV("EA_STATE"), mode);       // 1 RUNNING, 2 PAUSED, 3 STOPPED
  }

// Local ceilings written by the bridge from the admin/customer risk profile (Phase 7). 0/absent = no ceiling.
bool ApexLocalRiskOk(double newLots)
  {
   double maxLot = GlobalVariableCheck(ApexHookGV("RISK_MAX_LOT")) ? GlobalVariableGet(ApexHookGV("RISK_MAX_LOT")) : 0;
   double maxPos = GlobalVariableCheck(ApexHookGV("RISK_MAX_POS")) ? GlobalVariableGet(ApexHookGV("RISK_MAX_POS")) : 0;
   double maxDdPct = GlobalVariableCheck(ApexHookGV("RISK_MAX_DD_PCT")) ? GlobalVariableGet(ApexHookGV("RISK_MAX_DD_PCT")) : 0;
   double peak = GlobalVariableCheck(ApexHookGV("RISK_PEAK_EQ")) ? GlobalVariableGet(ApexHookGV("RISK_PEAK_EQ")) : 0;
   double eq = AccountInfoDouble(ACCOUNT_EQUITY);
   if(eq > peak) { peak = eq; GlobalVariableSet(ApexHookGV("RISK_PEAK_EQ"), peak); }   // local peak survives cloud loss
   if(maxLot > 0 && newLots > maxLot) return false;
   if(maxPos > 0 && PositionsTotal() >= (int)maxPos) return false;
   if(maxDdPct > 0 && peak > 0 && (peak - eq) / peak * 100.0 >= maxDdPct) return false;
   return true;
  }

// Default when APEX never set a mode: entries allowed (EA behaves exactly as before installation).
bool ApexEntriesAllowed(double newLots = 0)
  {
   if(GlobalVariableCheck(ApexHookGV("ENTRIES")) && GlobalVariableGet(ApexHookGV("ENTRIES")) < 0.5) return false;
   return ApexLocalRiskOk(newLots);
  }
