# Screenshot & Visual Asset Capture Plan

Real Chrome browser screenshots have not been captured into `screenshots/` yet. Do **not** use mockups or fabricated images; capture the four required Chrome Web Store screenshots from a live Chrome session running **Letterboxd QuickAdd `1.0.0`** (`Load unpacked` from the repository root or extracted `dist/letterboxd-quickadd-1.0.0.zip`).

---

## Chrome Web Store Image Requirements

- **Format:** PNG or 24-bit JPEG (no alpha channel issues; PNG recommended).
- **Required dimensions:** **`1280x800`** or **`640x400`** pixels (16:10 aspect ratio).
- **Count:** Minimum 1 screenshot required for submission; recommended to upload all 4–5 captures below.
- **Tip for exact dimensions:** Open Chrome DevTools → toggle Device Toolbar (or resize the browser window / use DevTools responsive viewport set to `1280 x 800`) and take an exact viewport screenshot.

---

## Required Captures

| Order | Suggested Filename | Required Size | What to Capture |
|---|---|---|---|
| 1 | `google-knowledge-panel-card.png` | `1280x800` | Google Search for a movie (e.g., `Past Lives 2023`) showing the Knowledge Panel card placed cleanly below Ratings and above Release date / Director in the **`Add to Watchlist`** state. |
| 2 | `watchlist-added-confirmation.png` | `1280x800` | Immediately after clicking **Add to Watchlist**, showing the card updated to **`In Watchlist`** together with the verified confirmation toast notification. |
| 3 | `popup-connected.png` | `1280x800` (or cropped/framed `1280x800` / `640x400`) | Extension toolbar popup open over Chrome showing **Letterboxd session: `Connected`**, **Google integration: `Active`**, **Extension: `Enabled`**, and **`Open Profile`** with verified `@username`. |
| 4 | `extension-disabled-state.png` | `1280x800` | Extension toolbar popup with **Enable on Google Search** switched **OFF** (`Disabled` pill / `Paused` Google integration) alongside a Google Search movie page showing no card injected. |
| 5 *(optional)* | `low-confidence-confirmation.png` | `1280x800` | Movie Knowledge Panel with an ambiguous match showing **`Confirm: <Title> (<Year>)`** confirmation safeguard before adding. |

---

## Existing Extension Icons (`icons/`)

- `icons/icon16.png` — `16x16` RGBA PNG
- `icons/icon48.png` — `48x48` RGBA PNG
- `icons/icon128.png` — `128x128` RGBA PNG
