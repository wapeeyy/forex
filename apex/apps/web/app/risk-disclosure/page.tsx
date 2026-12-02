import type { Metadata } from "next";
import { LegalPage } from "@/components/site/legal-page";

export const metadata: Metadata = { title: "Risk Disclosure (Draft)", description: "APEX Risk Disclosure — draft pending legal review." };

const sections = [
  { h: "Leveraged trading is high risk", p: ["Forex, CFDs and other leveraged products carry a high level of risk and may not be suitable for you. You can lose more than your initial deposit. Only trade with money you can afford to lose."] },
  { h: "Automated trading risk", p: ["Expert advisors can open many positions quickly and can lose money in conditions their logic did not anticipate. Back-test and demo results do not guarantee live results. Past performance is not indicative of future results."] },
  { h: "Technology and connection risk", p: ["Your terminal, VPS, internet connection, broker server or APEX can fail or be delayed. When APEX cannot reach the bridge, the EA blocks new entries (fail-safe) but keeps managing open positions with its own stop loss and logic. APEX never closes all positions automatically.", "A command is only shown as \"Confirmed by EA\" after the EA reports that it applied it. Until then, treat its state as unknown."] },
  { h: "PAUSE and SAFE_STOP do not close trades", p: ["PAUSE and SAFE_STOP stop new entries. Open positions stay open and keep their stop loss and take profit; they can still lose money until they close."] },
  { h: "No advice", p: ["APEX is software only. It does not provide investment advice, signals or account management, and nothing in the app is a recommendation to trade."] },
  { h: "Broker and IB relationship", p: ["Your trading account is held with an independent broker under that broker's terms. Any introducing-broker (IB) relationship is disclosed to you; it does not change your broker's execution or your risk."] },
];

export default function RiskDisclosurePage() {
  return <LegalPage title="Risk Disclosure" intro="Please read this before using APEX." sections={sections} />;
}
