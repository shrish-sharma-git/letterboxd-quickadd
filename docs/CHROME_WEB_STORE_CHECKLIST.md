# Chrome Web Store Submission Checklist

Pre-submission audit and readiness checklist for **Letterboxd QuickAdd** (`manifest_version: 3`).

---

## 1. Version & Manifest Readiness

- [x] `manifest_version` is `3`.
- [x] Extension name (`Letterboxd QuickAdd`) and short description (`64` characters, max `132`) are set cleanly in [manifest.json](../manifest.json).
- [x] Icons present in exact PNG dimensions (`16x16`, `48x48`, `128x128`, non-interlaced RGBA).
- [x] MV3 service worker (`type: "module"`), `action.default_popup`, and `content_scripts` match real packaged files.
- [ ] **Decide release version before uploading:** [manifest.json](../manifest.json) currently declares `0.1.0`. Recommend bumping to **`1.0.0`** for the initial public Chrome Web Store launch (or keeping `0.1.0` if distributing as an unlisted beta test).

---

## 2. Permission Justifications & Policy Blockers

Inspect every permission declared in [manifest.json](../manifest.json) before submission (CWS rejects unused or overbroad permissions):

| Permission / Host | Purpose | Audit Status |
|---|---|---|
| `storage` | Persists `lbqa_enabled` in `chrome.storage.sync` and caches public film metadata (6h TTL) in `chrome.storage.session`. | Required & justified |
| `host_permissions: ["https://letterboxd.com/*"]` | Resolves Letterboxd film pages and routes metadata/watchlist operations via the open Letterboxd tab bridge. | Required & justified |
| `content_scripts` on `google.*/search*` (11 TLDs) | Detects Google movie Knowledge Panels and injects the Shadow DOM card. | Required & justified |
| `content_scripts` on `https://letterboxd.com/*` | Bridges metadata checks and `PATCH /api/v0/me/watchlist/{lid}` within the user's authenticated tab session. | Required & justified |
| `declarativeNetRequestWithHostAccess` | Originally registered two session rules in [background/net-rules.js](../background/net-rules.js) for service-worker POSTs (`Origin`/`Referer` rewriting). | **Audit action recommended:** Live metadata checks and watchlist mutations now run via `content/letterboxd-bridge.js` rather than service-worker POSTs. Either remove `declarativeNetRequestWithHostAccess` + `net-rules.js` calls prior to CWS review, or prepare a strict justification if retaining legacy fallback code. |

Additional CWS policy checks:
- **No remote code:** Zero `eval()`, `new Function()`, inline `<script>`, or external script/CSS fetches (`innerHTML` is never used).
- **Single purpose:** Focused strictly on adding searched movies from Google Search to a user's Letterboxd watchlist.
- **Branding / Trademark notice:** Clarify in the Store Listing that QuickAdd is an **unofficial community tool** and is not affiliated with or endorsed by Letterboxd or Google. Ensure promotional artwork avoids using Letterboxd's official wordmark.

---

## 3. Store Listing Copy

- **Title:** `Letterboxd QuickAdd`
- **Short Summary (`132` chars max):** `Add movies directly to your Letterboxd watchlist from Google Search.`
- **Category:** `Productivity` or `Entertainment` / `Fun` (select `Workflow & Planning` or `Entertainment` depending on CWS dashboard taxonomy).
- **Detailed Description Draft:**
  - Detect movie Knowledge Panels on Google Search and inject a clean, minimal QuickAdd card.
  - See immediately whether a film is already in your Letterboxd watchlist or marked watched.
  - Match films accurately using Letterboxd, IMDb, TMDB, and title/year signals, with confirmation prompts for ambiguous titles.
  - Save movies with one click using your existing logged-in Letterboxd browser session—with post-add verification and zero password/cookie storage.
  - Includes a compact toolbar popup to check connection status, open Letterboxd quick links, and toggle Google Search integration on or off.
- **Support / Homepage URL:** `https://github.com/shrish-sharma-git/letterboxd-quickadd`

---

## 4. Visual & Promotional Assets

- [x] `icons/icon16.png` (`16x16`), `icons/icon48.png` (`48x48`), `icons/icon128.png` (`128x128`).
- [ ] **Store screenshots (required, at least 1, up to 5):** Real `1280x800` or `640x400` PNG/JPEG captures matching [screenshots/README.md](../screenshots/README.md).
- [ ] **Small promo tile (`440x280` PNG/JPEG):** Optional for basic listing, recommended for Store visibility.
- [ ] **Marquee promo tile (`1400x560` PNG/JPEG):** Optional.

---

## 5. Privacy Disclosures (CWS Privacy Practices Tab)

- [ ] **Publish a hosted Privacy Policy URL:** Required on the CWS Developer Dashboard when requesting host permissions / website interaction. You can point to a stable public URL of [docs/PRIVACY.md](PRIVACY.md) once on the default branch.
- **Single Purpose Statement:** Lets users look up and save movies from Google Search Knowledge Panels into their Letterboxd watchlist.
- **Data Usage Certification:**
  - Declare website content/navigation interaction scoped strictly to supported Google Search result pages and `https://letterboxd.com/*`.
  - Confirm **no** sale of user data, **no** third-party transfers unrelated to the extension's single purpose, **no** personalized advertising, and **no** collection/storage of passwords, cookies, or credit/authentication secrets.

---

## 6. Developer Account & Submission Preparation

- [ ] Google Chrome Web Store Developer account registered and one-time registration fee paid.
- [ ] Two-step verification (2FA) enabled on the publishing Google account.
- [ ] Clear, reproducible **Review Testing Instructions** prepared for Google reviewers:
  1. Sign in to `https://letterboxd.com/` in Chrome and leave a Letterboxd tab open.
  2. Search Google for `Past Lives 2023`.
  3. Inspect the **Letterboxd QuickAdd** card below Ratings, click **Add to Watchlist**, and confirm it switches to **In Watchlist**.
  4. Click the toolbar icon to verify status, quick links, and the Google Search toggle.
- [ ] Final production ZIP tested cleanly by extracting and loading via `chrome://extensions/` → **Load unpacked** (verified with `dist/letterboxd-quickadd-0.1.0.zip`).
