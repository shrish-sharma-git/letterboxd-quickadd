# Installation Guide

Follow these steps to install **Letterboxd QuickAdd** in Google Chrome using **Load unpacked**.

---

## 1. Download the Extension

### Option A — Download ZIP from GitHub (No terminal required)
1. Open https://github.com/shrish-sharma-git/letterboxd-quickadd in your browser.
2. Select the branch containing the latest release if applicable, click the green **Code** button, and choose **Download ZIP**.
3. Unzip the downloaded archive to a permanent folder on your computer (for example, `Documents/letterboxd-quickadd`). Do not delete this folder after loading it in Chrome, because unpacked extensions run directly from disk.

### Option B — Clone with Git
```bash
git clone https://github.com/shrish-sharma-git/letterboxd-quickadd.git
```

---

## 2. Load the Extension into Chrome

1. Open Google Chrome and go to:
   ```text
   chrome://extensions/
   ```
2. In the top-right corner of the Extensions page, turn **Developer mode** **ON**.
3. Click **Load unpacked** in the top-left toolbar.
4. Browse to and select the `letterboxd-quickadd` folder (the folder that contains [manifest.json](../manifest.json)).
5. Confirm **Letterboxd QuickAdd** (`0.1.0`) appears enabled with no errors.

---

## 3. Pin the Toolbar Popup (Optional)

1. Click the puzzle-piece **Extensions** icon in Chrome's top-right toolbar.
2. Click the pin icon next to **Letterboxd QuickAdd**.
3. Click the three-dot QuickAdd icon at any time to check your Letterboxd session status, open quick links, or pause QuickAdd on Google Search.

---

## 4. First-Time Setup & Verification

1. Sign in to https://letterboxd.com/ in Chrome and leave at least one Letterboxd tab open.
2. Search Google for a movie such as `Past Lives 2023`.
3. Confirm the **Letterboxd QuickAdd** card appears inside the right-hand Google Knowledge Panel below Ratings.
4. Click **Add to Watchlist** and verify the card switches to **In Watchlist** and shows a confirmation toast.

---

## 5. Updating or Reloading

After pulling newer files or editing code:
1. Return to `chrome://extensions/`.
2. Click the **Reload** icon on the **Letterboxd QuickAdd** card.
3. Refresh any open Google Search or Letterboxd tabs so updated content scripts attach cleanly.

---

## Running Local Automated Tests (Developers)

Requires Node.js with built-in `node --test`:

```bash
node --test tests/net-rules.test.mjs tests/letterboxd-client.test.mjs tests/letterboxd-bridge.test.mjs tests/phase3-content.test.mjs tests/popup.test.mjs
```
