/**
 * Shared Sentry options. Sentry is OFF unless a DSN is set (NEXT_PUBLIC_SENTRY_DSN, or SENTRY_DSN on the server).
 * Privacy: no default PII, cookies/headers/request bodies/query strings stripped, no session replay.
 */
import type { ErrorEvent } from "@sentry/nextjs";

export const SENTRY_DSN = process.env.NEXT_PUBLIC_SENTRY_DSN || process.env.SENTRY_DSN || "";

const SECRET_KEYS = /token|password|secret|authorization|cookie|apikey|api_key|captcha/i;

export function scrub(event: ErrorEvent): ErrorEvent {
  if (event.request) {
    delete event.request.cookies;
    delete event.request.headers;
    delete event.request.data;
    if (event.request.url) event.request.url = event.request.url.split("?")[0];
    delete event.request.query_string;
  }
  if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined;   // never email / IP
  for (const crumb of event.breadcrumbs ?? []) {
    if (crumb.data) for (const k of Object.keys(crumb.data)) if (SECRET_KEYS.test(k)) crumb.data[k] = "[scrubbed]";
    if (typeof crumb.data?.url === "string") crumb.data.url = crumb.data.url.split("?")[0];
  }
  return event;
}

export const sentryOptions = {
  dsn: SENTRY_DSN,
  enabled: !!SENTRY_DSN,
  environment: process.env.NEXT_PUBLIC_APEX_ENV || process.env.NODE_ENV,
  sendDefaultPii: false,
  tracesSampleRate: 0,
  beforeSend: (e: ErrorEvent) => scrub(e),
};
