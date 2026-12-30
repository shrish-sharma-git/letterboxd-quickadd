/**
 * MV3 background service worker for Letterboxd QuickAdd.
 * Handles lifecycle setup, scoped DNR rule registration, and typed message routing.
 */

import '../shared/constants.js';
import { ensureSessionNetRules, getNetRulesStatus } from './net-rules.js';
import { checkMovieStatus, addFilmToWatchlist } from './letterboxd-client.js';

const { MSG, URLS } = globalThis.LBQA;

/**
 * Validate that a message sender belongs to this extension.
 * Rejects messages from external extensions or non-allowed web origins.
 */
function isTrustedSender(sender) {
  if (!sender || sender.id !== chrome.runtime.id) {
    return false;
  }
  // Allow extension contexts (popup/service worker) or Google Search content scripts.
  if (!sender.tab) {
    return true;
  }
  try {
    const url = new URL(sender.url || sender.tab.url || '');
    return url.protocol === 'https:' && /^www\.google\./.test(url.hostname) && url.pathname.startsWith('/search');
  } catch {
    return false;
  }
}

/**
 * Validate URLs before opening tabs so only HTTPS Letterboxd URLs are ever opened.
 */
function isAllowedExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.origin === URLS.ORIGIN;
  } catch {
    return false;
  }
}

async function handleMessage(message, sender) {
  if (!isTrustedSender(sender)) {
    return { ok: false, error: 'Untrusted message sender.' };
  }

  if (!message || typeof message.type !== 'string') {
    return { ok: false, error: 'Invalid message payload.' };
  }

  switch (message.type) {
    case MSG.PING: {
      await ensureSessionNetRules();
      const dnr = await getNetRulesStatus();
      return {
        ok: true,
        extensionId: chrome.runtime.id,
        version: chrome.runtime.getManifest().version,
        dnrReady: dnr.activeRuleCount === dnr.expectedRuleCount,
      };
    }

    case MSG.GET_NET_RULES_STATUS: {
      await ensureSessionNetRules();
      const dnr = await getNetRulesStatus();
      return { ok: true, dnr };
    }

    case MSG.CHECK_MOVIE: {
      await ensureSessionNetRules();
      const query = message.payload?.query ?? message.payload;
      const options = message.payload?.options ?? {};
      return checkMovieStatus(query, options);
    }

    case MSG.ADD_TO_WATCHLIST: {
      await ensureSessionNetRules();
      return addFilmToWatchlist(message.payload);
    }

    case MSG.OPEN_URL: {
      const targetUrl = message.payload?.url;
      if (!isAllowedExternalUrl(targetUrl)) {
        return { ok: false, error: 'Blocked non-Letterboxd URL.' };
      }
      await chrome.tabs.create({ url: targetUrl });
      return { ok: true };
    }

    default:
      return { ok: false, error: `Unknown message type: ${message.type}` };
  }
}

chrome.runtime.onInstalled.addListener(() => {
  ensureSessionNetRules().catch((err) => {
    console.error('[Letterboxd QuickAdd] Failed to install DNR session rules:', err);
  });
});

chrome.runtime.onStartup.addListener(() => {
  ensureSessionNetRules().catch((err) => {
    console.error('[Letterboxd QuickAdd] Failed to refresh DNR session rules on startup:', err);
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender)
    .then(sendResponse)
    .catch((err) => {
      console.error('[Letterboxd QuickAdd] Unhandled message error:', err);
      sendResponse({ ok: false, error: err?.message || 'Unexpected background error.' });
    });
  return true;
});
