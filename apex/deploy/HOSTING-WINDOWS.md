# Host on APEX — penyediaan VPS Windows (worker)

Pelanggan tak perlu VPS: MT5 + EA mereka berjalan di VPS ini. Kod: `services/agent/apex_agent/hosting.py`.
Status: web, API, database dan aliran penuh **diuji dengan pemacu simulasi**. Pemacu Windows (`WindowsHostingDriver`) **BELUM DIUJI** pada MT5 sebenar. Pilot pertama: akaun Cent owner.

## Keselamatan password (ringkas)
- Browser pelanggan mengunci password dengan **kunci awam** VPS ini (RSA-OAEP SHA-256). Website/API/database hanya simpan kod berkunci.
- **Kunci peribadi** dibuat di VPS ini, disimpan dengan Windows DPAPI (`C:\apex\worker_key.bin`), tidak pernah keluar.
- Selepas login (berjaya/gagal), kod berkunci dipadam dari database. Fail login sementara MT5 dipadam 5 saat selepas MT5 dibuka.
- VPS ini memegang login MT5 pelanggan → kunci rapat: password Windows kuat, RDP hanya dari IP kau jika boleh, jangan pasang perisian lain.

## 1. Daftar worker (sekali)
1. Login APEX sebagai owner → `/admin/workers` → **Register worker**: nama `vps-fx-01`, Type **Windows VPS**, capacity ikut RAM (Core ≈ 3).
2. Salin token `apxw_...` (dipapar sekali).
3. Di VPS: Start → "Edit environment variables for your account" → New: `APEX_WORKER_TOKEN` = token tadi.

## 2. Template MT5 per broker (sekali per broker, ~10 min setiap satu)
Untuk setiap broker (`VANTAGE`, `XM`, kemudian lain-lain):
1. Pasang MT5 dari laman broker tu ke folder `C:\apex\templates\VANTAGE\` (atau `XM`), pilih **portable**: jalankan sekali `terminal64.exe /portable`.
2. Salin `ApexBridgeControl.ex5` + `WallStreet_SuperScalp_v1.6.ex5` ke `MQL5\Experts\APEX\` dalam folder template.
3. Tools → Options → Expert Advisors: **Allow algorithmic trading**, **Allow WebRequest** → `https://api.apextrading.my`.
4. Buka 2 chart (contoh XAUUSD M5):
   - Chart 1: **ApexBridgeControl** — `InpApiUrl=https://api.apextrading.my`, `InpAgentToken=__APEX_TOKEN__` (tulis betul-betul begini), `InpEnableCommands=true`, `InpChartSymbols=XAUUSD,EURUSD`.
   - Chart 2: **EA APEX v1.6** — `InpApexControl=true`, setting strategi lalai.
5. File → Profiles → **Save As** → nama `APEX`. Tutup MT5 **tanpa login mana-mana akaun** (File → Login: jangan simpan akaun).
6. Pastikan `C:\apex\templates\VANTAGE\terminal64.exe` wujud.

## 3. Pasang agent hosting
```powershell
cd C:\apex\forex\apex\services\agent
py -3.13 -m venv .venv
.venv\Scripts\pip install -r requirements.txt
$env:APEX_ALLOW_REAL_TERMINALS="1"
.venv\Scripts\python -m apex_agent.hosting --url https://api.apextrading.my
```
Jadikan servis (NSSM) dengan env `APEX_WORKER_TOKEN` dan `APEX_ALLOW_REAL_TERMINALS=1`, supaya hidup semula bila VPS restart.

## 4. Pilot (akaun Cent owner)
1. APEX → Accounts → akaun Cent → **Host my MT5 on APEX** → broker Vantage, server `VantageMarkets-Live 11`, password trading.
2. Status: *Starting* → **Running on APEX** (≈ 1–2 min). Folder `C:\apex\terminals\acc-...\` muncul.
3. Dashboard tunjuk baki; uji PAUSE / RESUME.
4. **Stop hosting** → terminal ditutup, folder dipadam.

## Status & ralat
| Status | Maksud |
|---|---|
| LOGIN_FAILED | Broker tolak login (password/server salah) — pelanggan cuba lagi |
| BROKER_UNSUPPORTED | Tiada template untuk broker/server → admin buat langkah 2 untuk broker itu |
| FAILED `login_timeout` | MT5 tidak lapor login dalam 90 s — semak VPS / log `C:\apex\terminals\<ref>\logs` |

## Perkara untuk disahkan pada pilot (belum diuji)
- Kunci `.ini` MT5 (`[Common] Login/Password/Server`, `[Charts] ProfileLast=APEX`) diterima oleh build MT5 semasa.
- Teks journal login: `'<login>': authorized on <server>` / `authorization ... failed`.
- Fail `.chr` dalam profil `APEX` mengandungi `__APEX_TOKEN__` (UTF-16) dan diganti dengan token sebenar.
