import type { Metadata } from "next";
import { LegalPage } from "@/components/site/legal-page";

export const metadata: Metadata = { title: "Terms and Conditions (Draft)", description: "APEX Terms and Conditions — draft pending legal review." };

const sections = [
  { h: "Who we are", p: ["APEX is a software platform operated by [legal entity name, registration number, address — to be confirmed]. In these terms, \"we\" means that entity and \"you\" means the person creating an account."] },
  { h: "What APEX is — and is not", p: ["APEX is software that lets you monitor MetaTrader 5 accounts and send control commands (PAUSE, SAFE_STOP, RESUME) to expert advisors you run yourself.", "APEX is not a broker, does not hold client funds, does not execute trades on your behalf, does not manage accounts and does not provide investment advice, signals or recommendations."] },
  { h: "Eligibility and accounts", p: ["You must be at least 18 years old and legally allowed to trade leveraged products where you live. You are responsible for keeping your login details and agent tokens secret and for all activity under your account.", "Access during early access may be by invitation only and may be withdrawn at any time."] },
  { h: "Your trading responsibility", p: ["All trading decisions, EA settings, risk limits and broker relationships are your own responsibility. A command shown as \"Confirmed by EA\" means your EA reported that it applied the command; it is not a guarantee about market outcomes or broker execution.", "Live trading features are disabled during early access."] },
  { h: "Subscriptions and payments", p: ["Prices, billing periods, add-ons, cancellation and refund terms will be published before paid plans open: [to be confirmed]. No payment is taken during early access."] },
  { h: "Acceptable use", p: ["You must not attempt to access another user's data or accounts, bypass security or licensing checks, share or resell licensed EAs, reverse-engineer the service, or use APEX for unlawful activity."] },
  { h: "Availability", p: ["The service is provided \"as is\" during early access. Connections between APEX, your terminal and your broker can fail; your EA keeps its own local safety logic and APEX shows UNKNOWN/DISCONNECTED rather than guessing."] },
  { h: "Liability", p: ["To the extent permitted by law, we are not liable for trading losses, missed trades, broker or network failures, or indirect losses. [Liability cap and consumer-law carve-outs — to be confirmed by a lawyer.]"] },
  { h: "Changes and termination", p: ["We may update these terms; material changes will be notified in the app. You may close your account at any time. We may suspend accounts that breach these terms."] },
  { h: "Governing law", p: ["[Governing law and jurisdiction — to be confirmed.]"] },
];

export default function TermsPage() {
  return <LegalPage title="Terms and Conditions" intro="The rules for using APEX." sections={sections} />;
}
