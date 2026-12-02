export const faqs = [
  ["Is APEX live?", "Not yet. APEX is in a private beta on MT5 demo accounts. You can connect an account through the APEX Bridge, see live state from your terminal and send PAUSE, SAFE_STOP and RESUME to your EA. Live trading is switched off and stays off until every safety test passes and the owner approves it."],
  ["Which platforms are supported?", "MetaTrader 5. The first release integrates the owner's existing expert advisor. MetaTrader 4 and other EAs are not supported in the initial release."],
  ["Does it work with MT5 on Mac?", "MT5 for macOS runs the Windows terminal inside a compatibility layer, so the official MetaTrader5 Python package does not connect to it. APEX instead uses an MQL5 WebRequest bridge inside the terminal, which the existing EA already uses successfully. Compatibility will be re-verified on the owner's Mac before release."],
  ["Will APEX change my EA's strategy?", "No. The APEX Bridge is a separate integration layer. Your strategy logic is not rewritten. The bridge only exposes controlled commands and reports state."],
  ["What does PAUSE do to open trades?", "PAUSE blocks new entries only. Existing positions continue to be managed by the EA's own protective logic (stop loss, trailing, basket management)."],
  ["Do you store my broker password?", "No. APEX never asks for, receives or stores your MT5 or broker password. Your terminal stays logged in on your own computer or VPS, and the APEX Bridge connects with a separate agent token that you can revoke at any time in the app."],
  ["What happens if the connection drops?", "The EA keeps running with its own local safety checks. APEX shows the account as DISCONNECTED or UNKNOWN — never RUNNING — until a fresh heartbeat arrives."],
  ["How does the IB discount work?", "If your trading account is registered under the APEX partner IB code, you can apply for the discounted plan. The discount is activated only after the IB link is verified."],
] as const;
