"""APEX hosted terminals — worker side (runs on the Windows VPS next to the supervisor).

Loop: publish public key → claim jobs → START: decrypt credentials locally, check they belong to this job, provision
the terminal, report RUNNING / LOGIN_FAILED / BROKER_UNSUPPORTED / FAILED → STOP: remove the terminal, report STOPPED.

Credential rules:
  * The RSA private key is created here and never leaves this machine. On Windows it is stored DPAPI-protected
    (only this Windows user on this VPS can read it); elsewhere (tests) in a 0600 file.
  * Decrypted passwords live only in memory for the duration of provisioning and are never logged.
  * The ciphertext is bound to {account_id, login}; a mismatch is refused (no replay into another account).

Drivers:
  SimHostingDriver     — in-memory, for tests and local development.
  WindowsHostingDriver — UNTESTED skeleton for MT5 portable terminals built from broker templates. Disabled unless
                         running on Windows with APEX_ALLOW_REAL_TERMINALS=1.
"""
from __future__ import annotations

import base64
import json
import os
import re
import shutil
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol

import httpx
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

AGENT_VERSION = "host-1.0"


# ------------------------------------------------------------------ key storage
def _dpapi(data: bytes, protect: bool) -> bytes:   # pragma: no cover — Windows only
    import ctypes
    from ctypes import wintypes

    class BLOB(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]

    src = BLOB(len(data), ctypes.cast(ctypes.create_string_buffer(data, len(data)), ctypes.POINTER(ctypes.c_char)))
    dst = BLOB()
    fn = ctypes.windll.crypt32.CryptProtectData if protect else ctypes.windll.crypt32.CryptUnprotectData
    if not fn(ctypes.byref(src), None, None, None, None, 0, ctypes.byref(dst)):
        raise OSError("DPAPI call failed")
    try:
        return ctypes.string_at(dst.pbData, dst.cbData)
    finally:
        ctypes.windll.kernel32.LocalFree(dst.pbData)


@dataclass
class KeyStore:
    path: Path
    _key: rsa.RSAPrivateKey | None = None

    def load_or_create(self) -> "KeyStore":
        if self.path.exists():
            raw = self.path.read_bytes()
            pem = _dpapi(raw, False) if os.name == "nt" else raw
            self._key = serialization.load_pem_private_key(pem, password=None)
        else:
            self._key = rsa.generate_private_key(public_exponent=65537, key_size=3072)
            pem = self._key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
            self.path.parent.mkdir(parents=True, exist_ok=True)
            self.path.write_bytes(_dpapi(pem, True) if os.name == "nt" else pem)
            if os.name != "nt":
                os.chmod(self.path, 0o600)
        return self

    def public_spki_b64(self) -> str:
        der = self._key.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
        return base64.b64encode(der).decode()

    def decrypt(self, ciphertext_b64: str) -> dict:
        pt = self._key.decrypt(base64.b64decode(ciphertext_b64),
                               padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None))
        return json.loads(pt)


def encrypt_for_worker(public_spki_b64: str, payload: dict) -> str:
    """What the browser does with WebCrypto (RSA-OAEP, SHA-256). Used by tests and tools."""
    pub = serialization.load_der_public_key(base64.b64decode(public_spki_b64))
    ct = pub.encrypt(json.dumps(payload).encode(), padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None))
    return base64.b64encode(ct).decode()


# ------------------------------------------------------------------ drivers
@dataclass
class Outcome:
    status: str                 # RUNNING | LOGIN_FAILED | BROKER_UNSUPPORTED | FAILED | STOPPED
    error_code: str | None = None
    message: str | None = None


class HostingDriver(Protocol):
    def provision(self, job: dict, password: str) -> Outcome: ...
    def remove(self, terminal_ref: str) -> None: ...


@dataclass
class SimHostingDriver:
    """In-memory: password 'wrong' → LOGIN_FAILED; template OTHER with an unknown server → BROKER_UNSUPPORTED."""
    known_other_servers: set[str] = field(default_factory=set)
    terminals: dict[str, dict] = field(default_factory=dict)
    seen_passwords: list[str] = field(default_factory=list)      # tests check the plaintext round trip

    def provision(self, job, password):
        self.seen_passwords.append(password)
        if job["template"] == "OTHER" and job["server"] not in self.known_other_servers:
            return Outcome("BROKER_UNSUPPORTED", "server_not_found", f"Server {job['server']} is not in any broker template yet")
        if password == "wrong":
            return Outcome("LOGIN_FAILED", "invalid_account", "Broker rejected the login (wrong password or server)")
        self.terminals[job["terminal_ref"]] = {"login": job["login"], "server": job["server"], "bridge_token": job["bridge_token"]}
        return Outcome("RUNNING", None, f"Logged in to {job['server']} (simulated)")

    def remove(self, terminal_ref):
        self.terminals.pop(terminal_ref, None)


class WindowsHostingDriver:   # pragma: no cover — UNTESTED: needs a Windows VPS with MT5 broker templates
    """C:\\apex\\templates\\<TEMPLATE>\\  = a portable MT5 prepared ONCE by the admin from the broker's own installer:
         - profile "APEX" with two charts: ApexBridgeControl (InpAgentToken=__APEX_TOKEN__, InpEnableCommands=true)
           and the APEX EA (InpApexControl=true); WebRequest allowed for the APEX API URL; AutoTrading on.
       C:\\apex\\terminals\\<terminal_ref>\\ = a copy per account. Login via a one-time /config ini that is deleted
       right after start (MT5 then keeps the login in its own encrypted accounts.dat). Login result read from the
       terminal journal (logs\\YYYYMMDD.log): "authorized on" vs "authorization ... failed"."""

    def __init__(self, root: str = r"C:\apex", login_timeout: int = 90):
        if os.name != "nt" or os.environ.get("APEX_ALLOW_REAL_TERMINALS") != "1":
            raise RuntimeError("WindowsHostingDriver is disabled: requires Windows and APEX_ALLOW_REAL_TERMINALS=1")
        self.root, self.timeout, self.procs = Path(root), login_timeout, {}

    def _template_for(self, job) -> Path | None:
        t = self.root / "templates" / job["template"]
        return t if (t / "terminal64.exe").exists() else None

    def provision(self, job, password):
        import subprocess
        tpl = self._template_for(job)
        if tpl is None:
            return Outcome("BROKER_UNSUPPORTED", "template_missing", f"No MT5 template for {job['template']} on this server")
        dst = self.root / "terminals" / job["terminal_ref"]
        if dst.exists():
            shutil.rmtree(dst)
        shutil.copytree(tpl, dst)
        for chr_ in (dst / "MQL5" / "Profiles" / "Charts" / "APEX").glob("*.chr"):
            txt = chr_.read_text(encoding="utf-16", errors="ignore")
            if "__APEX_TOKEN__" in txt:
                chr_.write_text(txt.replace("__APEX_TOKEN__", job["bridge_token"]), encoding="utf-16")
        ini = dst / "apex_login.ini"
        ini.write_text(f"[Common]\nLogin={job['login']}\nPassword={password}\nServer={job['server']}\n"
                       "[Charts]\nProfileLast=APEX\n[Experts]\nAllowLiveTrading=1\nAllowDllImport=0\nEnabled=1\n", encoding="utf-8")
        try:
            self.procs[job["terminal_ref"]] = subprocess.Popen([str(dst / "terminal64.exe"), "/portable", f"/config:{ini}"], cwd=str(dst))
            return self._wait_login(dst, job)
        finally:
            time.sleep(5)
            ini.unlink(missing_ok=True)          # never leave the password on disk

    def _wait_login(self, dst: Path, job) -> Outcome:
        deadline = time.time() + self.timeout
        ok = re.compile(rf"'{re.escape(job['login'])}': authorized on", re.I)
        bad = re.compile(rf"'{re.escape(job['login'])}': authorization .* failed", re.I)
        while time.time() < deadline:
            for log in sorted((dst / "logs").glob("*.log"), reverse=True)[:1]:
                txt = log.read_text(encoding="utf-16", errors="ignore")
                if bad.search(txt):
                    return Outcome("LOGIN_FAILED", "invalid_account", "Broker rejected the login (wrong password or server)")
                if ok.search(txt):
                    return Outcome("RUNNING", None, f"Logged in to {job['server']}")
            time.sleep(3)
        return Outcome("FAILED", "login_timeout", "MT5 did not report a login result in time")

    def remove(self, terminal_ref):
        p = self.procs.pop(terminal_ref, None)
        if p is not None:
            p.terminate()
            time.sleep(5)
        shutil.rmtree(self.root / "terminals" / terminal_ref, ignore_errors=True)


# ------------------------------------------------------------------ agent
@dataclass
class HostingAgent:
    client: httpx.Client
    token: str
    keys: KeyStore
    driver: HostingDriver
    log: list[str] = field(default_factory=list)

    @property
    def h(self):
        return {"Authorization": f"Worker {self.token}"}

    def publish_key(self) -> None:
        self.client.post("/v1/worker/key", headers=self.h, json={"public_key": self.keys.public_spki_b64()}).raise_for_status()

    def report(self, job_id: str, o: Outcome) -> None:
        self.client.post(f"/v1/worker/jobs/{job_id}/report", headers=self.h,
                         json={"status": o.status, "error_code": o.error_code, "message": o.message}).raise_for_status()

    def tick(self) -> list[tuple[str, str]]:
        r = self.client.post("/v1/worker/jobs", headers=self.h)
        r.raise_for_status()
        done = []
        for job in r.json()["data"]:
            if job["kind"] == "STOP":
                self.driver.remove("acc-" + job["broker_account_id"].replace("-", ""))
                self.report(job["id"], Outcome("STOPPED", None, "Terminal stopped and its folder removed"))
                done.append((job["id"], "STOPPED")); continue
            try:
                cred = self.keys.decrypt(job["ciphertext"])
            except Exception:
                o = Outcome("FAILED", "decrypt_failed", "Credentials could not be decrypted on this server — submit them again")
            else:
                if cred.get("account_id") != job["broker_account_id"] or str(cred.get("login")) != str(job["login"]):
                    o = Outcome("FAILED", "credential_mismatch", "Credentials do not belong to this account")
                else:
                    try:
                        o = self.driver.provision(job, str(cred.get("password", "")))
                    except Exception as e:      # never include credentials in messages
                        o = Outcome("FAILED", "provision_error", type(e).__name__)
                cred = None                      # drop plaintext reference
            self.report(job["id"], o)
            self.log.append(f"job {job['id']}: {o.status}")
            done.append((job["id"], o.status))
        return done


def main() -> int:   # pragma: no cover
    import argparse
    ap = argparse.ArgumentParser(description="APEX hosted terminals agent")
    ap.add_argument("--url", required=True)
    ap.add_argument("--key-file", default=r"C:\apex\worker_key.bin" if os.name == "nt" else "worker_key.pem")
    ap.add_argument("--interval", type=float, default=10)
    ap.add_argument("--sim", action="store_true", help="use the in-memory driver (no MT5)")
    ap.add_argument("--ticks", type=int, default=0, help="0 = forever (tests use 1)")
    a = ap.parse_args()
    token = os.environ.get("APEX_WORKER_TOKEN", "")
    if not token.startswith("apxw_"):
        raise SystemExit("set APEX_WORKER_TOKEN (Windows user environment variable)")
    driver = SimHostingDriver() if a.sim else WindowsHostingDriver()
    with httpx.Client(base_url=a.url, timeout=30) as c:
        agent = HostingAgent(c, token, KeyStore(Path(a.key_file)).load_or_create(), driver)
        agent.publish_key()
        n = 0
        while True:
            try:
                c.post("/v1/worker/heartbeat", headers=agent.h, json={"agent_version": AGENT_VERSION, "cpu_pct": 0, "ram_pct": 0})
                for jid, st in agent.tick():
                    print(f"[hosting] job {jid}: {st}")
            except httpx.HTTPError as e:
                print(f"[hosting] cloud unreachable: {type(e).__name__}")
            n += 1
            if a.ticks and n >= a.ticks:
                return 0
            time.sleep(a.interval)


if __name__ == "__main__":
    raise SystemExit(main())
