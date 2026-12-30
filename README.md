# Letterboxd QuickAdd (`v1.0.0`)

**Add movies directly to your Letterboxd watchlist from Google Search.**

Letterboxd QuickAdd is a lightweight Manifest V3 Chrome extension that detects movie Knowledge Panels on Google Search, resolves the corresponding film on Letterboxd, checks whether you have already watchlisted or watched it, and lets you add it to your watchlist without leaving your search tab.

> Letterboxd QuickAdd is an unofficial browser extension and is not affiliated with, endorsed by, or sponsored by Letterboxd or Google.

---

## Features

- **Google Movie Knowledge Panel Card:** Injects a compact Shadow DOM card inside Google's right-hand movie Knowledge Panel (placed below Ratings and above Release date / Director cards when present), adapting automatically to Google's light and dark themes.
- **TV Show & Non-Film Exclusion:** Filters out TV series, actors, books, music, video games, and unrelated Knowledge Panels.
- **4-Tier Film Resolution Waterfall:** Matches movies reliably using available identifiers in priority order: Letterboxd slug → IMDb ID → TMDB ID → Title + Year fallback (`autocompletefilm` and film search HTML).
- **Low-Confidence Safeguard:** Requires explicit user confirmation (`Confirm: Title (Year)`) when a match is ambiguous or has a year mismatch instead of silently adding the wrong movie.
- **Live Status & Duplicate Prevention:** Distinguishes `Add to Watchlist`, `In Watchlist`, `Watched`, `Sign in to Letterboxd`, `Verify on Letterboxd`, `Film not found`, and `Retry`, rechecking watchlist presence right before adding.
- **Authoritative Post-Add Verification:** Confirms the film actually appears in your watchlist after `PATCH /api/v0/me/watchlist/{lid}` before showing `In Watchlist` and a confirmation toast.
- **First-Party Session Bridge:** Uses your existing logged-in Chrome browser session via an open `letterboxd.com` tab—never asking for passwords and never storing cookies or CSRF tokens.
- **Chrome Toolbar Popup:** Displays verified session status, Google integration status, quick links (`Open Letterboxd`, `Open Watchlist`, and verified `Open Profile`), and an enable/disable toggle for Google Search.

---

## How It Works

1. When you search for a film on a supported Google Search page, `content/google-detector.js` extracts the movie title, release year, director, and any visible IMDb, TMDB, or Letterboxd links.
2. `background/letterboxd-client.js` resolves the canonical Letterboxd film page (`slug`, `productionUid`, and `lid`), caching public film identifiers briefly in session storage.
3. To verify watchlist/watched state and perform watchlist mutations using your genuine browser session, `background/letterboxd-bridge-client.js` routes `POST /ajax/letterboxd-metadata/` and `PATCH /api/v0/me/watchlist/{lid}` through `content/letterboxd-bridge.js` inside an open `https://letterboxd.com/*` tab.
4. If no usable Letterboxd tab is open (or a security check is needed), the card shows **Verify on Letterboxd** pointing directly to the resolved film page—never falling back to the Letterboxd homepage. Returning to the Google tab automatically rechecks the film's status.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the complete technical breakdown.

---

## Screenshots

Screenshots are tracked separately in [screenshots/README.md](screenshots/README.md) with suggested capture targets:

- Google Search Knowledge Panel card (`Add to Watchlist`)
- Verified `In Watchlist` state with toast notification
- Low-confidence match confirmation state
- Chrome toolbar popup (`Connected` and `No open tab` / disabled states)

---

## Installation (Chrome Load Unpacked)

QuickAdd is currently loaded manually as an unpacked Manifest V3 extension:

1. Download or clone this repository to your computer:
   ```bash
   git clone https://github.com/shrish-sharma-git/letterboxd-quickadd.git
   ```
2. Open Chrome and navigate to `chrome://extensions/`.
3. Turn on **Developer mode** using the toggle in the top-right corner.
4. Click **Load unpacked** and select the `letterboxd-quickadd` folder (the folder containing [manifest.json](manifest.json)).
5. *(Recommended)* Click the Extensions puzzle icon in Chrome's toolbar and pin **Letterboxd QuickAdd** for quick status checks and toggling.

Full step-by-step instructions for non-developers are in [docs/INSTALLATION.md](docs/INSTALLATION.md).

---

## Usage Guide

1. Sign in to [Letterboxd](https://letterboxd.com/) in Chrome and keep a Letterboxd tab open (or open one when prompted).
2. Search Google for a movie (for example, `Past Lives 2023` or `Dune 1984`).
3. Look for the **Letterboxd QuickAdd** card inside the right-hand Knowledge Panel:
   - **Add to Watchlist:** Click once to add the film and confirm persistence.
   - **Confirm: Title (Year):** Click to confirm an ambiguous match before adding.
   - **Verify on Letterboxd:** Opens the exact Letterboxd film page; once loaded and verified, switching back to your Google Search tab automatically refreshes the card to show `+ Add to Watchlist` (or `In Watchlist` / `Watched`).
   - **In Watchlist:** Film is already saved; clicking opens the film page on Letterboxd.
   - **Watched:** Film is already logged/watched; clicking adds it to your watchlist as well.

---

## Toolbar Popup

Clicking the **Letterboxd QuickAdd** toolbar icon opens [popup/popup.html](popup/popup.html):

- **Header:** Brand mark, extension name, version badge, and live `Enabled` / `Disabled` indicator.
- **Connection Status:** Shows whether an open `letterboxd.com` tab verified an authenticated session (`Connected`, `Signed out`, `Verify tab`, `Tab loading`, `No open tab`, or `Unverified`), along with Google integration status and a manual refresh button. The popup never displays `Connected` unless session verification explicitly succeeds.
- **Extension Controls:** Toggle **Enable on Google Search** on or off (`chrome.storage.sync`). Disabling pauses Google Search card injection immediately without affecting normal browsing on `letterboxd.com`.
- **Quick Links:** `Open Letterboxd`, `Open Watchlist` (uses your personal `/<username>/watchlist/` when verified, otherwise `https://letterboxd.com/watchlist/`), and `Open Profile` (shown only when your username is reliably verified from a signed-in tab).

---

## Requirements & Supported Environments

- **Browser:** Google Chrome (or Chromium browser supporting Manifest V3 and `chrome.storage.session`).
- **Google Search Domains:** `google.com`, `google.co.in`, `google.co.uk`, `google.ca`, `google.com.au`, `google.de`, `google.fr`, `google.co.jp`, `google.com.br`, `google.es`, and `google.it` (`/search*`).
- **Session:** Requires an active logged-in Letterboxd account in Chrome; watchlist status checks and mutations require an open usable `https://letterboxd.com/*` tab.

---

## Privacy & Security Summary

- **No password or credential storage:** Never prompts for, collects, or stores Letterboxd passwords, cookies, or CSRF tokens.
- **Minimal permissions:** Requests only `storage` and host access to `https://letterboxd.com/*` (Google Search access is scoped strictly to `/search*` content scripts).
- **Direct browser-to-Letterboxd requests:** Only contacts `https://letterboxd.com/*` directly from your browser; uses no third-party servers, paid APIs, or telemetry.

Read [docs/PRIVACY.md](docs/PRIVACY.md) for the exact breakdown of permissions, storage keys, and network behavior.

---

## Troubleshooting & FAQ

- **Why does the card say `Verify on Letterboxd`?**
  No ready, signed-in `https://letterboxd.com/*` tab was available to perform metadata verification (or Letterboxd requested a browser security check). Click **Verify on Letterboxd** to open the film page directly, let it load while signed in, then switch back to your Google Search tab—the button updates automatically.
- **Does the popup say `No open tab` even though I signed in earlier?**
  QuickAdd checks active `https://letterboxd.com/*` tabs on demand rather than keeping background credentials or polling continuously. Open any `letterboxd.com` tab and click the refresh icon in the popup.
- **Why did an ambiguous remake prompt `Confirm: ...`?**
  When title/year heuristics or mismatched metadata suggest multiple films, QuickAdd refuses to guess silently and requires explicit confirmation.
- **Does turning off QuickAdd affect `letterboxd.com`?**
  No. The `Enable on Google Search` toggle only pauses Google Search detection and card injection.

---

## Current Limitations

- Watchlist metadata checks and additions require at least one usable `https://letterboxd.com/*` tab in Chrome (there is no background service-worker POST fallback when Cloudflare or tab state prevents bridge access).
- Only English/standard Google Search Knowledge Panel structures (`#rhs`, `data-attrid`, Rotten Tomatoes/Metacritic/IMDb anchors) are targeted; heavily localized or non-standard Google layouts may fall back within the panel or fail to detect.
- Supported Google Search TLDs are currently limited to the 11 domains listed in [manifest.json](manifest.json).
- Screenshots are pending manual capture in [screenshots/](screenshots/README.md).
- Chrome Web Store submission (listing upload, screenshots, hosted Privacy Policy URL, and optional `LICENSE` selection) has not been published yet; see [RELEASE_NOTES.md](RELEASE_NOTES.md), [docs/CHROME_WEB_STORE_LISTING.md](docs/CHROME_WEB_STORE_LISTING.md), and [docs/CHROME_WEB_STORE_CHECKLIST.md](docs/CHROME_WEB_STORE_CHECKLIST.md).

---

## Roadmap

- Capture real `1280x800` / `640x400` Chrome screenshots into [screenshots/](screenshots/README.md).
- Publish hosted Privacy Policy URL and submit `1.0.0` package to the Chrome Web Store.
- Support user-selected Google regional domains or custom Watchlist actions (such as removing/logging) if needed later.

---

## Support

Enjoying QuickAdd? Support independent development and help keep this extension free:

- [Buy me a coffee](https://buymeacoffee.com/shrish0608)

---

## Branding & Repository Metadata (Maintainer Notes)

- **Visual identity:** Dark charcoal (`#14181c`–`#1d242b`) surfaces paired with `#00e054` green accents and an unofficial three-circle motif (`#ff8000`, `#00e054`, `#40bcf4`) shown in [icons/icon128.png](icons/icon128.png). It is inspired by film-diary aesthetics and avoids Letterboxd's official wordmark or implied affiliation.
- **Suggested GitHub description:** `Chrome Manifest V3 extension that adds movies directly to your Letterboxd watchlist from Google Search Knowledge Panels.`
- **Suggested GitHub topics:** `chrome-extension`, `manifest-v3`, `letterboxd`, `watchlist`, `google-search`, `javascript`, `vanilla-js`
