# Plan: SEO God Mode for Android, synced with the Chrome extension

Status: steps 1 to 4 and 6 built (2026-10-28): database, extension sync, the app, and the APK build. Step 5 (rating sites from the phone) is not started. Since 2026-10-29 (extension 1.15) devices pair with a sync code instead of an email sign-in.

## What you get

An Android app (APK) with the same black-and-white look as the extension:

- **Dashboard:** your businesses, clients and competitors, each with its latest Overall / SEO / AEO / GEO score, score chart and keyword positions.
- **Paste a link:** rate any website from the phone and see the scores, top fixes and fix prompt.
- **Compare:** a business next to its competitors, side by side, using the same data as You vs competitors in Track.
- **Quick add:** add a client, website or competitor from the phone (Android's Share menu works too: share a link from Chrome to the app).
- **Sync both ways:** add or remove a site, keyword or competitor on either device and it shows up on the other within seconds.

## What stays on the computer

- **Checking Google positions** started in the Chrome extension only; since app 2.x the Android app can do it too, in a browser window on the phone. It is automated searching, which Google's policies don't allow without permission; Search Console gives your own positions without it.
- **Hover cards on Google** are extension-only.

## How it fits together

```mermaid
flowchart LR
  A["Chrome extension<br/>scans sites, checks Google"] -->|"sends sites, scores, positions"| C[("Your private online copy")]
  B["Phone app<br/>dashboard, paste a link, quick add"] <-->|"reads and adds"| C
  B -->|"rate a website"| D["Small scanner online<br/>(Cloudflare, free)"]
  D -->|"scores"| C
```

## Pieces

1. **The online copy** (planned on Supabase, now on Cloudflare). Tables: sites (origin, name, role, competitor of, keywords), score points, keyword positions, keyword reports and latest scans. Each row belongs to one signed-in user, and the database only ever returns your own rows. Sign-in is an emailed link, so there is no password to remember.
2. **Extension sync (1.14).** A "Sync with phone" switch in Settings with a sign-in by email. When it's on, every change the extension saves is also sent online, and changes made on the phone are pulled in. Off by default; without it nothing leaves your computer, as now. The privacy page is updated to say what is sent.
3. **Phone app.** A web app built from the extension's own code (the same scoring rules, breakdown and fix prompts), packaged as an APK with Capacitor. It works offline with the last synced data.
4. **Scanner for the phone.** A phone app can't read other websites the way an extension can, so "rate this website" from the phone runs on a small Cloudflare Worker using the same scoring code. Free tier: 100,000 requests a day.
5. **Building the APK.** GitHub Actions builds the APK on every release and attaches it to the GitHub release, like the extension zip. No Android Studio needed on your computer. You install it by opening the file on the phone (allow "install unknown apps" for your browser once).

## Order of work

1. The sync server is set up (below).
2. Database tables and sign-in, with tests that one user can never see another's rows.
3. Sync in the extension, behind the off-by-default switch. Tested with two browser profiles.
4. Phone app screens, tested at phone size with made-up data.
5. Cloudflare scanner (needs a Cloudflare account; asked for at that step).
6. APK build in GitHub Actions, then install on your phone.

## Setting up the sync server

Sync runs on Cloudflare since app 2.21.0 (it was on Supabase before). Setup, limits and cost: [sync-server](../sync-server/README.md).

## Accounts and cost

| Account | Needed for | Cost |
|---|---|---|
| Cloudflare | Sync and sign-in | Free tier (100,000 requests a day, 5 GB of databases) |
| Google Play developer | Only if you want it in the Play Store | One-time $25. Not needed for the APK. |

## Never

- A Cloudflare API token never goes into the extension, the app, chat or the repo. The apps need no key: the server only answers requests that carry a sync code.
- No real client data in screenshots or tests.
