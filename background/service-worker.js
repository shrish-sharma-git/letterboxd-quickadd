/**
 * MV3 background service worker for Letterboxd QuickAdd.
 * Handles lifecycle setup, scoped DNR rule registration, popup status, and typed message routing.
 */

import '../shared/constants.js';
import { ensureSessionNetRules, getNetRulesStatus } from './net-rules.js';
import { checkMovieStatus, addFilmToWatchlist } from './letterboxd-client.js';
import { createLetterboxdBridgeClient } from './letterboxd-bridge-client.js';

const { MSG, STATUS, URLS, STORAGE_KEYS } = globalThis.LBQA;

function isAllowedExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.origin === URLS.ORIGIN;
  } catch {
    return false;
  }
}

export function createMessageRouter({
  extensionId = typeof chrome !== 'undefined' ? chrome.runtime?.id : null,
  storageSync = typeof chrome !== 'undefined' ? chrome.storage?.sync : null,
  tabsApi = typeof chrome !== 'undefined' ? chrome.tabs : null,
  bridgeStatusFn = null,
  checkMovieFn = checkMovieStatus,
  addFilmFn = addFilmToWatchlist,
  ensureRulesFn = ensureSessionNetRules,
  getRulesStatusFn = getNetRulesStatus,
  getManifestFn = () => (typeof chrome !== 'undefined' ? chrome.runtime?.getManifest?.() || {} : {}),
} = {}) {
  const defaultBridgeClient = bridgeStatusFn ? null : createLetterboxdBridgeClient();
  const resolveBridgeStatus = bridgeStatusFn || (() => defaultBridgeClient.getBridgeStatus());

  function isTrustedSender(sender) {
    if (!sender || sender.id !== extensionId) {
      return false;
    }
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

  async function getEnabledPreference() {
    if (!storageSync) {
      return true;
    }
    try {
      const res = await storageSync.get(STORAGE_KEYS.ENABLED);
      return res?.[STORAGE_KEYS.ENABLED] !== false;
    } catch {
      return true;
    }
  }

  async function setEnabledPreference(enabled) {
    const nextValue = Boolean(enabled);
    if (storageSync) {
      await storageSync.set({ [STORAGE_KEYS.ENABLED]: nextValue });
    }
    return nextValue;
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
        await ensureRulesFn();
        const dnr = await getRulesStatusFn();
        return {
          ok: true,
          extensionId,
          version: getManifestFn().version,
          dnrReady: dnr.activeRuleCount === dnr.expectedRuleCount,
        };
      }

      case MSG.GET_NET_RULES_STATUS: {
        await ensureRulesFn();
        const dnr = await getRulesStatusFn();
        return { ok: true, dnr };
      }

      case MSG.GET_POPUP_STATUS: {
        if (sender.tab) {
          return { ok: false, error: 'Popup status is restricted to extension contexts.' };
        }
        const [enabled, lbStatus] = await Promise.all([
          getEnabledPreference(),
          resolveBridgeStatus(),
        ]);
        const safeUser =
          lbStatus.state === 'connected' && typeof lbStatus.username === 'string' && lbStatus.username
            ? encodeURIComponent(lbStatus.username)
            : null;
        const manifest = getManifestFn();

        return {
          ok: true,
          enabled,
          letterboxd: {
            state: lbStatus.state,
            verified: Boolean(lbStatus.verified),
            message: lbStatus.message,
            profileUrl: safeUser ? `${URLS.ORIGIN}/${safeUser}/` : null,
            watchlistUrl: safeUser ? `${URLS.ORIGIN}/${safeUser}/watchlist/` : URLS.WATCHLIST_GENERIC,
          },
          googleIntegration: {
            state: enabled ? 'active' : 'disabled',
            message: enabled ? 'Active on Google Search' : 'Disabled on Google Search',
          },
          manifest: {
            version: manifest.version || '0.1.0',
            description: manifest.description || 'Add movies to your Letterboxd watchlist from Google Search.',
          },
        };
      }

      case MSG.SET_ENABLED: {
        if (sender.tab) {
          return { ok: false, error: 'Settings updates are restricted to extension contexts.' };
        }
        if (typeof message.payload?.enabled !== 'boolean') {
          return { ok: false, error: 'Invalid enabled value.' };
        }
        const enabled = await setEnabledPreference(message.payload.enabled);
        return {
          ok: true,
          enabled,
          googleIntegration: {
            state: enabled ? 'active' : 'disabled',
            message: enabled ? 'Active on Google Search' : 'Disabled on Google Search',
          },
        };
      }

      case MSG.CHECK_MOVIE: {
        if (!(await getEnabledPreference())) {
          return {
            ok: false,
            status: STATUS.ERROR,
            reason: 'extension_disabled',
            message: 'Letterboxd QuickAdd is disabled.',
          };
        }
        await ensureRulesFn();
        const query = message.payload?.query ?? message.payload;
        const options = message.payload?.options ?? {};
        return checkMovieFn(query, options);
      }

      case MSG.ADD_TO_WATCHLIST: {
        if (!(await getEnabledPreference())) {
          return {
            ok: false,
            status: STATUS.ERROR,
            reason: 'extension_disabled',
            message: 'Letterboxd QuickAdd is disabled.',
          };
        }
        await ensureRulesFn();
        return addFilmFn(message.payload);
      }

      case MSG.OPEN_URL: {
        const targetUrl = message.payload?.url;
        if (!isAllowedExternalUrl(targetUrl)) {
          return { ok: false, error: 'Blocked non-Letterboxd URL.' };
        }
        if (!tabsApi?.create) {
          return { ok: false, error: 'Tabs API unavailable.' };
        }
        await tabsApi.create({ url: targetUrl });
        return { ok: true };
      }

      default:
        return { ok: false, error: `Unknown message type: ${message.type}` };
    }
  }

  return {
    handleMessage,
    getEnabledPreference,
    setEnabledPreference,
  };
}

if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  const router = createMessageRouter();

  chrome.runtime.onInstalled?.addListener(() => {
    ensureSessionNetRules().catch((err) => {
      console.error('[Letterboxd QuickAdd] Failed to install DNR session rules:', err);
    });
  });

  chrome.runtime.onStartup?.addListener(() => {
    ensureSessionNetRules().catch((err) => {
      console.error('[Letterboxd QuickAdd] Failed to refresh DNR session rules on startup:', err);
    });
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    router
      .handleMessage(message, sender)
      .then(sendResponse)
      .catch((err) => {
        console.error('[Letterboxd QuickAdd] Unhandled message error:', err);
        sendResponse({ ok: false, error: err?.message || 'Unexpected background error.' });
      });
    return true;
  });
}
