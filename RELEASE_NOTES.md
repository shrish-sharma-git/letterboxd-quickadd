# Release Notes — Letterboxd QuickAdd

## Version `1.0.0` (First Public Chrome Web Store Release Candidate)

**Letterboxd QuickAdd** is a lightweight Chrome Manifest V3 extension that lets you check whether a movie is in your Letterboxd watchlist or marked as watched directly from Google Search Knowledge Panels, and add it to your watchlist with one click.

> Letterboxd QuickAdd is an unofficial browser extension and is not affiliated with, endorsed by, or sponsored by Letterboxd or Google.

---

### Highlights & Features

- **Google Movie Knowledge Panel Detection**
  - Detects movie Knowledge Panels across 11 supported Google Search regional domains (`google.com`, `google.co.in`, `google.co.uk`, `google.ca`, `google.com.au`, `google.de`, `google.fr`, `google.co.jp`, `google.com.br`, `google.es`, `google.it`).
  - Extracts title, release year, director, and IMDb / TMDB / Letterboxd identifiers while excluding TV shows, people, books, music, video games, and unrelated Knowledge Panels.
  - Tracks dynamic Google SERP updates via debounced `MutationObserver` and prevents duplicate card injection.
- **Native-Style Shadow DOM UI Card**
  - Injects a compact, style-isolated dark charcoal card below the Ratings section (with graceful fallbacks inside `#rhs`, never beside the movie title).
  - Adapts to Google light/dark themes and honors keyboard focus indicators, `aria-busy` state, and reduced-motion preferences.
  - Renders clear states (`Checking Letterboxd...`, `Add to Watchlist`, `Adding...`, `In Watchlist`, `Watched`, `Sign in to Letterboxd`, `Verify on Letterboxd`, `Confirm: Title (Year)`, `Film not found`, and `Retry`) with auto-dismissing status toasts.
- **4-Tier Film Resolution & Confirmation Safeguard**
  - Matches movies using Letterboxd slug → IMDb ID → TMDB ID → Title + Year fallback (`autocompletefilm` + `/search/films/`).
  - Prompts for explicit user confirmation (`Confirm: Title (Year)`) when matches are ambiguous or years diverge.
- **First-Party Session Bridge & Verified Watchlist Persistence**
  - Performs live metadata checks (`POST /ajax/letterboxd-metadata/`) and watchlist additions (`PATCH /api/v0/me/watchlist/{lid}`) exclusively inside an open `https://letterboxd.com/*` tab using Chrome's existing authenticated session.
  - Enforces pre-add duplicate checks and authoritative post-add persistence verification before reporting `In Watchlist`.
  - Automatically rechecks status when returning from a **Verify on Letterboxd** or **Sign in to Letterboxd** tab.
- **Minimal Permissions & Chrome Toolbar Popup**
  - Requests only `storage`, host access to `https://letterboxd.com/*`, and narrowly scoped `/search*` / `letterboxd.com/*` content scripts (legacy `declarativeNetRequestWithHostAccess` permission and `background/net-rules.js` were removed).
  - Toolbar popup shows verified Letterboxd session state (`Connected`, `Signed out`, `Verify tab`, `Tab loading`, `No open tab`, or `Unverified`), quick links (`Open Letterboxd`, `Open Watchlist`, verified-only `Open Profile`), and the persistent **Enable on Google Search** switch.

---

### Known Limitations

- Live watchlist status checks and watchlist additions require at least one open, usable `https://letterboxd.com/*` tab in Chrome (there is no background POST fallback when no usable Letterboxd tab exists or when Cloudflare requires browser verification).
- Google Search detection relies on standard Knowledge Panel DOM attributes (`#rhs`, `data-attrid`, film anchors); unusual or heavily localized layouts may fall back within `#rhs` or fail to detect.
- Supported Google Search TLDs are limited to the 11 domains declared in [manifest.json](manifest.json).
- Store listing screenshots (`1280x800` / `640x400`), a hosted Privacy Policy URL, and an explicit repository `LICENSE` remain manual pre-submission steps tracked in [docs/CHROME_WEB_STORE_CHECKLIST.md](docs/CHROME_WEB_STORE_CHECKLIST.md).
