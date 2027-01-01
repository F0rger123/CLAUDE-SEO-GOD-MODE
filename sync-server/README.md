# Sync server

Keeps a phone and a computer in step. It is a small Cloudflare Worker (`src/index.js`) over a D1 database (`migrations/`). The extension, the Android app and Autopilot all reach it through `extension/lib/cloud.js`.

```mermaid
flowchart LR
  A["Your computer"] <-->|"changes, every couple of minutes"| S["Sync server"]
  B["Your phone"] <-->|"changes, while the app is open"| S
  S --> D[("Saved copy, filed under<br/>your secret sync code")]
```

- **What it can read:** tracked sites and their saved results. It never gets a password, and it keeps only a hash of the sync code. An account holds the code locked with a key made from the password on the device.
- **Limits:** 500 sites, 5,000 saved items and 25 MB per code. Copies nobody has used for 180 days are deleted.
- **Cost:** made for Cloudflare's free plan: 100,000 requests a day, shared by every Worker in the account, and 100,000 rows written a day. When a daily limit is reached, devices say "Sync is paused" and carry on the next day (midnight UTC).

## Run your own

1. `npx wrangler login`, then in this folder `npx wrangler d1 create seo-god-mode-sync`. Put the id it prints in `wrangler.jsonc`.
2. `npx wrangler d1 migrations apply seo-god-mode-sync --remote`
3. `npx wrangler deploy`, and put the address it prints in `SYNC_URL` in `extension/lib/cloud.js`. Change `HOME` there too, so devices send their sites to the new database once.

Test without touching the live server: `node extension/tests/syncserver.test.mjs`.
