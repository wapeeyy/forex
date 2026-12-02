# Website Isyarat Gold (berbayar) + Panel Admin EA

Untuk EA **WallStreet Super Scalp v1.6** (MT5). EA berjalan pada akaun Vantage pemilik; pelanggan boleh guna broker IB (lalai XM).

| Alamat | Untuk |
|---|---|
| `/` | Pelanggan: daftar, langganan, isyarat langsung, statistik, notifikasi phone |
| `/admin` | Kau: kawal EA (BUY/SELL/tutup/jeda), sahkan IB, luluskan bayaran, tetapan harga |

```
MT5 + EA v1.6 ──(setiap 3 s: harga, status, isyarat + pelan SL/TP)──▶ Cloudflare Worker ──▶ app pelanggan (+ push)
              ◀──(arahan admin BUY/SELL/TUTUP)───────────────────────                    ◀── /admin
```

## Ciri
- **Isyarat pelanggan ikut EA**: Entry, SL (SL basket EA), TP1 = +20 pip (trailing rapat bermula), TP2 = 2×ATR M5.
  Website jejak setiap isyarat guna harga sebenar dari EA: running pip, peak, TP1 → trailing, TP2, SL, tutup ikut masa (2 jam).
- **Statistik automatik**: pip hari ini, win rate, BE/Trail/TP2, SL, carta 7 hari — dikira daripada isyarat sebenar.
- **Dua produk**: **Scalper** (isyarat EA, automatik) dan **Swing** (dimasukkan admin di `/admin → Isyarat`).
  Pelan: Scalper / Swing / Scalper + Swing — harga di `/admin → Tetapan`, diskaun IB (lalai 60%) untuk semua pelan.
- **Tutup awal**: `/admin → Isyarat → Tutup sekarang` (ambil untung / cut loss) — pelanggan terus dapat notifikasi.
- **Bunyi dalam app**: isyarat baru, TP1/ambil untung, TP2, cut loss (`src/snd/`). Reka bentuk minimal, font Inter (SIL OFL).
- **IB (lalai: XM, Partner Code GFKBM)**: pelanggan buka akaun melalui link IB → verify MyKad + deposit → hantar no. MT5 →
  kau semak dalam portal partner XM → tekan *Sahkan IB*. Broker, link & Partner Code boleh ditukar di *Tetapan*.
- **Bayaran manual**: pelanggan bayar (bank/DuitNow) + muat naik resit → kau tekan *Lulus* → akses 30 hari × bulan.
- **Notifikasi push** ke phone (Android & iPhone selepas *Add to Home Screen*): isyarat baru, TP1, TP2, SL.
- Anti-kongsi: maksimum 2 peranti setiap akaun, watermark nama + telefon pada kad isyarat.
- Pelanggan **tidak** boleh tekan BUY/SELL — butang dagangan hanya di `/admin`.

## Setup (sekali sahaja)

### 1. Deploy (Cloudflare, percuma untuk mula)
1. dash.cloudflare.com → **Workers & Pages → Create → Import a repository** → `wapeeyy/forex` → Deploy
2. **Settings → Variables and Secrets** → tambah *Secret*:
   - `PANEL_PASSWORD` – kata laluan `/admin`
   - `EA_KEY` – kunci rahsia panjang (sama dalam input EA `WebKey`)
3. Deploy semula. Alamat: `https://forex.<nama>.workers.dev` (boleh sambung domain sendiri di *Settings → Domains*)
4. Buka `/admin` → **Tetapan**: nama jenama, harga, diskaun IB, broker/link/Partner Code IB, maklumat bank/DuitNow, nombor WhatsApp.

### 2. MT5
1. **Tools → Options → Expert Advisors** → *Allow WebRequest* → tambah alamat website
2. Compile `WallStreet_SuperScalp_v1.6.mq5`, pasang pada XAUUSD, isi `WebURL` & `WebKey` (bahagian *15. Panel Web*)
3. MT5 mesti hidup 24/7 (VPS)

## Nota
- Plan percuma Cloudflare cukup untuk mula. Bila pelanggan ramai (> ~40 orang aktif notifikasi), naik ke **Workers Paid (USD 5/bulan)** supaya push dihantar lebih laju.
- Lupa kata laluan: pelanggan hubungi admin → `/admin → Pelanggan → Reset kata laluan`.
- Isyarat hanya keluar bila EA sendiri dibenarkan berdagang (dalam waktu dagangan, filter lulus, tiada kunci harian/mingguan).

## Pembangunan lokal
```
npm install
printf 'PANEL_PASSWORD=test\nEA_KEY=test\n' > .dev.vars
npx wrangler dev
```
