# Release Notes — Letterboxd QuickAdd

## Version `0.1.0` (Release Candidate Audit Build)

**Letterboxd QuickAdd** is a Chrome Manifest V3 extension that lets you check whether a movie is in your Letterboxd watchlist or marked as watched directly from Google Search Knowledge Panels, and add it to your watchlist with one click.

> Unofficial community extension. Not affiliated with, endorsed by, or maintained by Letterboxd.

---

### Implemented Functionality & Major Features

- **Google Movie Knowledge Panel Detection**
  - Detects movie Knowledge Panels across 11 supported Google Search regional domains (`google.com`, `google.co.in`, `google.co.uk`, `google.ca`, `google.com.au`, `google.de`, `google.fr`, `google.co.jp`, `google.com.br`, `google.es`, `google.it`).
  - Extracts title, release year, director, and IMDb / TMDB / Letterboxd identifiers while filtering out TV shows, people, books, music, video games, and unrelated panels.
  - Handles dynamic Google SERP navigation via debounced `MutationObserver` and prevents duplicate card injection.
- **Native-Style Shadow DOM UI Card**
  - Injects an isolated dark-charcoal card (`data-lbqa-host`) below the Ratings section (with graceful fallbacks inside `#rhs`, never beside the movie title).
  - Supports Google light/dark themes, keyboard focus indicators, `aria-busy` loading states, reduced-motion preferences, and auto-dismissing status toasts.
  - Distinguishes explicit action states: `Checking Letterboxd...`, `Add to Watchlist`, `Adding...`, `In Watchlist`, `Watched`, `Sign in to Letterboxd`, `Verify on Letterboxd`, `Confirm: Title (Year)`, `Film not found`, and `Retry`.
- **Reliable Film Matching & Confirmation Safeguard**
  - 4-tier resolution waterfall: Letterboxd slug → IMDb ID → TMDB ID → Title + Year fallback (`autocompletefilm` + `/search/films/`).
  - Prompts for user confirmation (`STATUS.LOW_CONFIDENCE`) on ambiguous matches or year mismatches rather than silently adding the wrong film.
- **First-Party Session Bridge & Authoritative Persistence**
  - Executes live metadata verification (`POST /ajax/letterboxd-metadata/`) and watchlist additions (`PATCH /api/v0/me/watchlist/{lid}`) inside an open `https://letterboxd.com/*` tab using Chrome's existing browser session.
  - Pre-checks for duplicates before adding and runs an authoritative post-add verification read before confirming `In Watchlist`.
  - Automatically refreshes Google Search status when switching back from a **Verify on Letterboxd** or **Sign in to Letterboxd** tab.
  - Stores **zero** passwords, session cookies, or CSRF tokens.
- **Chrome Toolbar Popup**
  - Displays verified Letterboxd session state (`Connected`, `Signed out`, `Verify tab`, `Tab loading`, `No open tab`, or `Unverified`—never reporting `Connected` unless verified).
  - Provides `Open Letterboxd`, `Open Watchlist` (personal or generic fallback), and verified-only `Open Profile` links.
  - Persists the **Enable on Google Search** preference (`lbqa_enabled`) in `chrome.storage.sync` without affecting normal browsing on `letterboxd.com`.

---

### Known Limitations

- Requires at least one open, usable `https://letterboxd.com/*` tab in Chrome to verify watchlist status and execute watchlist mutations (there is no background POST fallback when no usable Letterboxd tab is present or when Cloudflare presents a security check).
- Google Knowledge Panel detection relies on Google's current DOM patterns (`#rhs`, `data-attrid`, film links); regional or A/B-tested layouts outside standard templates may miss detection or fall back within `#rhs`.
- Supported Google Search TLDs are fixed to the 11 origins declared in [manifest.json](manifest.json).
- Release audit flags `declarativeNetRequestWithHostAccess` as a legacy permission from Phase 1 that should be reviewed/removed before Chrome Web Store submission (see [docs/CHROME_WEB_STORE_CHECKLIST.md](docs/CHROME_WEB_STORE_CHECKLIST.md)).
- Store listing screenshots (`screenshots/*.png`), promotional tiles, a hosted Privacy Policy URL, and a repository `LICENSE` file have not yet been finalized.
