# ea/ — EA strategi

| Fail | Status |
|---|---|
| `WallStreet_SuperScalp_v1.6.mq5` | Paatik Apex EA v1.6 — hook APEX dipasang (patch 0001+0002), panel web lama dibuang |
| `templates/ApexEA_Template.mq5` | **Satu-satunya titik mula EA baru** — baca `templates/README.md` |
| `patches/` | Rekod patch (0001, 0002 di-apply; 0003 lesen = menunggu kelulusan) |

Semua EA dikawal APEX (PAUSE / SAFE_STOP / RESUME, fail-safe, ack). CI gagal jika EA tanpa hook / entri tanpa gate ditambah.
