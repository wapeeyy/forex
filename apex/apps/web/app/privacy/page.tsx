import type { Metadata } from "next";
import { LegalPage } from "@/components/site/legal-page";

export const metadata: Metadata = { title: "Privacy Policy (Draft)", description: "APEX Privacy Policy — draft pending legal review." };

const sections = [
  { h: "Controller", p: ["[Legal entity name and contact email for privacy requests — to be confirmed.] This policy is drafted with Malaysia's PDPA 2010 in mind and must be reviewed for every country where APEX is offered."] },
  { h: "What we collect", p: ["Account data: name, email, optional phone, country and time zone.", "Trading-account data you register: broker name, MT5 server and login number, plus snapshots the APEX Bridge sends (balance, equity, open positions, EA state, heartbeat times).", "Host on APEX only: your MT5 trading password, encrypted on your device so that only the APEX MT5 server can decrypt it. The encrypted copy is deleted from our database once your terminal has logged in (or failed to); the terminal keeps its login on that server until you stop hosting. [Hosting location and processor details — to be confirmed.]", "Security data: sign-in events, IP address and user agent in the audit log, MFA enrolment status.", "Error reports (if enabled): technical details of crashes, with personal data scrubbed where possible."] },
  { h: "What we never collect", p: ["Your broker password in readable form (it is never visible to APEX staff), card numbers, or bank details. Payments, when introduced, will be handled by a licensed payment provider."] },
  { h: "Why we use it", p: ["To run the service (show your accounts, deliver commands to your EA, apply your risk limits), to keep it secure (audit log, abuse prevention, CAPTCHA), to support you, and to meet legal obligations."] },
  { h: "Who we share it with", p: ["Infrastructure providers acting on our instructions: database and authentication hosting (Supabase), bot protection (Cloudflare Turnstile), error monitoring (Sentry, if enabled), email delivery. [Hosting regions and full processor list — to be confirmed.] We do not sell your data."] },
  { h: "Retention", p: ["Account data is kept while your account is active. Audit and command logs are kept for [period — to be confirmed] for security and dispute purposes, then deleted or anonymised."] },
  { h: "Your rights", p: ["You can access and correct your profile in the app, and ask for a copy or deletion of your data by contacting [privacy contact — to be confirmed]. Some records may be kept where the law requires."] },
  { h: "Security", p: ["Row-level security isolates every user's data, sessions are verified server-side, admin accounts require two-factor authentication, and secrets never reach the browser."] },
  { h: "Changes", p: ["We will notify material changes in the app before they take effect."] },
];

export default function PrivacyPage() {
  return <LegalPage title="Privacy Policy" intro="What APEX collects, why, and your choices." sections={sections} />;
}
