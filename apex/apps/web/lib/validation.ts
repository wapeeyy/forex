/**
 * Shared form validation (client + server actions). The database and Supabase Auth
 * enforce the same rules again — this layer exists for clear, early error messages.
 */
export type FieldErrors = Partial<Record<string, string>>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const PASSWORD_RULES = [
  { id: "length", label: "At least 12 characters", test: (p: string) => p.length >= 12 },
  { id: "lower", label: "A lowercase letter", test: (p: string) => /[a-z]/.test(p) },
  { id: "upper", label: "An uppercase letter", test: (p: string) => /[A-Z]/.test(p) },
  { id: "digit", label: "A number", test: (p: string) => /[0-9]/.test(p) },
] as const;

export function validateEmail(email: string): string | undefined {
  const e = email.trim();
  if (!e) return "Email is required";
  if (e.length > 254 || !EMAIL_RE.test(e)) return "Enter a valid email address";
}

export function validatePassword(pw: string): string | undefined {
  if (!pw) return "Password is required";
  if (pw.length > 72) return "Password must be 72 characters or fewer";
  const failed = PASSWORD_RULES.filter((r) => !r.test(pw));
  if (failed.length) return `Password needs: ${failed.map((r) => r.label.toLowerCase()).join(", ")}`;
}

export function validateRegister(input: { fullName: string; email: string; password: string; confirm: string; terms: boolean }): FieldErrors {
  const e: FieldErrors = {};
  const name = input.fullName.trim();
  if (!name) e.fullName = "Full name is required";
  else if (name.length > 120) e.fullName = "Full name is too long";
  const em = validateEmail(input.email); if (em) e.email = em;
  const pw = validatePassword(input.password); if (pw) e.password = pw;
  if (!input.confirm) e.confirm = "Confirm your password";
  else if (input.confirm !== input.password) e.confirm = "Passwords do not match";
  if (!input.terms) e.terms = "You must accept the Terms and Risk Disclosure";
  return e;
}

export function validateLogin(input: { email: string; password: string }): FieldErrors {
  const e: FieldErrors = {};
  const em = validateEmail(input.email); if (em) e.email = em;
  if (!input.password) e.password = "Password is required";
  return e;
}

export function validateNewPassword(password: string, confirm: string): FieldErrors {
  const e: FieldErrors = {};
  const pw = validatePassword(password); if (pw) e.password = pw;
  if (confirm !== password) e.confirm = "Passwords do not match";
  return e;
}

export function validateProfile(input: { fullName: string; displayName: string; phone: string; country: string; timezone: string; avatarUrl: string }, validTz?: (tz: string) => boolean): FieldErrors {
  const e: FieldErrors = {};
  if (!input.fullName.trim()) e.fullName = "Full name is required";
  else if (input.fullName.trim().length > 120) e.fullName = "Full name is too long";
  if (input.displayName && input.displayName.trim().length > 40) e.displayName = "Display name must be 40 characters or fewer";
  if (input.phone && !/^\+[1-9][0-9]{6,14}$/.test(input.phone.trim())) e.phone = "Use international format, e.g. +60123456789";
  if (input.country && !/^[A-Z]{2}$/.test(input.country.trim())) e.country = "Use a 2-letter country code, e.g. MY";
  if (input.avatarUrl && !/^https:\/\/\S{1,490}$/.test(input.avatarUrl.trim())) e.avatarUrl = "Avatar must be an https:// URL";
  if (!input.timezone) e.timezone = "Timezone is required";
  else if (validTz && !validTz(input.timezone)) e.timezone = "Unknown timezone";
  return e;
}

export function validateBrokerAccount(input: { brokerName: string; label: string; number: string; type: string; server: string }, isNew: boolean): FieldErrors {
  const e: FieldErrors = {};
  const b = input.brokerName.trim();
  if (b.length < 2 || b.length > 60) e.brokerName = "Broker name must be 2–60 characters";
  const l = input.label.trim();
  if (!l || l.length > 40) e.label = "Label must be 1–40 characters";
  if (isNew && !/^[0-9]{4,16}$/.test(input.number.trim())) e.number = "MT5 login must be 4–16 digits";
  if (!["DEMO", "LIVE"].includes(input.type)) e.type = "Choose Demo or Live";
  if (!/^[A-Za-z0-9 ._()-]{2,80}$/.test(input.server.trim())) e.server = "Enter the MT5 server name exactly as shown in MT5";
  return e;
}

export const hasErrors = (e: FieldErrors) => Object.keys(e).length > 0;

/** Only allow same-origin relative redirects (prevents open-redirect via ?next=). */
export function safeNext(next: string | null | undefined, fallback = "/app/dashboard"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}
