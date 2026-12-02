//+------------------------------------------------------------------+
//|                                          ApexBridgeCommon.mqh     |
//|  Shared telemetry for the APEX Bridge EAs. NO trading functions. |
//|  Requires before #include: InpApiUrl, InpAgentToken,             |
//|  InpMagicFilter, InpTimeoutMs and APEX_BRIDGE_VERSION.           |
//+------------------------------------------------------------------+

long   g_seq        = 0;
int    g_failures   = 0;
string g_seqGV      = "";
datetime g_nextLog  = 0;

//--- JSON helpers -----------------------------------------------------
string JStr(string s)
  {
   StringReplace(s, "\\", "\\\\");
   StringReplace(s, "\"", "\\\"");
   StringReplace(s, "\r", "");
   StringReplace(s, "\n", " ");
   StringReplace(s, "\t", " ");
   return "\"" + s + "\"";
  }

string JNum(double v, int digits)
  {
   if(!MathIsValidNumber(v)) return "null";
   return DoubleToString(v, digits);
  }

string IsoUtc(datetime t)
  {
   string s = TimeToString(t, TIME_DATE | TIME_SECONDS);   // "2026.12.02 10:00:00"
   StringReplace(s, ".", "-");
   StringReplace(s, " ", "T");
   return s + "Z";
  }

//--- Seq: strictly increasing across restarts (ms since epoch floor, persisted) ----
long NextSeq()
  {
   long t = (long)TimeGMT() * 1000;
   g_seq = MathMax(g_seq + 1, t);
   GlobalVariableSet(g_seqGV, (double)g_seq);
   return g_seq;
  }

//--- Today's realized P/L (server day): profit + swap + commission of trade deals --------
double DayRealizedPL()
  {
   datetime now = TimeCurrent();
   datetime dayStart = now - (now % 86400);
   if(!HistorySelect(dayStart, now)) return EMPTY_VALUE;
   double sum = 0;
   int n = HistoryDealsTotal();
   for(int i = 0; i < n; i++)
     {
      ulong d = HistoryDealGetTicket(i);
      if(d == 0) continue;
      long type = HistoryDealGetInteger(d, DEAL_TYPE);
      if(type != DEAL_TYPE_BUY && type != DEAL_TYPE_SELL) continue;
      if(InpMagicFilter != 0 && HistoryDealGetInteger(d, DEAL_MAGIC) != InpMagicFilter) continue;
      sum += HistoryDealGetDouble(d, DEAL_PROFIT) + HistoryDealGetDouble(d, DEAL_SWAP) + HistoryDealGetDouble(d, DEAL_COMMISSION);
     }
   return sum;
  }

string PositionsJson()
  {
   string out = "";
   int total = PositionsTotal();
   int added = 0;
   for(int i = 0; i < total && added < 500; i++)
     {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0) continue;
      long magic = PositionGetInteger(POSITION_MAGIC);
      if(InpMagicFilter != 0 && magic != InpMagicFilter) continue;
      string sym = PositionGetString(POSITION_SYMBOL);
      int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      string side = (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY) ? "BUY" : "SELL";
      double sl = PositionGetDouble(POSITION_SL), tp = PositionGetDouble(POSITION_TP);
      string item = "{\"ticket\":" + JStr(IntegerToString((long)ticket)) +
                    ",\"symbol\":" + JStr(sym) +
                    ",\"type\":\"" + side + "\"" +
                    ",\"volume\":" + JNum(PositionGetDouble(POSITION_VOLUME), 2) +
                    ",\"price_open\":" + JNum(PositionGetDouble(POSITION_PRICE_OPEN), dg) +
                    ",\"price_current\":" + JNum(PositionGetDouble(POSITION_PRICE_CURRENT), dg) +
                    ",\"sl\":" + (sl > 0 ? JNum(sl, dg) : "null") +
                    ",\"tp\":" + (tp > 0 ? JNum(tp, dg) : "null") +
                    ",\"profit\":" + JNum(PositionGetDouble(POSITION_PROFIT) + PositionGetDouble(POSITION_SWAP), 2) +
                    ",\"magic\":" + IntegerToString(magic) +
                    ",\"time\":" + JStr(IsoUtc((datetime)PositionGetInteger(POSITION_TIME) - (TimeCurrent() - TimeGMT()))) + "}";
      out += (added > 0 ? "," : "") + item;
      added++;
     }
   return "[" + out + "]";
  }

//--- EA state: only reported when the optional strategy-EA hook is alive (see ApexEaHook.mqh).
//    Without a fresh hook beat the state is null and APEX shows UNKNOWN.
bool g_reportHook = false;   // set true by ApexBridgeControl; ReadOnly never reports EA state
bool g_commandsOn = false;   // true only when ApexBridgeControl processes commands (BRIDGE_TS for the EA fail-safe)
string ApexGV(string name) { return "APEX_" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + "_" + name; }

string EaJson()
  {
   if(!g_reportHook) return "{\"state\":null}";
   bool hookAlive = GlobalVariableCheck(ApexGV("HOOK_TS")) && (TimeGMT() - (datetime)GlobalVariableGet(ApexGV("HOOK_TS"))) <= 30;
   string entries = GlobalVariableCheck(ApexGV("ENTRIES")) ? (GlobalVariableGet(ApexGV("ENTRIES")) > 0.5 ? "true" : "false") : "null";
   string state = "null";
   if(hookAlive && GlobalVariableCheck(ApexGV("EA_STATE")))
     {
      int s = (int)GlobalVariableGet(ApexGV("EA_STATE"));
      state = (s == 1) ? "\"RUNNING\"" : (s == 2) ? "\"PAUSED\"" : (s == 3) ? "\"STOPPED\"" : "null";
     }
   return "{\"state\":" + state + ",\"hook_active\":" + (hookAlive ? "true" : "false") + ",\"entries_allowed\":" + entries + "}";
  }

string BuildHeartbeat()
  {
   double marginLevel = AccountInfoDouble(ACCOUNT_MARGIN_LEVEL);
   double dayPl = DayRealizedPL();
   bool brokerConnected = (TerminalInfoInteger(TERMINAL_CONNECTED) != 0);
   bool tradeAllowed = (TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) != 0);
   return "{\"schema_version\":1,\"source\":\"bridge\",\"bridge_version\":\"" + APEX_BRIDGE_VERSION + "\"" +
          ",\"seq\":" + IntegerToString(NextSeq()) +
          ",\"sent_at\":" + JStr(IsoUtc(TimeGMT())) +
          ",\"terminal_time\":" + JStr(IsoUtc(TimeGMT())) +
          ",\"terminal\":{\"connected\":true,\"broker_connected\":" + (brokerConnected ? "true" : "false") +
          ",\"trade_allowed\":" + (tradeAllowed ? "true" : "false") +
          ",\"build\":" + IntegerToString(TerminalInfoInteger(TERMINAL_BUILD)) + "}" +
          ",\"account\":{\"login\":" + JStr(IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN))) +
          ",\"server\":" + JStr(AccountInfoString(ACCOUNT_SERVER)) +
          ",\"currency\":" + JStr(AccountInfoString(ACCOUNT_CURRENCY)) +
          ",\"leverage\":" + IntegerToString(AccountInfoInteger(ACCOUNT_LEVERAGE)) +
          ",\"balance\":" + JNum(AccountInfoDouble(ACCOUNT_BALANCE), 2) +
          ",\"equity\":" + JNum(AccountInfoDouble(ACCOUNT_EQUITY), 2) +
          ",\"margin\":" + JNum(AccountInfoDouble(ACCOUNT_MARGIN), 2) +
          ",\"free_margin\":" + JNum(AccountInfoDouble(ACCOUNT_MARGIN_FREE), 2) +
          ",\"margin_level\":" + (marginLevel > 0 ? JNum(marginLevel, 2) : "null") +
          ",\"day_pl\":" + (dayPl == EMPTY_VALUE ? "null" : JNum(dayPl, 2)) + "}" +
          ",\"ea\":" + EaJson() +
          ",\"positions\":" + PositionsJson() + "}";
  }

//--- Transport ----------------------------------------------------------
void LogThrottled(string msg)
  {
   if(TimeLocal() < g_nextLog) return;
   g_nextLog = TimeLocal() + 60;
   Print("APEX Bridge: ", msg);
  }

void SendHeartbeat()
  {
   string url = InpApiUrl;
   if(StringLen(url) > 0 && StringGetCharacter(url, StringLen(url) - 1) == '/') url = StringSubstr(url, 0, StringLen(url) - 1);
   string body = BuildHeartbeat();
   char data[];
   int n = StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
   if(n > 0) ArrayResize(data, n - 1);   // drop trailing NUL
   char result[];
   string respHeaders;
   string headers = "Content-Type: application/json\r\nAuthorization: Agent " + InpAgentToken + "\r\n";
   ResetLastError();
   int code = WebRequest("POST", url + "/v1/agent/heartbeat", headers, InpTimeoutMs, data, result, respHeaders);
   if(code == 200)
     {
      if(g_commandsOn) GlobalVariableSet(ApexGV("BRIDGE_TS"), (double)TimeGMT());   // APEX can reach the EA → hook may allow entries
      if(g_failures > 0) Print("APEX Bridge: reconnected after ", g_failures, " failed attempt(s).");
      g_failures = 0;
      return;
     }
   g_failures++;
   if(code == -1)
     {
      int err = GetLastError();
      if(err == 4014) LogThrottled("allow WebRequest for " + url + " (Tools > Options > Expert Advisors).");
      else LogThrottled("network error " + IntegerToString(err) + " (attempt " + IntegerToString(g_failures) + ").");
      return;
     }
   string resp = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   LogThrottled("HTTP " + IntegerToString(code) + ": " + StringSubstr(resp, 0, 200));
  }

