/**
 * Browser-side encryption for "Host on APEX". The MT5 password is encrypted HERE, with the worker's RSA public key
 * (RSA-OAEP, SHA-256), and bound to the account id + login. Only ciphertext leaves the device; the website, API and
 * database cannot decrypt it — only the APEX MT5 server holding the private key can.
 */
const b64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function encryptForWorker(publicSpkiB64: string, payload: { account_id: string; login: string; password: string }): Promise<string> {
  const key = await crypto.subtle.importKey("spki", unb64(publicSpkiB64), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
  const ct = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, key, new TextEncoder().encode(JSON.stringify(payload)));
  return b64(ct);
}
