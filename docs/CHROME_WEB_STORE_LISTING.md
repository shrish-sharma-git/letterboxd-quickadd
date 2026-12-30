# Chrome Web Store Listing & Metadata

Copy-ready listing metadata for publishing **Letterboxd QuickAdd `1.0.0`** to the Chrome Web Store.

---

## Basic Listing Fields

- **Extension Name:** `Letterboxd QuickAdd`
- **Version:** `1.0.0`
- **Category Recommendation:** `Workflow & Planning` *(Productivity)* or `Entertainment` *(select `Productivity` / `Entertainment` depending on the active Chrome Web Store category picker)*
- **Language:** `English`
- **Short Description (`64` characters, Chrome Web Store limit `132`):**
  ```text
  Add movies directly to your Letterboxd watchlist from Google Search.
  ```

---

## Full Store Description

```text
Save movies from Google Search straight to your Letterboxd watchlist in one click.

Letterboxd QuickAdd integrates seamlessly into Google's movie Knowledge Panel so you can see whether a film is already in your watchlist or marked watched—and add it immediately without opening a separate search flow.

KEY FEATURES
• Native Google Knowledge Panel Card: Places a clean, compact dark card inside Google's right-hand movie panel (below Ratings, never cluttering the movie title) with light/dark theme support.
• Accurate Movie Matching: Uses a 4-tier film lookup waterfall (Letterboxd slug, IMDb ID, TMDB ID, and Title + Year fallback) to resolve the right film cleanly.
• Ambiguous Match Safeguard: Prompts for confirmation on remakes or uncertain matches before adding anything to your watchlist.
• Authoritative Persistence Check: Verifies that each film is genuinely saved in your watchlist after adding, prevents duplicate adds, and displays clear feedback.
• First-Party Browser Session: Uses your existing signed-in Letterboxd Chrome session through an open Letterboxd tab—zero password prompts and zero stored cookies or tokens.
• Toolbar Status & Controls: Check verified Letterboxd connection status, jump straight to Letterboxd, your watchlist, or your verified profile, and toggle Google Search integration on or off anytime.

HOW TO USE
1. Sign in to Letterboxd (https://letterboxd.com/) in Chrome and keep a Letterboxd tab open.
2. Search Google for any movie (for example, "Past Lives 2023").
3. Check the Letterboxd QuickAdd card in the right-hand Knowledge Panel and click "Add to Watchlist".
4. If prompted with "Verify on Letterboxd", click once to verify your Letterboxd tab session, then switch back to Google Search—your status updates automatically.

PRIVACY & SECURITY
• No passwords, cookies, or CSRF tokens are ever stored or transmitted to third parties.
• No developer backend, analytics, telemetry, or advertising.
• Only requests storage (for your enable/disable preference and temporary session-only film metadata lookups) and access to letterboxd.com plus Google Search result pages.

DISCLAIMER
Letterboxd QuickAdd is an unofficial browser extension and is not affiliated with, endorsed by, or sponsored by Letterboxd or Google.
```

---

## Search Keywords (Metadata & Tags)

- `letterboxd`
- `watchlist`
- `movies`
- `google search`
- `film tracker`
- `movie organizer`
- `cinema`

---

## Support & Policy Links

- **Official Website / Source Repository:** `https://github.com/shrish-sharma-git/letterboxd-quickadd`
- **Privacy Policy URL:** *(Host [docs/PRIVACY.md](PRIVACY.md) at a public URL—such as your GitHub repository raw/blob or GitHub Pages URL once `1.0.0` is pushed—before submitting in the CWS Privacy Practices tab. Do not use a placeholder URL.)*

---

## Store Visual Assets Checklist

- **Store Icon (`128x128`):** [icons/icon128.png](../icons/icon128.png) (already packaged)
- **Screenshots (`1280x800` or `640x400`):** Capture manually following [screenshots/README.md](../screenshots/README.md):
  1. `google-knowledge-panel-card.png`
  2. `watchlist-added-confirmation.png`
  3. `popup-connected.png`
  4. `extension-disabled-state.png`
- **Small Promo Tile (`440x280`, optional):** Recommended if desired for better Store discovery.
