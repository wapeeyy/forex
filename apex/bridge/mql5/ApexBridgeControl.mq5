//+------------------------------------------------------------------+
//|                                         ApexBridgeControl.mq5     |
//|  APEX Bridge with NON-TRADING commands (Phase 6).                |
//|  = ApexBridgeReadOnly telemetry + START/PAUSE/RESUME/SAFE_STOP   |
//|    entry flags. No OrderSend/CTrade. CLOSE_ALL is refused.       |
//|                                                                  |
//|  Commands are CONFIRMED only after the strategy EA (with          |
//|  ApexEaHook.mqh) acknowledges them. Without the hook every command |
//|  ends FAILED "ea_no_ack" and the EA state stays UNKNOWN.          |
//+------------------------------------------------------------------+
#property copyright "APEX"
#property version   "1.10"
#property description "APEX Bridge (control): heartbeat + non-trading entry-flag commands. No trading functions."

input string InpApiUrl       = "";      // APEX API base URL (https://)
input string InpAgentToken   = "";      // Bridge token (apxb_...). Keep private.
input int    InpIntervalSec  = 5;       // Heartbeat + command poll interval (seconds, min 3)
input long   InpMagicFilter  = 0;       // Report only positions with this magic (0 = all)
input int    InpTimeoutMs    = 4000;    // WebRequest timeout (ms)
input string InpChartSymbols = "";      // INDICATOR: symbols to send candles for, comma separated (empty = this chart)
input bool   InpEnableCommands = false; // Process APEX commands (off by default)
input bool   InpSyncRiskLimits = true;  // Copy APEX risk ceilings into the terminal for the EA hook
input int    InpEaAckTimeoutSec = 30;  // Wait this long for the strategy EA to apply a command (then FAILED ea_no_ack)
input bool   InpEnableTrading = false; // MANUAL: execute orders requested in APEX (market open, close, SL/TP). OFF by default.
input int    InpMaxDeviationPts = 30;  // MANUAL: max slippage in points for market orders

#define APEX_BRIDGE_VERSION "ctl-1.2"
#include "ApexBridgeCommon.mqh"
#include "ApexCommands.mqh"

int OnInit()
  {
   if(InpApiUrl == "" || StringFind(InpAgentToken, "apxb_") != 0) { Print("APEX Bridge: set InpApiUrl and InpAgentToken."); return INIT_PARAMETERS_INCORRECT; }
   if(StringFind(InpApiUrl, "https://") != 0 && StringFind(InpApiUrl, "http://localhost") != 0 && StringFind(InpApiUrl, "http://127.0.0.1") != 0)
     { Print("APEX Bridge: InpApiUrl must use https://."); return INIT_PARAMETERS_INCORRECT; }
   g_seqGV = "APEXB_" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + "_SEQ";
   if(GlobalVariableCheck(g_seqGV)) g_seq = (long)GlobalVariableGet(g_seqGV);
   g_reportHook = true;
   g_commandsOn = InpEnableCommands;   // without commands APEX cannot stop the EA → hook keeps entries blocked
   InitCandles();
   EventSetTimer(MathMax(3, InpIntervalSec));
   Print("APEX Bridge ", APEX_BRIDGE_VERSION, " started. Commands ", InpEnableCommands ? "ON (non-trading flags only)" : "OFF");
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason) { EventKillTimer(); }

void OnTimer()
  {
   if(InpEnableCommands) ProcessCommands();
   if(InpSyncRiskLimits) SyncRiskLimits();
   SendHeartbeat();
   SendCandlesTick();
  }
