//+------------------------------------------------------------------+
//|                                              ApexCommands.mqh     |
//|  APEX command handling for ApexBridgeControl. NON-TRADING ONLY:  |
//|  START / RESUME / PAUSE / SAFE_STOP set terminal GlobalVariables |
//|  that the (optional, approved) strategy-EA hook reads before     |
//|  opening NEW entries. Existing positions, SL/TP and protective   |
//|  management are never touched. CLOSE_ALL is always refused.      |
//|                                                                  |
//|  Flow per command: skip if expired (terminal clock) → POST ack   |
//|  ACKNOWLEDGED → set flag → read flag back → POST CONFIRMED with   |
//|  the read-back state. Last processed seq persisted (no replays). |
//+------------------------------------------------------------------+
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
string ApplyMode(int mode)
  {
   GlobalVariableSet(ApexGV("MODE"), mode);
   GlobalVariableSet(ApexGV("ENTRIES"), mode == 1 ? 1 : 0);
   GlobalVariablesFlush();
   bool entries = GlobalVariableGet(ApexGV("ENTRIES")) > 0.5;           // read back from the terminal
   int  rbMode  = (int)GlobalVariableGet(ApexGV("MODE"));
   bool hookAlive = GlobalVariableCheck(ApexGV("HOOK_TS")) && (TimeGMT() - (datetime)GlobalVariableGet(ApexGV("HOOK_TS"))) <= 30;
   return "entries=" + (entries ? "on" : "off") + ";mode=" + IntegerToString(rbMode) + ";hook=" + (hookAlive ? "yes" : "no");
  }

void ProcessCommands()
  {
   if(g_cmdSeqGV == "")
     {
      g_cmdSeqGV = ApexGV("CMD_SEQ");
      if(GlobalVariableCheck(g_cmdSeqGV)) g_lastCmdSeq = (long)GlobalVariableGet(g_cmdSeqGV);
     }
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

      if(type == "CLOSE_ALL")
        {
         Ack(id, "FAILED", "", "not_supported", "This bridge build cannot change positions");
         continue;
        }
      int mode = (type == "START" || type == "RESUME") ? 1 : (type == "PAUSE") ? 2 : (type == "SAFE_STOP") ? 3 : 0;
      if(mode == 0) { Ack(id, "FAILED", "", "unknown_type", "Unknown command type"); continue; }
      string readback = ApplyMode(mode);
      Ack(id, "CONFIRMED", readback, "", "");
      Print("APEX Bridge: command #", seq, " ", type, " → ", readback);
     }
  }
