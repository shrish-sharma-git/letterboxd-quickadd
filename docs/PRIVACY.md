# Privacy Policy — Letterboxd QuickAdd

**Extension:** Letterboxd QuickAdd (`1.0.0`)

**Source Repository:** https://github.com/shrish-sharma-git/letterboxd-quickadd

> Letterboxd QuickAdd is an unofficial browser extension and is not affiliated with, endorsed by, or sponsored by Letterboxd or Google.

---

## 1. Overview & Privacy Commitments

Letterboxd QuickAdd runs entirely within your Chrome browser and communicates only with `https://letterboxd.com/*` when looking up or updating your watchlist for a movie you search on Google.

Confirmed directly against the extension source code:
- **No passwords or credentials collected:** The extension never asks for, reads, transmits to third parties, or stores your Letterboxd email address or password.
- **No persistent storage of cookies or CSRF tokens:** Session cookies remain managed exclusively by Chrome, and ephemeral Letterboxd CSRF tokens remain strictly in local function memory inside the open Letterboxd tab bridge during a watchlist update.
- **No analytics, advertising, tracking, or third-party backend:** QuickAdd operates no developer server, includes no analytics SDKs, displays no ads, and sends zero usage telemetry.

---

## 2. How Your Existing Letterboxd Session Is Used

- **Watchlist status & additions:** Live watchlist checks (`POST /ajax/letterboxd-metadata/`) and watchlist additions (`PATCH /api/v0/me/watchlist/{lid}`) execute **inside an open `https://letterboxd.com/*` tab** via [content/letterboxd-bridge.js](../content/letterboxd-bridge.js) using same-origin `fetch(..., { credentials: 'same-origin' })` with Chrome's existing browser session.
- **Username lookup for popup quick links:** When you open the toolbar popup, `BRIDGE_PING` (`includeProfile: true`) reads the signed-in Letterboxd handle from the open Letterboxd page solely to populate **Open Watchlist** (`https://letterboxd.com/<username>/watchlist/`) and **Open Profile** in the popup UI. Content scripts running on Google Search are blocked by [background/service-worker.js](../background/service-worker.js) from calling popup status or settings handlers (`GET_POPUP_STATUS`, `SET_ENABLED`).

---

## 3. Data Flow & External Requests

When a movie Knowledge Panel is detected on a supported Google Search page (and the extension is enabled), Chrome sends direct requests **only to `https://letterboxd.com/*`**:

- **Public film resolution (`GET` from the background service worker):**
  - `https://letterboxd.com/film/<slug>/`
  - `https://letterboxd.com/imdb/<imdbId>/`
  - `https://letterboxd.com/tmdb/<tmdbId>/`
  - `https://letterboxd.com/s/autocompletefilm?q=<title>`
  - `https://letterboxd.com/search/films/<title+year>/`
- **Watchlist status & persistence (`POST` / `PATCH` from an open `https://letterboxd.com/*` tab):**
  - `https://letterboxd.com/ajax/letterboxd-metadata/`
  - `https://letterboxd.com/api/v0/me/watchlist/<lid>`

Only the detected movie title, release year, and public film identifiers (IMDb ID, TMDB ID, or Letterboxd slug/UID) extracted from the Google Search Knowledge Panel are used to resolve the movie on Letterboxd. Other Google Search queries or non-film pages are ignored.

---

## 4. What Is Stored Locally

Only two categories of non-sensitive data are written via Chrome extension storage APIs:

| Storage API | Key | Contents | Purpose |
|---|---|---|---|
| `chrome.storage.sync` | `lbqa_enabled` | Boolean (`true` / `false`) | Stores your **Enable on Google Search** toggle preference across sessions. |
| `chrome.storage.session` | `lbqa_film_*` | Ephemeral public film fields (`slug`, `productionUid`, `lid`, `title`, `year`, `url`, `cachedAt`, 6h TTL) | Avoids repeating film lookup GET requests while navigating Search results in the same browser session. |

`sanitizeFilmForCache` in [background/letterboxd-client.js](../background/letterboxd-client.js) explicitly strips everything except public film fields. Cookies, passwords, usernames, CSRF tokens, and watch history are never written to Chrome extension storage or disk.

---

## 5. Extension Permissions Declared in [manifest.json](../manifest.json)

- **`storage`:** Stores the `lbqa_enabled` preference (`chrome.storage.sync`) and ephemeral 6-hour public film lookups (`chrome.storage.session`).
- **`host_permissions` (`https://letterboxd.com/*`):** Enables film-page resolution GET requests and tab messaging (`chrome.tabs.query` / `sendMessage`) to open `https://letterboxd.com/*` tabs.
- **Google Search content scripts:** Scoped strictly to `/search*` across the 11 Google regional domains listed in [manifest.json](../manifest.json) (never `<all_urls>`, never other Google apps).
- **Letterboxd bridge content script:** Scoped solely to `https://letterboxd.com/*` as a passive message handler without altering Letterboxd page content.

---

## 6. Challenge & Authentication Boundaries

Letterboxd QuickAdd never bypasses authentication checks, CSRF protections, or Cloudflare security challenges. If an open Letterboxd tab is signed out or presents a verification check, QuickAdd pauses automated actions and prompts you to **Sign in to Letterboxd** or **Verify on Letterboxd** directly in your browser.
