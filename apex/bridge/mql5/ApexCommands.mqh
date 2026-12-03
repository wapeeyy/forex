//+------------------------------------------------------------------+
//|                                              ApexCommands.mqh     |
//|  APEX command handling for ApexBridgeControl. NON-TRADING ONLY:  |
//|  START / RESUME / PAUSE / SAFE_STOP set terminal GlobalVariables |
//|  that the (optional, approved) strategy-EA hook reads before     |
//|  opening NEW entries. Existing positions, SL/TP and protective   |
//|  management are never touched. CLOSE_ALL is always refused.      |
//|                                                                  |
//|  Flow per command: skip if expired (terminal clock) → POST ack   |
//|  ACKNOWLEDGED → write REQ_MODE/REQ_SEQ → wait for the EA hook's  |
//|  ACK_SEQ → POST CONFIRMED (ea_ack=<seq>), or FAILED ea_no_ack on |
//|  timeout. Last processed seq persisted (no replays).             |
//|                                                                  |
//|  MANUAL (OPEN_MARKET / CLOSE_POSITION / MODIFY_SLTP) runs ONLY   |
//|  when InpEnableTrading=true. Each order: SL required, volume     |
//|  normalised and capped by the local RISK_MAX_LOT, magic 888555,  |
//|  executed once (seq persisted before acting), CONFIRMED only     |
//|  with the broker result (order=<ticket>), else FAILED + retcode. |
//+------------------------------------------------------------------+
#include <Trade\Trade.mqh>
#define APEX_MANUAL_MAGIC 888555
long   g_lastCmdSeq = 0;
string g_cmdSeqGV   = "";

string BaseUrl()
  {
   string url = InpApiUrl;
   if(StringLen(url) > 0 && StringGetCharacter(url, StringLen(url) - 1) == '/') url = StringSubstr(url, 0, StringLen(url) - 1);
   return url;
  }

int HttpCall(string method, string path, string body, string &response)
  {
   char data[];
   if(body != "")
     {
      int n = StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
      if(n > 0) ArrayResize(data, n - 1);
     }
   char result[];
   string respHeaders;
   string headers = "Authorization: Agent " + InpAgentToken + "\r\n" + (body != "" ? "Content-Type: application/json\r\n" : "");
   ResetLastError();
   int code = WebRequest(method, BaseUrl() + path, headers, InpTimeoutMs, data, result, respHeaders);
   response = (code > 0) ? CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8) : "";
   return code;
  }

bool Ack(string id, string status, string confirmedState, string errorCode, string message)
  {
   string body = "{\"status\":\"" + status + "\"" +
                 (confirmedState != "" ? ",\"confirmed_state\":" + JStr(confirmedState) : "") +
                 (errorCode != "" ? ",\"error_code\":" + JStr(errorCode) : "") +
                 (message != "" ? ",\"message\":" + JStr(message) : "") + "}";
   string resp;
   int code = HttpCall("POST", "/v1/agent/commands/" + id + "/ack", body, resp);
   if(code != 200) LogThrottled("ack " + status + " for " + id + " → HTTP " + IntegerToString(code) + " " + StringSubstr(resp, 0, 120));
   return code == 200;
  }

// mode: 1 RUNNING (entries allowed), 2 PAUSED, 3 STOPPED (safe stop)
// The bridge only REQUESTS a mode. The strategy EA (ApexEaHook.mqh) applies it and writes ACK_SEQ/ACK_MODE.
// CONFIRMED is sent only after that EA ack; no ack in time -> FAILED "ea_no_ack" (UI never shows Confirmed).
void RequestMode(int mode, long seq)
  {
   if(mode != 1) GlobalVariableSet(ApexGV("ENTRIES"), 0);   // stop requests block entries at once (fail-safe)
   GlobalVariableSet(ApexGV("REQ_MODE"), mode);
   GlobalVariableSet(ApexGV("REQ_SEQ"), (double)seq);       // seq last: the hook keys on it
   GlobalVariablesFlush();
  }

string g_waitId[];
long   g_waitSeq[];
int    g_waitMode[];
long   g_waitUntil[];

void WaitAdd(string id, long seq, int mode, long until)
  {
   int n = ArraySize(g_waitId);
   ArrayResize(g_waitId, n + 1); ArrayResize(g_waitSeq, n + 1); ArrayResize(g_waitMode, n + 1); ArrayResize(g_waitUntil, n + 1);
   g_waitId[n] = id; g_waitSeq[n] = seq; g_waitMode[n] = mode; g_waitUntil[n] = until;
  }

void WaitRemove(int i)
  {
   int n = ArraySize(g_waitId);
   for(int k = i; k < n - 1; k++)
     { g_waitId[k] = g_waitId[k + 1]; g_waitSeq[k] = g_waitSeq[k + 1]; g_waitMode[k] = g_waitMode[k + 1]; g_waitUntil[k] = g_waitUntil[k + 1]; }
   ArrayResize(g_waitId, n - 1); ArrayResize(g_waitSeq, n - 1); ArrayResize(g_waitMode, n - 1); ArrayResize(g_waitUntil, n - 1);
  }

// Called every timer tick: confirm commands the EA has acknowledged, fail the ones it did not.
void CheckEaAcks()
  {
   long ackSeq  = GlobalVariableCheck(ApexGV("ACK_SEQ")) ? (long)GlobalVariableGet(ApexGV("ACK_SEQ")) : 0;
   int  ackMode = GlobalVariableCheck(ApexGV("ACK_MODE")) ? (int)GlobalVariableGet(ApexGV("ACK_MODE")) : 0;
   for(int i = ArraySize(g_waitId) - 1; i >= 0; i--)
     {
      string id = g_waitId[i];
      if(ackSeq == g_waitSeq[i] && ackMode == g_waitMode[i])
        {
         bool entries = GlobalVariableCheck(ApexGV("ENTRIES")) && GlobalVariableGet(ApexGV("ENTRIES")) > 0.5;
         string state = "ea_ack=" + IntegerToString(g_waitSeq[i]) + ";mode=" + IntegerToString(ackMode) + ";entries=" + (entries ? "on" : "off");
         Ack(id, "CONFIRMED", state, "", "");
         Print("APEX Bridge: command #", g_waitSeq[i], " confirmed by EA → ", state);
         WaitRemove(i);
        }
      else if(ackSeq > g_waitSeq[i])
        {
         Ack(id, "FAILED", "", "superseded", "A newer command was applied by the EA first");
         WaitRemove(i);
        }
      else if((long)TimeGMT() >= g_waitUntil[i])
        {
         Ack(id, "FAILED", "", "ea_no_ack", "The strategy EA did not apply the command (hook missing, EA stopped or pending orders left)");
         Print("APEX Bridge: command #", g_waitSeq[i], " NOT confirmed — no EA acknowledgement.");
         WaitRemove(i);
        }
     }
  }

//--- MANUAL orders ------------------------------------------------------------------------------
string RetcodeText(CTrade &t) { return IntegerToString((int)t.ResultRetcode()) + " " + t.ResultRetcodeDescription(); }

void ExecTrade(string id, long seq, string type, string sym, string side, double vol, double sl, double tp, string ticketStr)
  {
   CTrade t;
   t.SetExpertMagicNumber(APEX_MANUAL_MAGIC);
   t.SetDeviationInPoints(MathMax(0, InpMaxDeviationPts));
   string tag = "APEX manual #" + IntegerToString(seq);

   if(type == "OPEN_MARKET")
     {
      if(!SymbolSelect(sym, true)) { Ack(id, "FAILED", "", "unknown_symbol", "Symbol not available in this terminal: " + sym); return; }
      if(SymbolInfoInteger(sym, SYMBOL_TRADE_MODE) != SYMBOL_TRADE_MODE_FULL) { Ack(id, "FAILED", "", "trade_disabled", "Trading is not allowed on " + sym); return; }
      if(sl <= 0) { Ack(id, "FAILED", "", "sl_required", "Stop loss is required"); return; }
      double step = SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP), vmin = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN), vmax = SymbolInfoDouble(sym, SYMBOL_VOLUME_MAX);
      double v = (step > 0) ? MathFloor(vol / step + 1e-9) * step : vol;
      double localMax = GlobalVariableCheck(ApexGV("RISK_MAX_LOT")) ? GlobalVariableGet(ApexGV("RISK_MAX_LOT")) : 0;
      if(v < vmin || v > vmax) { Ack(id, "FAILED", "", "bad_volume", "Volume " + DoubleToString(vol, 2) + " outside " + DoubleToString(vmin, 2) + "-" + DoubleToString(vmax, 2)); return; }
      if(localMax > 0 && v > localMax + 1e-9) { Ack(id, "FAILED", "", "risk_max_lot", "Volume exceeds the local risk ceiling " + DoubleToString(localMax, 2)); return; }
      int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      double bid = SymbolInfoDouble(sym, SYMBOL_BID), ask = SymbolInfoDouble(sym, SYMBOL_ASK);
      double minDist = SymbolInfoInteger(sym, SYMBOL_TRADE_STOPS_LEVEL) * SymbolInfoDouble(sym, SYMBOL_POINT);
      sl = NormalizeDouble(sl, dg); tp = (tp > 0) ? NormalizeDouble(tp, dg) : 0;
      bool buy = (side == "BUY");
      if(!buy && side != "SELL") { Ack(id, "FAILED", "", "bad_side", "Side must be BUY or SELL"); return; }
      if(buy  && (sl >= bid - minDist || (tp > 0 && tp <= ask + minDist))) { Ack(id, "FAILED", "", "bad_stops", "BUY needs SL below and TP above the price (stops level)"); return; }
      if(!buy && (sl <= ask + minDist || (tp > 0 && tp >= bid - minDist))) { Ack(id, "FAILED", "", "bad_stops", "SELL needs SL above and TP below the price (stops level)"); return; }
      Ack(id, "EXECUTING", "", "", "");
      bool ok = buy ? t.Buy(v, sym, 0, sl, tp, tag) : t.Sell(v, sym, 0, sl, tp, tag);
      uint rc = t.ResultRetcode();
      if(ok && (rc == TRADE_RETCODE_DONE || rc == TRADE_RETCODE_DONE_PARTIAL) && t.ResultOrder() > 0)
        {
         Ack(id, "CONFIRMED", "order=" + IntegerToString((long)t.ResultOrder()) + ";price=" + DoubleToString(t.ResultPrice(), dg) + ";vol=" + DoubleToString(t.ResultVolume(), 2), "",
             side + " " + DoubleToString(t.ResultVolume(), 2) + " " + sym + " @ " + DoubleToString(t.ResultPrice(), dg));
         Print("APEX Bridge: MANUAL #", seq, " ", side, " ", DoubleToString(v, 2), " ", sym, " done, order ", t.ResultOrder());
        }
      else
         Ack(id, "FAILED", "", "broker_rejected", "Broker: " + RetcodeText(t));
      return;
     }

   ulong ticket = (ulong)StringToInteger(ticketStr);
   if(ticket == 0 || !PositionSelectByTicket(ticket)) { Ack(id, "FAILED", "", "no_position", "Position " + ticketStr + " not found"); return; }
   string psym = PositionGetString(POSITION_SYMBOL);
   int pdg = (int)SymbolInfoInteger(psym, SYMBOL_DIGITS);

   if(type == "CLOSE_POSITION")
     {
      double pv = PositionGetDouble(POSITION_VOLUME);
      Ack(id, "EXECUTING", "", "", "");
      bool ok = (vol > 0 && vol < pv) ? t.PositionClosePartial(ticket, vol) : t.PositionClose(ticket);
      uint rc = t.ResultRetcode();
      if(ok && (rc == TRADE_RETCODE_DONE || rc == TRADE_RETCODE_DONE_PARTIAL))
         Ack(id, "CONFIRMED", "order=" + IntegerToString((long)(t.ResultOrder() > 0 ? t.ResultOrder() : ticket)) + ";price=" + DoubleToString(t.ResultPrice(), pdg), "",
             "Closed " + ticketStr + " @ " + DoubleToString(t.ResultPrice(), pdg));
      else
         Ack(id, "FAILED", "", "broker_rejected", "Broker: " + RetcodeText(t));
      return;
     }

   if(type == "MODIFY_SLTP")
     {
      if(sl <= 0) { Ack(id, "FAILED", "", "sl_required", "Stop loss is required"); return; }
      Ack(id, "EXECUTING", "", "", "");
      bool ok = t.PositionModify(ticket, NormalizeDouble(sl, pdg), tp > 0 ? NormalizeDouble(tp, pdg) : 0);
      if(ok && t.ResultRetcode() == TRADE_RETCODE_DONE)
         Ack(id, "CONFIRMED", "order=" + ticketStr + ";sl=" + DoubleToString(sl, pdg) + ";tp=" + DoubleToString(tp, pdg), "", "SL/TP updated on " + ticketStr);
      else
         Ack(id, "FAILED", "", "broker_rejected", "Broker: " + RetcodeText(t));
     }
  }

void ProcessCommands()
  {
   if(g_cmdSeqGV == "")
     {
      g_cmdSeqGV = ApexGV("CMD_SEQ");
      if(GlobalVariableCheck(g_cmdSeqGV)) g_lastCmdSeq = (long)GlobalVariableGet(g_cmdSeqGV);
     }
   CheckEaAcks();
   string resp;
   int code = HttpCall("GET", "/v1/agent/commands?format=lines&after_seq=" + IntegerToString(g_lastCmdSeq), "", resp);
   if(code != 200) { if(code != -1) LogThrottled("command poll HTTP " + IntegerToString(code)); return; }

   string lines[];
   int nl = StringSplit(resp, '\n', lines);
   for(int i = 0; i < nl; i++)
     {
      string p[];
      if(StringSplit(lines[i], '|', p) < 5 || p[0] != "CMD") continue;
      string id = p[1];
      long   seq = StringToInteger(p[2]);
      string type = p[3];
      long   expires = StringToInteger(p[4]);
      if(seq <= g_lastCmdSeq) continue;                    // already processed (never twice)
      g_lastCmdSeq = seq;
      GlobalVariableSet(g_cmdSeqGV, (double)g_lastCmdSeq);  // persist BEFORE acting
      GlobalVariablesFlush();

      if((long)TimeGMT() >= expires) { Print("APEX Bridge: command #", seq, " expired before execution — skipped."); continue; }
      if(!Ack(id, "ACKNOWLEDGED", "", "", "")) continue;   // server refused (expired/final) → do nothing

      if(type == "OPEN_MARKET" || type == "CLOSE_POSITION" || type == "MODIFY_SLTP")
        {
         if(!InpEnableTrading) { Ack(id, "FAILED", "", "trading_disabled", "MANUAL is off on this terminal (InpEnableTrading=false)"); continue; }
         if(ArraySize(p) < 11) { Ack(id, "FAILED", "", "bad_command", "Missing order parameters"); continue; }
         ExecTrade(id, seq, type, p[5], p[6], StringToDouble(p[7]), StringToDouble(p[8]), StringToDouble(p[9]), p[10]);
         continue;
        }
      if(type == "CLOSE_ALL")
        {
         Ack(id, "FAILED", "", "not_supported", "This bridge build cannot change positions");
         continue;
        }
      int mode = (type == "START" || type == "RESUME") ? 1 : (type == "PAUSE") ? 2 : (type == "SAFE_STOP") ? 3 : 0;
      if(mode == 0) { Ack(id, "FAILED", "", "unknown_type", "Unknown command type"); continue; }
      RequestMode(mode, seq);
      WaitAdd(id, seq, mode, MathMin(expires - 2, (long)TimeGMT() + MathMax(10, InpEaAckTimeoutSec)));
      Print("APEX Bridge: command #", seq, " ", type, " → requested, waiting for EA acknowledgement");
     }
  }

//--- Phase 7: local risk ceilings for the hook (kept in the terminal; survive cloud loss) -------------
// Keys not returned by the server are reset to 0 (= no ceiling) so a removed limit is also removed locally.
void SyncRiskLimits()
  {
   string resp;
   int code = HttpCall("GET", "/v1/agent/risk-limits?format=lines", "", resp);
   if(code != 200) return;                    // keep the last known ceilings when the cloud is unreachable
   double maxLot = 0, maxPos = 0, maxDd = 0;
   string lines[];
   int nl = StringSplit(resp, '\n', lines);
   for(int i = 0; i < nl; i++)
     {
      string p[];
      if(StringSplit(lines[i], '|', p) < 3 || p[0] != "RISK") continue;
      double v = StringToDouble(p[2]);
      if(v <= 0 || !MathIsValidNumber(v)) continue;
      if(p[1] == "max_lot") maxLot = v;
      else if(p[1] == "max_positions") maxPos = v;
      else if(p[1] == "max_drawdown_pct") maxDd = v;
     }
   GlobalVariableSet(ApexGV("RISK_MAX_LOT"), maxLot);
   GlobalVariableSet(ApexGV("RISK_MAX_POS"), maxPos);
   GlobalVariableSet(ApexGV("RISK_MAX_DD_PCT"), maxDd);
  }
