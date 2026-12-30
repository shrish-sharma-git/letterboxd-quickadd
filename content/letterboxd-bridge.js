/**
 * First-party Letterboxd tab bridge for Letterboxd QuickAdd.
 * Runs exclusively on https://letterboxd.com/* so metadata checks and watchlist
 * mutations execute in a genuine same-origin browser context without exposing
 * cookies or CSRF tokens outside this page bridge.
 */
(function initLetterboxdBridge(root) {
  'use strict';

  root.LBQA = root.LBQA || {};

  const FILM_UID_RE = /^film:\d+$/;
  const FILM_LID_RE = /^[a-zA-Z0-9_-]{2,20}$/;
  const ALLOWED_BRIDGE_TYPES = new Set([
    root.LBQA.MSG.BRIDGE_PING,
    root.LBQA.MSG.BRIDGE_CHECK_METADATA,
    root.LBQA.MSG.BRIDGE_ADD_FILM,
  ]);

  function getScripts(doc) {
    if (!doc) return [];
    if (doc.scripts && typeof doc.scripts.length === 'number') {
      return [...doc.scripts];
    }
    if (typeof doc.querySelectorAll === 'function') {
      return [...doc.querySelectorAll('script')];
    }
    return [];
  }

  const ACTIVE_CHALLENGE_PATH_RE = /\/cdn-cgi\/challenge-platform\/[^\s'"]*orchestrate\/chl_page/i;
  const CHALLENGE_TITLE_RE = /^\s*(?:just a moment(?:\.\.\.)?|attention required!)/i;

  function isChallengeText(text) {
    if (typeof text !== 'string' || !text) return false;
    return (
      text.includes('window._cf_chl_opt') ||
      ACTIVE_CHALLENGE_PATH_RE.test(text) ||
      /<title>\s*(?:Just a moment\.\.\.|Attention Required!\s*\|)/i.test(text) ||
      /id=["']challenge-(?:form|error-text)["']/i.test(text)
    );
  }

  function isChallengeResponse(response, bodyText) {
    const cfMitigated =
      response?.headers && typeof response.headers.get === 'function'
        ? response.headers.get('cf-mitigated')
        : null;
    if (cfMitigated && cfMitigated.toLowerCase() === 'challenge') {
      return true;
    }
    if (isChallengeText(bodyText)) {
      return true;
    }
    if ((response?.status === 403 || response?.status === 503) && typeof bodyText === 'string') {
      return /cloudflare/i.test(bodyText) && /challenge|attention required|enable javascript/i.test(bodyText);
    }
    return false;
  }

  function isChallengeDocument(doc) {
    if (!doc) return false;
    if (typeof doc.title === 'string' && CHALLENGE_TITLE_RE.test(doc.title)) {
      return true;
    }
    if (
      typeof doc.querySelector === 'function' &&
      doc.querySelector('#challenge-form, #challenge-error-text, iframe[src*="challenges.cloudflare.com"]')
    ) {
      return true;
    }
    for (const script of getScripts(doc)) {
      const src = script.src || script.getAttribute?.('src') || '';
      if (src && ACTIVE_CHALLENGE_PATH_RE.test(src)) {
        return true;
      }
      if (isChallengeText(script.textContent || '')) {
        return true;
      }
    }
    return false;
  }

  function detectPageLoggedIn(doc) {
    for (const script of getScripts(doc)) {
      const text = script.textContent || '';
      const personMatch = text.match(/person\s*=\s*\{([\s\S]{0,400}?)\}/);
      if (personMatch) {
        const loggedInMatch = personMatch[1].match(/loggedIn\s*:\s*(true|false)/);
        if (loggedInMatch) {
          return loggedInMatch[1] === 'true';
        }
      }
    }

    if (typeof doc?.querySelector === 'function') {
      if (doc.querySelector('.nav-account, .js-nav-account')) {
        return true;
      }
      if (doc.querySelector('form.js-header-signin-form, #signin.signin-form, .sign-in-menu')) {
        return false;
      }
    }

    return null;
  }

  function detectPageUsername(doc) {
    for (const script of getScripts(doc)) {
      const text = script.textContent || '';
      const personMatch = text.match(/person\s*=\s*\{([\s\S]{0,400}?)\}/);
      if (personMatch) {
        const loggedInMatch = personMatch[1].match(/loggedIn\s*:\s*(true|false)/);
        if (!loggedInMatch || loggedInMatch[1] !== 'true') {
          return null;
        }
        const userMatch = personMatch[1].match(/username\s*:\s*["']([a-zA-Z0-9_-]{1,40})["']/);
        if (userMatch) {
          return userMatch[1];
        }
      }
    }

    if (typeof doc?.querySelector === 'function') {
      const profileLink = doc.querySelector('.nav-account a[href^="/"], .js-nav-account a[href^="/"]');
      const href = profileLink?.getAttribute?.('href') || '';
      const match = href.match(/^\/([a-zA-Z0-9_-]{1,40})\/$/);
      if (match && !['settings', 'activity', 'films', 'lists', 'pro'].includes(match[1].toLowerCase())) {
        return match[1];
      }
    }

    return null;
  }

  function extractCsrfFromDocument(doc) {
    for (const script of getScripts(doc)) {
      const text = script.textContent || '';
      const matches = [...text.matchAll(/supermodelCSRF\s*=\s*['"]([a-zA-Z0-9_-]{8,})['"]/g)];
      if (matches.length > 0) {
        return matches[matches.length - 1][1];
      }
    }

    if (typeof doc?.querySelectorAll === 'function') {
      const inputs = doc.querySelectorAll('input[name="__csrf"]');
      for (const input of inputs) {
        const val = input.value || input.getAttribute?.('value') || '';
        if (val && val !== 'placeholder' && /^[a-zA-Z0-9_-]{8,}$/.test(val)) {
          return val;
        }
      }
    }

    return null;
  }

  function createLetterboxdBridge({
    doc = root.document,
    fetchFn = (...args) => root.fetch(...args),
    extensionId = typeof chrome !== 'undefined' ? chrome.runtime?.id : null,
    constants = root.LBQA,
  } = {}) {
    const { MSG, STATUS } = constants;

    function validateBridgeMessage(message, sender) {
      if (!extensionId || !sender || sender.id !== extensionId) {
        return { ok: false, error: 'Untrusted bridge sender.' };
      }
      if (!message || typeof message.type !== 'string' || !ALLOWED_BRIDGE_TYPES.has(message.type)) {
        return { ok: false, error: 'Unsupported bridge message type.' };
      }
      if (message.type === MSG.BRIDGE_PING) {
        return { ok: true };
      }
      const productionUid = message.payload?.productionUid;
      if (typeof productionUid !== 'string' || !FILM_UID_RE.test(productionUid)) {
        return { ok: false, error: 'Invalid film production UID.' };
      }
      if (message.type === MSG.BRIDGE_ADD_FILM) {
        const lid = message.payload?.lid;
        if (typeof lid !== 'string' || !FILM_LID_RE.test(lid)) {
          return { ok: false, error: 'Invalid film Letterboxd identifier.' };
        }
        return { ok: true, productionUid, lid };
      }
      return { ok: true, productionUid };
    }

    async function requestSameOrigin(path, { method = 'POST', headers = {}, body } = {}) {
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      const timerId = controller ? setTimeout(() => controller.abort(), 10000) : null;
      try {
        const response = await fetchFn(path, {
          method,
          credentials: 'same-origin',
          headers: {
            Accept: 'application/json, */*',
            ...headers,
          },
          body,
          ...(controller ? { signal: controller.signal } : {}),
        });
        const bodyText = await response.text();
        return { ok: true, response, bodyText };
      } catch (err) {
        const isTimeout = err?.name === 'AbortError';
        return {
          ok: false,
          status: STATUS.ERROR,
          reason: isTimeout ? 'timeout' : 'network_error',
          message: isTimeout
            ? 'Request to Letterboxd timed out. Please try again.'
            : 'Network error while contacting Letterboxd from page bridge.',
        };
      } finally {
        if (timerId !== null) {
          clearTimeout(timerId);
        }
      }
    }

    async function fetchMetadataInternal(productionUid) {
      const body = new URLSearchParams({ productions: productionUid }).toString();
      const req = await requestSameOrigin('/ajax/letterboxd-metadata/', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        },
        body,
      });
      if (!req.ok) {
        return req;
      }
      const { response, bodyText } = req;

      if (isChallengeResponse(response, bodyText)) {
        return {
          ok: false,
          status: STATUS.CHALLENGE_REQUIRED,
          statusCode: response.status,
          reason: 'metadata_challenge',
          message: 'Letterboxd requires a browser security check.',
        };
      }

      if (response.status === 401 || response.status === 403 || (response.url && response.url.includes('/sign-in'))) {
        return {
          ok: false,
          status: STATUS.AUTH_REQUIRED,
          statusCode: response.status,
          reason: 'auth_required',
          message: 'Please sign in to Letterboxd.',
        };
      }

      if (!response.ok) {
        return {
          ok: false,
          status: STATUS.ERROR,
          statusCode: response.status,
          reason: `http_${response.status}`,
          message: `Failed to check Letterboxd status (HTTP ${response.status}).`,
        };
      }

      let json;
      try {
        json = JSON.parse(bodyText);
      } catch {
        return {
          ok: false,
          status: STATUS.ERROR,
          statusCode: response.status,
          reason: 'malformed_json',
          message: 'Received an unexpected response while checking Letterboxd status.',
        };
      }

      const validShape =
        json &&
        typeof json === 'object' &&
        !Array.isArray(json) &&
        (Array.isArray(json.watchlisted) ||
          Array.isArray(json.watched) ||
          Array.isArray(json.liked) ||
          typeof json.csrf === 'string');

      if (!validShape) {
        return {
          ok: false,
          status: STATUS.ERROR,
          statusCode: response.status,
          reason: 'unexpected_metadata_shape',
          message: 'Received an invalid status payload from Letterboxd.',
        };
      }

      const watchlisted = Array.isArray(json.watchlisted) ? json.watchlisted : [];
      const watched = Array.isArray(json.watched) ? json.watched : [];
      const liked = Array.isArray(json.liked) ? json.liked : [];
      const ephemeralCsrf = typeof json.csrf === 'string' && json.csrf.length >= 8 ? json.csrf : null;

      return {
        ok: true,
        statusCode: response.status,
        isInWatchlist: watchlisted.includes(productionUid),
        isWatched: watched.includes(productionUid),
        isLiked: liked.includes(productionUid),
        ephemeralCsrf,
      };
    }

    async function handleCheckMetadata(productionUid) {
      if (isChallengeDocument(doc)) {
        return {
          ok: false,
          status: STATUS.CHALLENGE_REQUIRED,
          reason: 'bridge_challenge_page',
          message: 'Letterboxd tab is currently showing a security check.',
        };
      }

      if (detectPageLoggedIn(doc) === false) {
        return {
          ok: false,
          status: STATUS.AUTH_REQUIRED,
          reason: 'bridge_logged_out',
          message: 'Please sign in to Letterboxd.',
        };
      }

      const meta = await fetchMetadataInternal(productionUid);
      if (!meta.ok) {
        return meta;
      }

      // Strip ephemeralCsrf before crossing bridge boundary
      return {
        ok: true,
        statusCode: meta.statusCode,
        isInWatchlist: meta.isInWatchlist,
        isWatched: meta.isWatched,
        isLiked: meta.isLiked,
      };
    }

    async function handleAddFilm(productionUid, lid) {
      if (isChallengeDocument(doc)) {
        return {
          ok: false,
          status: STATUS.CHALLENGE_REQUIRED,
          reason: 'bridge_challenge_page',
          message: 'Letterboxd tab is currently showing a security check.',
        };
      }

      if (detectPageLoggedIn(doc) === false) {
        return {
          ok: false,
          status: STATUS.AUTH_REQUIRED,
          reason: 'bridge_logged_out',
          message: 'Please sign in to Letterboxd.',
        };
      }

      // Step 1: Pre-check duplicate state + fetch fresh ephemeral CSRF inside bridge
      const preMeta = await fetchMetadataInternal(productionUid);
      if (!preMeta.ok) {
        return preMeta;
      }

      if (preMeta.isInWatchlist) {
        constants.debugLog?.('letterboxd-bridge', 'film already in watchlist', { productionUid, lid });
        return {
          ok: true,
          alreadyInWatchlist: true,
          isInWatchlist: true,
          isWatched: preMeta.isWatched,
          verified: true,
        };
      }

      const csrf = preMeta.ephemeralCsrf || extractCsrfFromDocument(doc);
      if (!csrf) {
        return {
          ok: false,
          status: STATUS.ERROR,
          reason: 'missing_csrf',
          message: 'Could not retrieve a Letterboxd security token. Please refresh Letterboxd and retry.',
        };
      }

      // Step 2: Single-film watchlist mutation matching Letterboxd's own frontend (CAmNTC5j / DsB5zZGi / BHtvkmvz)
      const patchUrl = `/api/v0/me/watchlist/${encodeURIComponent(lid)}`;
      const req = await requestSameOrigin(patchUrl, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json; charset=UTF-8',
          Accept: 'application/json',
          'X-CSRF-TOKEN': csrf,
        },
        body: JSON.stringify({ inWatchlist: true }),
      });

      if (!req.ok) {
        return req;
      }
      const { response, bodyText } = req;
      const contentTypeHeader =
        response?.headers && typeof response.headers.get === 'function'
          ? response.headers.get('Content-Type') || ''
          : '';
      const contentType = contentTypeHeader.replace(/;.*/, '').trim().toLowerCase();

      constants.debugLog?.('letterboxd-bridge', 'PATCH watchlist response', {
        productionUid,
        lid,
        statusCode: response.status,
        contentType: contentType || null,
      });

      if (isChallengeResponse(response, bodyText)) {
        return {
          ok: false,
          status: STATUS.CHALLENGE_REQUIRED,
          statusCode: response.status,
          reason: 'add_challenge',
          message: 'Letterboxd requires a browser security check.',
        };
      }

      if (response.status === 401 || response.status === 403 || (response.url && response.url.includes('/sign-in'))) {
        return {
          ok: false,
          status: STATUS.AUTH_REQUIRED,
          statusCode: response.status,
          reason: 'auth_required',
          message: 'Please sign in to Letterboxd.',
        };
      }

      if (response.status !== 200) {
        let errMessage = `Failed to add film to watchlist (HTTP ${response.status}).`;
        try {
          const errJson = JSON.parse(bodyText);
          if (typeof errJson?.message === 'string' && errJson.message) {
            errMessage = errJson.message;
          }
        } catch {
          // Ignore non-JSON error body
        }
        return {
          ok: false,
          status: STATUS.ERROR,
          statusCode: response.status,
          reason: response.status >= 400 && response.status < 500 ? 'add_rejected' : `http_${response.status}`,
          message: errMessage,
        };
      }

      if (contentType && contentType !== 'application/json') {
        return {
          ok: false,
          status: STATUS.ERROR,
          statusCode: response.status,
          reason: 'non_json_add_response',
          message: 'Letterboxd returned an unexpected non-JSON response.',
        };
      }

      let json;
      try {
        json = JSON.parse(bodyText);
      } catch {
        return {
          ok: false,
          status: STATUS.ERROR,
          statusCode: response.status,
          reason: 'malformed_add_json',
          message: 'Received an unexpected response when adding to your watchlist.',
        };
      }

      if (!json || typeof json !== 'object' || Array.isArray(json) || json.error === true || json.result === false) {
        const msg =
          (typeof json?.message === 'string' && json.message) ||
          (Array.isArray(json?.messages) && json.messages.find((m) => typeof m === 'string')) ||
          'Letterboxd rejected the watchlist addition.';
        return {
          ok: false,
          status: /sign in|log in|logged in|session|unauthorized/i.test(msg)
            ? STATUS.AUTH_REQUIRED
            : STATUS.ERROR,
          statusCode: response.status,
          reason: 'add_rejected',
          message: msg,
        };
      }

      // Step 3: Authoritative post-add verification via /ajax/letterboxd-metadata/
      const verifyMeta = await fetchMetadataInternal(productionUid);
      constants.debugLog?.('letterboxd-bridge', 'post-add verification result', {
        productionUid,
        ok: Boolean(verifyMeta?.ok),
        status: verifyMeta?.status ?? null,
        reason: verifyMeta?.reason ?? null,
        isInWatchlist: verifyMeta?.isInWatchlist ?? null,
        isWatched: verifyMeta?.isWatched ?? null,
      });

      if (!verifyMeta.ok) {
        return {
          ok: false,
          status:
            verifyMeta.status === STATUS.AUTH_REQUIRED || verifyMeta.status === STATUS.CHALLENGE_REQUIRED
              ? verifyMeta.status
              : STATUS.ERROR,
          reason: 'verification_failed',
          verified: false,
          message: 'Add finished, but QuickAdd could not verify your Letterboxd watchlist. Click Retry to confirm.',
        };
      }

      if (verifyMeta.isInWatchlist !== true) {
        return {
          ok: false,
          status: STATUS.ERROR,
          reason: 'not_persisted',
          verified: false,
          message: 'Letterboxd did not persist this film in your watchlist. Please try again.',
        };
      }

      const messages = Array.isArray(json.messages)
        ? json.messages.filter((m) => typeof m === 'string')
        : [];

      return {
        ok: true,
        added: true,
        alreadyInWatchlist: false,
        isInWatchlist: true,
        isWatched: verifyMeta.isWatched,
        verified: true,
        messages,
      };
    }

    async function handleMessage(message, sender) {
      const validation = validateBridgeMessage(message, sender);
      if (!validation.ok) {
        return validation;
      }

      if (message.type === MSG.BRIDGE_PING) {
        const loggedIn = detectPageLoggedIn(doc);
        const pingPayload = {
          ok: true,
          ready: doc?.readyState ? doc.readyState !== 'loading' : true,
          isChallenge: isChallengeDocument(doc),
          loggedIn,
        };
        if (message.payload?.includeProfile === true && loggedIn === true) {
          const username = detectPageUsername(doc);
          if (username) {
            pingPayload.username = username;
          }
        }
        constants.debugLog?.('letterboxd-bridge', 'BRIDGE_PING', {
          ok: pingPayload.ok,
          ready: pingPayload.ready,
          isChallenge: pingPayload.isChallenge,
          loggedIn: pingPayload.loggedIn,
        });
        return pingPayload;
      }

      if (message.type === MSG.BRIDGE_CHECK_METADATA) {
        const res = await handleCheckMetadata(validation.productionUid);
        constants.debugLog?.('letterboxd-bridge', 'BRIDGE_CHECK_METADATA result', {
          productionUid: validation.productionUid,
          ok: Boolean(res?.ok),
          status: res?.status ?? null,
          reason: res?.reason ?? null,
          statusCode: res?.statusCode ?? null,
        });
        return res;
      }

      if (message.type === MSG.BRIDGE_ADD_FILM) {
        const res = await handleAddFilm(validation.productionUid, validation.lid);
        constants.debugLog?.('letterboxd-bridge', 'BRIDGE_ADD_FILM result', {
          productionUid: validation.productionUid,
          lid: validation.lid,
          ok: Boolean(res?.ok),
          verified: Boolean(res?.verified),
          status: res?.status ?? null,
          reason: res?.reason ?? null,
        });
        return res;
      }

      return { ok: false, error: 'Unsupported bridge operation.' };
    }

    return {
      handleMessage,
      validateBridgeMessage,
      isChallengeDocument: () => isChallengeDocument(doc),
      detectPageLoggedIn: () => detectPageLoggedIn(doc),
    };
  }

  root.LBQA.createLetterboxdBridge = createLetterboxdBridge;

  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage && root.document) {
    root.LBQA.debugLog?.('letterboxd-bridge', 'injected', {
      path: root.location?.pathname ?? null,
      readyState: root.document?.readyState ?? null,
    });
    const bridge = createLetterboxdBridge();
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (!message || !ALLOWED_BRIDGE_TYPES.has(message.type)) {
        return false;
      }
      bridge
        .handleMessage(message, sender)
        .then(sendResponse)
        .catch((err) => {
          sendResponse({
            ok: false,
            status: root.LBQA.STATUS.ERROR,
            message: err?.message || 'Unexpected Letterboxd page bridge error.',
          });
        });
      return true;
    });
  }
})(globalThis);
