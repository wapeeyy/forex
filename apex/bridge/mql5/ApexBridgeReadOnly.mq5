//+------------------------------------------------------------------+
//|                                        ApexBridgeReadOnly.mq5     |
//|  APEX Bridge — READ-ONLY telemetry for MetaTrader 5.             |
//|                                                                  |
//|  Attach to ANY chart in the same terminal as your EA (a separate |
//|  chart from the strategy EA). It does NOT modify, replace or      |
//|  talk to the strategy EA.                                        |
//|                                                                  |
//|  What it does (every InpIntervalSec seconds):                    |
//|    - reads terminal + account info and open positions            |
//|    - POSTs one JSON heartbeat to <InpApiUrl>/v1/agent/heartbeat  |
//|                                                                  |
//|  What it NEVER does:                                              |
//|    - no OrderSend / CTrade / position or order changes           |
//|    - no command processing (read-only, Phase 5)                  |
//|    - never reports the strategy EA as RUNNING (ea.state = null)  |
//|                                                                  |
//|  Requires: Tools > Options > Expert Advisors > Allow WebRequest  |
//|            for the APEX API URL.                                 |
//+------------------------------------------------------------------+
#property copyright "APEX"
#property version   "1.00"
#property description "APEX Bridge (read-only): heartbeat + account snapshot. No trading functions."

input string InpApiUrl       = "";      // APEX API base URL, e.g. https://api.example.com
input string InpAgentToken   = "";      // Bridge token from APEX > Trading accounts (starts with apxb_). Keep private.
input int    InpIntervalSec  = 5;       // Heartbeat interval (seconds, min 3)
input long   InpMagicFilter  = 0;       // Report only positions with this magic number (0 = all positions)
input int    InpTimeoutMs    = 4000;    // WebRequest timeout (ms)
input string InpChartSymbols = "";      // INDICATOR: symbols to send candles for, comma separated (empty = this chart)

#define APEX_BRIDGE_VERSION "ro-1.0"
#include "ApexBridgeCommon.mqh"

//--- Lifecycle ------------------------------------------------------------
int OnInit()
  {
   if(InpApiUrl == "" || StringFind(InpAgentToken, "apxb_") != 0)
     {
      Print("APEX Bridge: set InpApiUrl and InpAgentToken (from APEX > Trading accounts > Connect).");
      return INIT_PARAMETERS_INCORRECT;
     }
   if(StringFind(InpApiUrl, "https://") != 0 && StringFind(InpApiUrl, "http://localhost") != 0 && StringFind(InpApiUrl, "http://127.0.0.1") != 0)
     {
      Print("APEX Bridge: InpApiUrl must use https:// (plain http only for localhost testing).");
      return INIT_PARAMETERS_INCORRECT;
     }
   g_seqGV = "APEXB_" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + "_SEQ";
   if(GlobalVariableCheck(g_seqGV)) g_seq = (long)GlobalVariableGet(g_seqGV);
   InitCandles();
   EventSetTimer(MathMax(3, InpIntervalSec));
   Print("APEX Bridge ", APEX_BRIDGE_VERSION, " started (read-only). Login ", AccountInfoInteger(ACCOUNT_LOGIN));
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
  }

void OnTimer()
  {
   SendHeartbeat();
   SendCandlesTick();
  }
//+------------------------------------------------------------------+
