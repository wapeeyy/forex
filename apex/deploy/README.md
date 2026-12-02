# APEX — Go live (website) · Spaceship domain + VPS

Kit ini menjalankan **website + API** di satu VPS Linux: Caddy (HTTPS automatik) → web (Next.js) + api (FastAPI).
Database + login = **Supabase** (hosted, percuma untuk mula). Live trading kekal **OFF** (dipaksa `false` dan API enggan start jika `true`).
Pembayaran belum dibuka — harga hanya dipaparkan.

> **ForexVPS**: pelan ForexVPS biasanya **Windows Server** (untuk MT5). Kit ini perlukan **Linux (Ubuntu 22.04/24.04)**, minimum 2 GB RAM.
> Kalau VPS kau Windows → guna ia untuk **MT5 + EA + ApexBridgeControl** sahaja, dan ambil satu VPS Linux kecil untuk website.
> Kalau ForexVPS kau memang Ubuntu → terus ikut langkah di bawah.

Masa: ~45 minit. Kau perlu: akaun Supabase, akaun Cloudflare (untuk Turnstile sahaja), akses Spaceship, IP + password root VPS.

---

## 1. Supabase (10 min)
1. supabase.com → **New project** → region **Singapore** → simpan *Database password* di password manager.
2. **Project Settings → API**: salin **Project URL**, **anon/publishable key**, **service_role/secret key** (RAHSIA).
3. **Connect** (butang atas) → **Session pooler** → salin URI (`postgresql://postgres.xxxx:[PASSWORD]@...pooler.supabase.com:5432/postgres`), ganti `[PASSWORD]`.
4. **Authentication → Sign In / Providers → Email**: *Confirm email* ON. **Password**: min 12, huruf kecil + besar + nombor.
5. **Authentication → URL Configuration**: Site URL = `https://DOMAIN-KAU`; Redirect URLs tambah `https://DOMAIN-KAU/**`.
6. **Authentication → Emails → Templates**: tampal `supabase/local/templates/confirmation.html` (Confirm signup) dan `recovery.html` (Reset password).
7. **Authentication → SMTP**: sambung penghantar email sebenar (cth. Resend/Brevo, percuma). Tanpa ini Supabase hanya hantar beberapa email sejam.
8. **Authentication → Multi-Factor**: TOTP **enabled**.

## 2. Cloudflare Turnstile — CAPTCHA (3 min)
1. dash.cloudflare.com → **Turnstile → Add widget** → domain `DOMAIN-KAU` → mode *Managed*.
2. **Site key** → masuk `deploy/.env` (`TURNSTILE_SITE_KEY`).
3. **Secret key** → Supabase **Authentication → Attack Protection → CAPTCHA → Turnstile**. (Bukan ke `.env`.)
   Hidupkan kedua-duanya serentak; `https://DOMAIN-KAU/api/health` akan beri amaran jika tak sepadan.

## 3. Spaceship DNS (2 min)
Spaceship → **Domain Manager → DOMAIN → Advanced DNS** → tambah 3 rekod **A** (TTL 5 min) ke IP VPS Linux:

| Host | Value |
|---|---|
| `@` | IP VPS |
| `www` | IP VPS |
| `api` | IP VPS |

Buang rekod A/CNAME lama untuk `@`/`www` (parking). Tunggu 5–30 min.

## 4. VPS (15 min) — dalam SSH sebagai root
```bash
ssh root@IP-VPS
# Kod: (A) git — selepas branch di-push; guna GitHub fine-grained token (read-only, repo forex) sebagai password
git clone -b claude/modest-newton-1xpox9 https://github.com/wapeeyy/forex.git /opt/forex
#      (B) atau upload zip:  scp APEX.zip root@IP-VPS:/opt/  →  cd /opt && unzip APEX.zip -d forex
cd /opt/forex/apex
bash deploy/vps-setup.sh                 # Docker, firewall (22/80/443), swap, auto security updates
cp deploy/.env.example deploy/.env && nano deploy/.env     # isi domain, email, URL + 2 key Supabase, Turnstile site key
bash deploy/db.sh migrate                # tampal URI Session pooler bila diminta (tak disimpan)
bash deploy/deploy.sh                    # build + start; semak 3 URL di hujung = 200
```

## 5. Akaun owner + beta (5 min)
1. Buka `https://DOMAIN-KAU/register` → daftar email kau → klik link verify.
2. VPS: `bash deploy/db.sh owner email-kau@...`
3. Log masuk → `/admin` → imbas QR TOTP (**dua peranti**: telefon + password manager). Lihat `docs/MFA-RECOVERY.md`.
4. Tutup pendaftaran awam: `bash deploy/db.sh beta on` (pastikan `BETA_INVITE_ONLY=true` dalam `.env`).
5. Kod jemputan untuk tester: `bash deploy/db.sh invite 1 14` (1 guna, 14 hari). Kod dipapar sekali sahaja.

## 6. Padam panel lama Cloudflare (`forex` worker)
Ikut `docs/LEGACY-PANEL-SHUTDOWN.md` (A–E): Workers & Pages → `forex` → Settings → buang domain/route, matikan workers.dev → **Delete**.
Kemudian revoke WebKey lama dan putuskan GitHub integration jika ada.

## 7. MT5 (ForexVPS Windows) — DEMO sahaja
MT5 → Tools → Options → Expert Advisors → *Allow WebRequest* → tambah `https://api.DOMAIN-KAU`.
ApexBridgeControl `InpApiUrl = https://api.DOMAIN-KAU`, `InpAgentToken` dari `/app/accounts`. Ikut `docs/EA-DEMO-TEST-CHECKLIST.md`.
`InpEnableCommands` hanya untuk akaun demo. Live trading gate kekal **NOT READY**.

## Kemas kini / operasi
| Perkara | Arahan |
|---|---|
| Update kod | `cd /opt/forex && git pull && bash apex/deploy/deploy.sh` |
| Migration baru | `bash apex/deploy/db.sh status` → `migrate` |
| Log | `cd /opt/forex/apex/deploy && docker compose logs -f --tail=100 web api` |
| Restart | `docker compose restart` |
| Backup | Supabase → Database → Backups (free: harian 7 hari). Pro: PITR. |

## Yang masih OFF / perlu kau
- Live trading OFF · pembayaran tidak dibuka (harga dipapar sahaja) · halaman legal masih **DRAFT** (perlu semakan peguam sebelum caj wang).
- Sentry/Upstash pilihan (kosong = off; satu instance OK tanpa Upstash).
