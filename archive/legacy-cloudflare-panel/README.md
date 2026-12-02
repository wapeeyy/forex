# ⛔ DO NOT DEPLOY — legacy Cloudflare web panel (archived 2026-12-02)

This was the old `forex` Cloudflare Worker that could send **BUY / SELL / CLOSE_ALL** to the EA through `POST /api/ea/sync`.
It is replaced by APEX. The trade routes are removed (`/api/ea/sync` and `/api/a/cmd` return 410), `addCmd()` refuses everything,
`wrangler.toml` is renamed to `wrangler.toml.DISABLED`, and the root `package.json` (with `wrangler deploy`) is deleted.

To take the live copy down and revoke the old key, follow `apex/docs/LEGACY-PANEL-SHUTDOWN.md`.
`README-old.md` is the original description, kept for history only.
