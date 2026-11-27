export const faqs = [
  ["Is APEX live?", "Not yet. APEX is in Phase 2 (accounts and security). You can create an account and register MT5 account details, but no trading is enabled. Real order execution is switched on only after the MT5 execution layer passes every safety test on demo accounts."],
  ["Which platforms are supported?", "MetaTrader 5. The first release integrates the owner's existing expert advisor. MetaTrader 4 and other EAs are not supported in the initial release."],
  ["Does it work with MT5 on Mac?", "MT5 for macOS runs the Windows terminal inside a compatibility layer, so the official MetaTrader5 Python package does not connect to it. APEX instead uses an MQL5 WebRequest bridge inside the terminal, which the existing EA already uses successfully. Compatibility will be re-verified on the owner's Mac before release."],
  ["Will APEX change my EA's strategy?", "No. The APEX Bridge is a separate integration layer. Your strategy logic is not rewritten. The bridge only exposes controlled commands and reports state."],
  ["What does PAUSE do to open trades?", "PAUSE blocks new entries only. Existing positions continue to be managed by the EA's own protective logic (stop loss, trailing, basket management)."],
  ["Do you store my broker password?", "APEX never needs your broker password in the browser. Where a server-side worker must log in, credentials are encrypted at rest, never shown again and never shared between users."],
  ["What happens if the connection drops?", "The EA keeps running with its own local safety checks. APEX shows the account as DISCONNECTED or UNKNOWN — never RUNNING — until a fresh heartbeat arrives."],
  ["How does the IB discount work?", "If your trading account is registered under the APEX partner IB code, you can apply for the discounted plan. The discount is activated only after the IB link is verified."],
] as const;
