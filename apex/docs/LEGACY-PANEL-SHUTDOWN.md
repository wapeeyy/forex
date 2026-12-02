# Shut down the legacy Cloudflare panel (`forex` worker) and revoke the old WebKey

The code is archived (`archive/legacy-cloudflare-panel/`, DO NOT DEPLOY). A copy may still be **live** on Cloudflare. While it is live,
anyone with the panel password could queue BUY / SELL / CLOSE_ALL for an EA that still has the old panel code.
Do these steps once, from a computer, logged in as the Cloudflare account owner.

## A. Find every old worker
1. Open https://dash.cloudflare.com and choose the account.
2. Left menu: **Compute (Workers) → Workers & Pages**.
3. Look for **`forex`**, plus any other worker or Pages project you made for the panel (for example `forex-panel`, or a custom name).
   Open each one and check the **Deployments** tab. If it shows a recent deployment, it is live.
4. Write down the URL (`https://forex.<subdomain>.workers.dev`) and any custom domain listed under **Settings → Domains & Routes**.

## B. Stop automatic redeploys from GitHub
5. In the worker: **Settings → Build** (Workers Builds). If a Git repository (`wapeeyy/forex`) is connected, click **Disconnect**.
   Otherwise the next push to `main` could rebuild it. The repo no longer has `wrangler.toml`, so a build would fail, but disconnect anyway.
6. GitHub → `wapeeyy/forex` → **Settings → Integrations → GitHub Apps**: if **Cloudflare Workers and Pages** has access only for this panel,
   remove access to this repository.

## C. Take it offline
7. In the worker: **Settings → Domains & Routes**. Remove the custom domain(s) and routes, and turn **workers.dev** OFF (Disable).
8. Then **Settings → (bottom) Delete** the worker. Type its name to confirm.
   Deleting also deletes its Durable Object data (customer list, signals). If you need that data, first open `/admin` once and
   export or screenshot what you need. The archived code cannot read it back.
9. Check it: open the old URL. It should show a Cloudflare error (no worker), not the panel.

## D. Revoke the old keys
10. If you deleted the worker, its secrets (`PANEL_PASSWORD`, `EA_KEY`) are gone with it. If you keep the worker for any reason,
    go to **Settings → Variables and Secrets**, delete `EA_KEY`, and set `PANEL_PASSWORD` to a new random value.
11. On every MT5 terminal: open the EA inputs. The new Paatik Apex EA v1.6 no longer has `WebURL` / `WebKey` / `UseWebPanel`.
    If an **old** `.ex5` (v1.5 / v1.6 before APEX) is still attached anywhere: remove it from the chart, delete that `.ex5` from
    `MQL5\Experts\`, and attach the new compiled EA.
12. MT5 → **Tools → Options → Expert Advisors → Allow WebRequest for listed URL**: delete the old `https://forex.<subdomain>.workers.dev`
    entry. Keep only the APEX API URL (and `https://api.telegram.org` if you use Telegram notifications).
13. If the old `EA_KEY` or panel password was used anywhere else (password manager, notes, other services), treat it as burned and do not reuse it.

## E. Record it
14. In `apex/docs/LAUNCH-READINESS.md`, tick "Cloudflare worker undeployed" and "WebKey revoked", with the date.
