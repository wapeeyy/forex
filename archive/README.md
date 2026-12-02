# archive/ — DO NOT DEPLOY

Kod lama yang disimpan untuk rujukan sahaja. **Jangan deploy, jangan import, jangan sambung ke Cloudflare / GitHub builds.**

| Folder | Apa | Status |
|---|---|---|
| `legacy-cloudflare-panel/` | Panel web lama (Cloudflare Worker `forex`), `/api/ea/sync`, BUY/SELL/CLOSE_ALL dari `/admin` | **DIMATIKAN**. Laluan dagangan dibuang (410). `wrangler.toml` dinamakan `wrangler.toml.DISABLED`; tiada `package.json` / skrip deploy. EA v1.6 tidak lagi ada kod panel web. |

Semua kawalan EA sekarang melalui APEX (`apex/`) + `ApexBridgeControl` + hook `ApexEaHook.mqh`.
CI (`apex-ci.yml → safety`) gagal jika laluan lama muncul semula di luar `archive/`, atau jika `wrangler.toml` / skrip deploy wujud.
