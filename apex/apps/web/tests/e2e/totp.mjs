// RFC 6238 TOTP (SHA-1, 30 s, 6 digits) — the same codes an authenticator app shows. Test helper only.
import { createHmac } from "node:crypto";

export function totp(b32, at = Date.now()) {
  const alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = "";
  for (const c of b32.replace(/=+$/, "").toUpperCase()) bits += alpha.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const h = createHmac("sha1", key).update(msg).digest(); const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}

/** On /mfa: enrol a new authenticator and verify it. Returns the secret. */
export async function enrolTotp(page) {
  await page.getByRole("button", { name: "Set up authenticator" }).click();
  const secret = (await page.locator("[data-totp-secret]").textContent()).trim();
  await page.fill("#code", totp(secret)); await page.getByRole("button", { name: "Verify" }).click();
  return secret;
}
