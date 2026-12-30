/**
 * Background bridge client that discovers a ready, logged-in Letterboxd tab
 * and delegates metadata checks and watchlist mutations over chrome.tabs.sendMessage.
 */

import '../shared/constants.js';

const { MSG, STATUS, URLS, debugLog = () => {} } = globalThis.LBQA;

const FILM_UID_RE = /^film:\d+$/;
const FILM_LID_RE = /^[a-zA-Z0-9_-]{2,20}$/;

function isCandidateUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  if (!rawUrl.startsWith(`${URLS.ORIGIN}/`)) return false;
  if (rawUrl.includes('/cdn-cgi/')) return false;
  return true;
}

/**
 * Deterministically rank candidate Letterboxd tabs so repeated calls pick the best usable tab.
 */
export function sortCandidateTabs(tabs) {
  if (!Array.isArray(tabs)) return [];
  return [...tabs]
    .filter((tab) => tab && tab.id != null && isCandidateUrl(tab.url))
    .sort((a, b) => {
      const aComplete = a.status === 'complete' ? 1 : 0;
      const bComplete = b.status === 'complete' ? 1 : 0;
      if (aComplete !== bComplete) return bComplete - aComplete;

      const aSignIn = a.url.includes('/sign-in') ? 1 : 0;
      const bSignIn = b.url.includes('/sign-in') ? 1 : 0;
      if (aSignIn !== bSignIn) return aSignIn - bSignIn;

      const aFilm = a.url.includes('/film/') ? 1 : 0;
      const bFilm = b.url.includes('/film/') ? 1 : 0;
      if (aFilm !== bFilm) return bFilm - aFilm;

      const aActive = a.active ? 1 : 0;
      const bActive = b.active ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;

      const aAccessed = typeof a.lastAccessed === 'number' ? a.lastAccessed : 0;
      const bAccessed = typeof b.lastAccessed === 'number' ? b.lastAccessed : 0;
      if (aAccessed !== bAccessed) return bAccessed - aAccessed;

      return a.id - b.id;
    });
}

function defaultTabsApi() {
  if (typeof chrome === 'undefined' || !chrome.tabs) {
    return null;
  }
  return {
    query: (queryInfo) => chrome.tabs.query(queryInfo),
    sendMessage: (tabId, message) => chrome.tabs.sendMessage(tabId, message),
  };
}

export function createLetterboxdBridgeClient({ tabsApi = defaultTabsApi() } = {}) {
  async function findReadyBridgeTabs(excludeTabIds = new Set(), { includeProfile = false } = {}) {
    if (!tabsApi) {
      return {
        ok: false,
        status: STATUS.ERROR,
        reason: 'tabs_api_unavailable',
        message: 'Browser tabs API is unavailable.',
      };
    }

    let rawTabs = [];
    try {
      rawTabs = await tabsApi.query({ url: `${URLS.ORIGIN}/*` });
    } catch {
      return {
        ok: false,
        status: STATUS.ERROR,
        reason: 'tabs_query_failed',
        message: 'Could not inspect open Letterboxd tabs.',
      };
    }

    const candidates = sortCandidateTabs(rawTabs).filter((t) => !excludeTabIds.has(t.id));
    if (candidates.length === 0) {
      return {
        ok: false,
        status: STATUS.CHALLENGE_REQUIRED,
        reason: 'no_letterboxd_tab',
        message: 'Open this film on Letterboxd once so QuickAdd can verify your active session.',
      };
    }

    let sawLoadingTab = false;
    let sawChallengeTab = false;
    let sawLoggedOutTab = false;
    let sawUnavailableTab = false;

    for (const tab of candidates) {
      if (tab.status && tab.status !== 'complete') {
        sawLoadingTab = true;
        continue;
      }

      let ping;
      try {
        ping = await tabsApi.sendMessage(
          tab.id,
          includeProfile ? { type: MSG.BRIDGE_PING, payload: { includeProfile: true } } : { type: MSG.BRIDGE_PING }
        );
      } catch (err) {
        debugLog('bridge-client', 'BRIDGE_PING transport error', { tabId: tab.id });
        sawUnavailableTab = true;
        continue;
      }

      debugLog('bridge-client', 'BRIDGE_PING response', {
        tabId: tab.id,
        ok: Boolean(ping?.ok),
        ready: Boolean(ping?.ready),
        isChallenge: Boolean(ping?.isChallenge),
        loggedIn: ping?.loggedIn ?? null,
      });

      if (!ping || !ping.ok) {
        sawUnavailableTab = true;
        continue;
      }
      if (!ping.ready) {
        sawLoadingTab = true;
        continue;
      }
      if (ping.isChallenge) {
        sawChallengeTab = true;
        continue;
      }
      if (ping.loggedIn === false) {
        sawLoggedOutTab = true;
        continue;
      }

      return {
        ok: true,
        tabId: tab.id,
        loggedIn: ping.loggedIn ?? null,
        username: typeof ping.username === 'string' ? ping.username : null,
      };
    }

    if (sawLoggedOutTab && !sawChallengeTab && !sawLoadingTab) {
      return {
        ok: false,
        status: STATUS.AUTH_REQUIRED,
        reason: 'bridge_logged_out',
        message: 'Sign in to Letterboxd in Chrome to use QuickAdd.',
      };
    }

    if (sawChallengeTab) {
      return {
        ok: false,
        status: STATUS.CHALLENGE_REQUIRED,
        reason: 'bridge_challenge_page',
        message: 'Complete the security check on the open Letterboxd tab, then return here.',
      };
    }

    if (sawLoadingTab) {
      return {
        ok: false,
        status: STATUS.CHALLENGE_REQUIRED,
        reason: 'letterboxd_tab_loading',
        message: 'Letterboxd tab is still loading. Return after it finishes loading to recheck.',
      };
    }

    if (sawUnavailableTab) {
      return {
        ok: false,
        status: STATUS.CHALLENGE_REQUIRED,
        reason: 'bridge_unavailable',
        message: 'Open or refresh this film on Letterboxd so QuickAdd can connect.',
      };
    }

    return {
      ok: false,
      status: STATUS.CHALLENGE_REQUIRED,
      reason: 'no_letterboxd_tab',
      message: 'Open this film on Letterboxd once so QuickAdd can verify your active session.',
    };
  }

  async function sendBridgeOperation(type, payload) {
    const productionUid = payload?.productionUid;
    if (typeof productionUid !== 'string' || !FILM_UID_RE.test(productionUid)) {
      return {
        ok: false,
        status: STATUS.ERROR,
        reason: 'invalid_production_uid',
        message: 'Invalid Letterboxd film identifier.',
      };
    }

    if (type === MSG.BRIDGE_ADD_FILM) {
      const lid = payload?.lid;
      if (typeof lid !== 'string' || !FILM_LID_RE.test(lid)) {
        return {
          ok: false,
          status: STATUS.ERROR,
          reason: 'invalid_film_lid',
          message: 'Missing or invalid Letterboxd film identifier.',
        };
      }
    }

    const triedTabIds = new Set();
    let lastTransportError = false;

    while (true) {
      const readyResult = await findReadyBridgeTabs(triedTabIds);
      if (!readyResult.ok) {
        if (lastTransportError && readyResult.reason === 'no_letterboxd_tab') {
          return {
            ok: false,
            status: STATUS.CHALLENGE_REQUIRED,
            reason: 'bridge_unavailable',
            message: 'Could not reach an active Letterboxd tab. Open this film on Letterboxd and return here.',
          };
        }
        return readyResult;
      }

      triedTabIds.add(readyResult.tabId);
      try {
        const res = await tabsApi.sendMessage(readyResult.tabId, {
          type,
          payload,
        });
        if (res && typeof res === 'object') {
          return res;
        }
        lastTransportError = true;
      } catch {
        lastTransportError = true;
      }
    }
  }

  /**
   * Inspect Letterboxd session availability for the toolbar popup without assuming Connected
   * unless loggedIn === true was explicitly verified.
   */
  async function getBridgeStatus() {
    const res = await findReadyBridgeTabs(new Set(), { includeProfile: true });
    if (res.ok) {
      if (res.loggedIn === true) {
        return {
          state: 'connected',
          verified: true,
          tabId: res.tabId,
          username: res.username || null,
          message: 'Authenticated Letterboxd session verified.',
        };
      }
      return {
        state: 'unknown',
        verified: false,
        tabId: res.tabId,
        username: null,
        message: 'Letterboxd tab is open, but login state could not be verified.',
      };
    }

    switch (res.reason) {
      case 'bridge_logged_out':
        return {
          state: 'logged_out',
          verified: false,
          username: null,
          message: 'Letterboxd tab is open, but you are signed out.',
        };
      case 'bridge_challenge_page':
        return {
          state: 'challenge',
          verified: false,
          username: null,
          message: 'Complete the security check on the open Letterboxd tab.',
        };
      case 'letterboxd_tab_loading':
        return {
          state: 'loading',
          verified: false,
          username: null,
          message: 'Letterboxd tab is currently loading.',
        };
      case 'bridge_unavailable':
        return {
          state: 'unavailable',
          verified: false,
          username: null,
          message: 'Refresh your open Letterboxd tab to connect QuickAdd.',
        };
      case 'no_letterboxd_tab':
      default:
        return {
          state: 'no_tab',
          verified: false,
          username: null,
          message: 'No Letterboxd tab is open to verify your session.',
        };
    }
  }

  return {
    findReadyBridgeTabs,
    getBridgeStatus,
    checkMetadata: (productionUid) =>
      sendBridgeOperation(MSG.BRIDGE_CHECK_METADATA, { productionUid }),
    addFilm: (productionUid, lid) =>
      sendBridgeOperation(MSG.BRIDGE_ADD_FILM, { productionUid, lid }),
  };
}
