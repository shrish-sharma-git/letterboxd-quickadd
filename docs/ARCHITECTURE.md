# Architecture Overview

**Letterboxd QuickAdd** is built as a modular Chrome **Manifest V3** extension with strict separation between Google Search UI injection, background film resolution, and first-party Letterboxd session operations.

---

## High-Level Components

```text
+-----------------------------------+       chrome.runtime.sendMessage        +------------------------------------+
|  Google Search Tab                |  <----------------------------------->  |  Background Service Worker         |
|  - content/google-detector.js     |     CHECK_MOVIE / ADD_TO_WATCHLIST      |  - background/service-worker.js    |
|  - content/ui-injector.js         |     OPEN_URL                            |  - background/letterboxd-client.js |
|  - content/content-main.js        |                                         |  - background/letterboxd-parsers.js|
+-----------------------------------+                                         |  - background/net-rules.js         |
                                                                              |  - background/letterboxd-bridge-   |
+-----------------------------------+       chrome.runtime.sendMessage        |    client.js                       |
|  Toolbar Popup                    |  <----------------------------------->  +------------------------------------+
|  - popup/popup.html               |     GET_POPUP_STATUS / SET_ENABLED                    ^
|  - popup/popup.js                 |     OPEN_URL                                          | chrome.tabs.sendMessage
+-----------------------------------+                                                       v
                                                                              +------------------------------------+
                                                                              |  Open letterboxd.com/* Tab         |
                                                                              |  - content/letterboxd-bridge.js    |
                                                                              |  (Same-origin metadata & PATCH)    |
                                                                              +------------------------------------+
```

---

## 1. Google Search Detection & Shadow DOM Card

### Detection (`content/google-detector.js`)
- Locates Google's right-hand Knowledge Panel (`#rhs .kp-wholepage`, `[data-attrid="title"]`, or `#rhs` headings).
- Filters out non-film Knowledge Panels using negative `data-attrid` prefixes (`kc:/tv/`, `kc:/people/`, `kc:/book/`, `kc:/music/`, `kc:/video_games/`, etc.) and subtitle keywords (`tv series`, `actor`, `novel`, etc.).
- Requires at least one positive film signal (`kc:/film/` attrid, film subtitle/runtime pattern, IMDb/TMDB/Letterboxd/RT/Metacritic film links, or Google's watchlist control).
- Extracts title, release year, director, and `letterboxdSlug` / `imdbId` / `tmdbId` identifiers, guarding organic search result anchor extraction with title-in-context matching.
- Computes a clean insertion anchor below the Ratings section (or above Release date / Director cards, with graceful panel fallbacks)—never injecting beside the movie title.

### Shadow DOM Card (`content/ui-injector.js`)
- Mounts a single `[data-lbqa-host]` container with an open Shadow DOM (`attachShadow({ mode: 'open' })`) to isolate CSS from Google Search.
- Detects Google light/dark theme (`getComputedStyle(document.body)` / `prefers-color-scheme`) and updates styling cleanly.
- Reuses its primary action button DOM element across transitions to preserve keyboard focus, CSS transitions, and `aria-busy` state, while honoring `prefers-reduced-motion`.
- Enforces low-confidence confirmation and displays auto-dismissing success/error toast notifications.

### Content Orchestrator (`content/content-main.js`)
- Reads `lbqa_enabled` from `chrome.storage.sync` (default `true`) and listens to `chrome.storage.onChanged` to pause/unmount or resume immediately.
- Watches dynamic Google SERP updates via `MutationObserver` (150 ms debounce) and deduplicates lookups by normalized panel `signature`.
- Listens to `visibilitychange` and `focus` so returning from a **Verify on Letterboxd** or **Sign in to Letterboxd** tab triggers `evaluatePage({ force: true })` automatically.

---

## 2. Background Service Worker & Film Resolution

### Typed Message Router (`background/service-worker.js`)
- `createMessageRouter` enforces trusted sender validation (`sender.id === chrome.runtime.id`, Google `/search` origin check for tab senders, and strict rejection of `GET_POPUP_STATUS` / `SET_ENABLED` from `sender.tab`).
- Enforces `lbqa_enabled` on `CHECK_MOVIE` and `ADD_TO_WATCHLIST`, returning `reason: 'extension_disabled'` when paused.
- Registers scoped session DNR rules (`background/net-rules.js`) on `onInstalled`, `onStartup`, and before message handling.

### 4-Tier Film Resolution (`background/letterboxd-client.js` + `letterboxd-parsers.js`)
- Resolves the canonical film in order:
  1. Direct Letterboxd slug (`https://letterboxd.com/film/<slug>/`)
  2. IMDb ID redirect (`https://letterboxd.com/imdb/<imdbId>/`)
  3. TMDB ID redirect (`https://letterboxd.com/tmdb/<tmdbId>/`)
  4. Title + Year fallback (`autocompletefilm` JSON + `/search/films/` HTML with `scoreAndSelectCandidate`)
- `parseFilmPageHtml` extracts canonical `slug`, `productionUid` (for metadata checks), `lid` (Letterboxd ID required for watchlist `PATCH`), `title`, and `year`, while filtering unrelated film carousels and distinguishing passive Cloudflare `jsd/main.js` scripts from genuine Cloudflare challenge interstitials.
- Flags remake/year ambiguity or missing-year candidates as `confidence: 'low'` so `STATUS.LOW_CONFIDENCE` prevents silent mis-additions.
- Caches only sanitized public film fields in `chrome.storage.session` for 6 hours (`CACHE.FILM_TTL_MS`).

---

## 3. First-Party Letterboxd Tab Bridge & Watchlist Persistence

Service-worker POST requests to Letterboxd can be blocked by Cloudflare bot/challenge protections or missing first-party page context. Instead, QuickAdd delegates **both** metadata checks and watchlist writes exclusively to an open `https://letterboxd.com/*` tab:

1. **Tab Selection (`background/letterboxd-bridge-client.js`):**
   Queries `https://letterboxd.com/*` tabs, orders them deterministically (preferring active window tabs, film/watchlist pages, most recently active), and sends `BRIDGE_PING`.
   - Distinguishes missing tabs (`no_letterboxd_tab`), still-loading tabs, Cloudflare challenge pages (`bridge_challenge_page`), signed-out pages (`bridge_logged_out`), and unreachable tabs (`bridge_unavailable`).
   - Never falls back to a service-worker POST; instead returns the resolved film URL so the UI presents **Verify on Letterboxd** (or **Sign in to Letterboxd**).
2. **Metadata Check (`BRIDGE_CHECK_METADATA`):**
   `content/letterboxd-bridge.js` performs same-origin `POST /ajax/letterboxd-metadata/` with `productionUid[]`, validates the JSON shape, extracts `isInWatchlist` / `isWatched`, and strips any ephemeral `csrf` field before replying to the background worker.
3. **Watchlist Mutation & Post-Add Verification (`BRIDGE_ADD_FILM`):**
   - Runs a fresh pre-check via `fetchMetadataInternal(productionUid)` to enforce duplicate protection (`alreadyInWatchlist: true` if already present) and obtain a fresh ephemeral CSRF token (`preMeta.ephemeralCsrf || extractCsrfFromDocument(doc)`).
   - Sends same-origin `PATCH /api/v0/me/watchlist/{lid}` with `X-CSRF-TOKEN` and JSON body `{ inWatchlist: true }`, checking for `200 OK` and `error !== true` / `result !== false`.
   - Executes an **authoritative post-add read** (`fetchMetadataInternal(productionUid)`) to verify `verifyMeta.isInWatchlist === true` before returning `verified: true` (`STATUS.ADDED`). If persistence is not confirmed, QuickAdd returns `STATUS.ERROR` (`Retry`) rather than optimistically showing `In Watchlist`.

---

## 4. Chrome Toolbar Popup

- Implemented in [popup/popup.html](../popup/popup.html), [popup/popup.css](../popup/popup.css), and [popup/popup.js](../popup/popup.js) using vanilla HTML, CSS, and JavaScript.
- Queries `MSG.GET_POPUP_STATUS` on open (and manual refresh) via the background worker (`getBridgeStatus()`), which uses `BRIDGE_PING` with `{ includeProfile: true }` to verify live session state and retrieve an authenticated username only when `loggedIn === true`.
- Updates `lbqa_enabled` via `MSG.SET_ENABLED` and opens `letterboxd.com` links safely via `MSG.OPEN_URL` (domain-restricted in `service-worker.js`).
