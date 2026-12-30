# Privacy & Security Policy

**Letterboxd QuickAdd** is designed around Chrome's existing browser session with no backend server, no account creation, and no credential storage.

---

## 1. How Your Letterboxd Session Is Used

- QuickAdd never asks for, reads, or stores your Letterboxd password.
- Watchlist status lookups (`POST /ajax/letterboxd-metadata/`) and watchlist additions (`PATCH /api/v0/me/watchlist/{lid}`) execute **inside an open `https://letterboxd.com/*` tab** via [content/letterboxd-bridge.js](../content/letterboxd-bridge.js) using standard same-origin `fetch(..., { credentials: 'include' })`.
- Your browser automatically sends your existing `letterboxd.com` session cookies only to `letterboxd.com`.
- Ephemeral CSRF tokens (`__csrf` / metadata JSON `csrf`) are read locally inside the Letterboxd page bridge solely for the duration of an active watchlist addition and are **never** stored, logged in production (`DEBUG = false`), or returned to Google Search tabs.
- When `BRIDGE_PING` is sent by the toolbar popup (`includeProfile: true`), the bridge reads your signed-in Letterboxd username (`detectPageUsername`) only to build the toolbar popup's **Open Watchlist** and **Open Profile** links. Google Search content scripts are explicitly blocked by [background/service-worker.js](../background/service-worker.js) from calling popup-only status endpoints (`GET_POPUP_STATUS` and `SET_ENABLED`).

---

## 2. What Network Requests Are Made

QuickAdd does **not** operate any developer server, analytics endpoint, telemetry service, or third-party API. However, it **does** send requests directly from your Chrome browser to `https://letterboxd.com/*` when resolving a detected movie:

- **Film resolution requests** (`GET` from the background service worker with `credentials: 'include'`):
  - `https://letterboxd.com/film/<slug>/`
  - `https://letterboxd.com/imdb/<imdbId>/`
  - `https://letterboxd.com/tmdb/<tmdbId>/`
  - `https://letterboxd.com/s/autocompletefilm?q=<title>`
  - `https://letterboxd.com/search/films/<title+year>/`
- **Watchlist status & mutation requests** (`POST` / `PATCH` from an open `letterboxd.com` tab):
  - `https://letterboxd.com/ajax/letterboxd-metadata/`
  - `https://letterboxd.com/api/v0/me/watchlist/<lid>`

No Google Search page content is sent to any third party other than the detected movie's title, year, and public film IDs sent directly to `letterboxd.com` to look up the film.

---

## 3. What Data Is Stored Locally

All storage is managed via Chrome's built-in extension storage APIs:

| Storage area | Key pattern | Purpose | Sensitive data stored? |
|---|---|---|---|
| `chrome.storage.sync` | `lbqa_enabled` | Stores user preference (`true` / `false`) for the **Enable on Google Search** popup toggle. | None |
| `chrome.storage.session` | `lbqa_film_*` | Ephemeral in-session cache (6-hour TTL) of public film resolution metadata (`slug`, `productionUid`, `lid`, `title`, `year`, `url`, `cachedAt`). | None (`sanitizeFilmForCache` explicitly strips everything except public film fields) |

Cookies, passwords, usernames, and CSRF tokens are **never** written to `chrome.storage.sync`, `chrome.storage.local`, or `chrome.storage.session`.

---

## 4. Extension Permissions Explained

Declared in [manifest.json](../manifest.json):

- **`storage`:** Stores the `lbqa_enabled` extension toggle in `chrome.storage.sync` and temporary resolved-film lookups in `chrome.storage.session`.
- **`declarativeNetRequestWithHostAccess` + host permission `https://letterboxd.com/*`:**
  - Allows the background service worker to query open `https://letterboxd.com/*` tabs, communicate with the first-party bridge script, and resolve Letterboxd film pages.
  - Allows [background/net-rules.js](../background/net-rules.js) to register two ephemeral, tightly scoped session DNR rules (`updateSessionRules`) restricted to `initiatorDomains: [chrome.runtime.id]`, `requestDomains: ['letterboxd.com']`, `requestMethods: ['post']`, and `resourceTypes: ['xmlhttprequest']` on the metadata and add-films URLs without stripping response security headers or cookies.
- **Content script hosts:**
  - Google Search content scripts run **only** on `https://www.google.*/search*` across the 11 Google domains listed in [manifest.json](../manifest.json). Chrome does not grant `tabs` permission across arbitrary websites.
  - The Letterboxd bridge content script (`content/letterboxd-bridge.js`) runs on `https://letterboxd.com/*` strictly as a message listener and never alters Letterboxd page DOM.

---

## 5. Challenge & Authentication Boundaries

QuickAdd never bypasses Letterboxd login checks, Cloudflare challenges, or duplicate-add safeguards. If an active security check (`cf-mitigated`, Turnstile/managed challenge markers, etc.) or signed-out state is encountered, QuickAdd stops the automated step and prompts you to **Verify on Letterboxd** or **Sign in to Letterboxd** directly in your own browser tab.
