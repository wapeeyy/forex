# Panel Forex

Website untuk EA **WallStreet Super Scalp v1.5** (MT5, Vantage):

- Status langsung: harga, trend M5/M15/H1, equity, P/L hari ini, kitaran
- Alert isyarat BUY/SELL (bunyi + getar + notifikasi browser) dengan Entri / TP / SL basket
- Butang **BUY / SELL / Tutup basket / Tutup semua / Jeda auto-entri**
- Semua trade dibuka oleh **EA sendiri** (lot, SL, layer, trailing ikut tetapan risiko EA)

```
MT5 + EA v1.5  ──(setiap 3 s: status, isyarat)──▶  Cloudflare Worker  ◀──  Phone / browser (login)
               ◀──(arahan BUY/SELL/TUTUP)───────                         ──▶ tekan BUY/SELL
```

Kod EA **tidak** disimpan dalam repo ini (repo public).

## Setup (sekali sahaja)

### 1. Deploy website (percuma, Cloudflare)
1. Daftar / login di dash.cloudflare.com
2. **Workers & Pages → Create → Import a repository** → pilih `wapeeyy/forex`, branch `main`
3. Biarkan tetapan build lalai (deploy command `npx wrangler deploy`) → **Deploy**
4. Selepas siap: **Settings → Variables and Secrets → Add** (jenis *Secret*):
   - `PANEL_PASSWORD`: kata laluan untuk login website
   - `EA_KEY`: kunci rahsia panjang (contoh 30+ huruf/nombor rawak). Kunci yang sama dimasukkan dalam EA.
5. Deploy semula (Deployments → Retry / atau push apa-apa commit)
6. Alamat website: `https://forex-panel.<nama-anda>.workers.dev`

### 2. MT5
1. **Tools → Options → Expert Advisors** → tanda *Allow WebRequest for listed URL* → tambah alamat website di atas
   (dan `https://api.telegram.org` jika guna Telegram)
2. Compile `WallStreet_SuperScalp_v1.5.mq5` dalam MetaEditor
3. Pasang EA pada chart XAUUSD → tab Inputs, bahagian **15. Panel Web**:
   - `WebURL` = alamat website (tanpa `/` di hujung)
   - `WebKey` = sama dengan `EA_KEY`
4. Dashboard EA di chart akan tunjuk `WEB OK` bila bersambung

### 3. Phone
Buka alamat website → login. iPhone: Share → **Add to Home Screen** supaya jadi macam app.

## Nota penting
- MT5 mesti hidup 24/7 (VPS) - jika MT5 tutup, website tunjuk **EA OFFLINE** dan butang dimatikan.
- Arahan yang EA tak ambil dalam 60 saat akan tamat (tak akan buka trade lewat).
- BUY/SELL dari web ditolak jika: basket sudah terbuka, had harian/mingguan dicapai, waktu rollover, spread terlalu besar.
- Filter lain (berita, ADX, ATR) tidak menyekat entri manual, tetapi diberi amaran dalam keputusan arahan.
- **Jeda auto-entri**: EA berhenti buka entri sendiri; basket sedia ada masih diurus; BUY/SELL dari web masih boleh.
- Notifikasi browser hanya keluar bila halaman terbuka. Telegram EA kekal untuk alert bila phone dikunci.
- Uji dengan **akaun demo** dahulu.

## Pembangunan lokal
```
npm install
printf 'PANEL_PASSWORD=test\nEA_KEY=test\n' > .dev.vars
npx wrangler dev
```
