/**
 * Shared constants for Letterboxd QuickAdd.
 * Loaded both as a classic content script and via side-effect import in the ES module service worker.
 */
(function initConstants(root) {
  'use strict';

  const LETTERBOXD_ORIGIN = 'https://letterboxd.com';

  const MSG = Object.freeze({
    PING: 'LBQA_PING',
    GET_NET_RULES_STATUS: 'LBQA_GET_NET_RULES_STATUS',
    CHECK_MOVIE: 'LBQA_CHECK_MOVIE',
    ADD_TO_WATCHLIST: 'LBQA_ADD_TO_WATCHLIST',
    OPEN_URL: 'LBQA_OPEN_URL',
    GET_POPUP_STATUS: 'LBQA_GET_POPUP_STATUS',
    SET_ENABLED: 'LBQA_SET_ENABLED',
    BRIDGE_PING: 'LBQA_BRIDGE_PING',
    BRIDGE_CHECK_METADATA: 'LBQA_BRIDGE_CHECK_METADATA',
    BRIDGE_ADD_FILM: 'LBQA_BRIDGE_ADD_FILM',
  });

  const STATUS = Object.freeze({
    IDLE: 'idle',
    CHECKING: 'checking',
    READY: 'ready',
    LOW_CONFIDENCE: 'low_confidence',
    ADDING: 'adding',
    IN_WATCHLIST: 'in_watchlist',
    ADDED: 'added',
    WATCHED: 'watched',
    AUTH_REQUIRED: 'auth_required',
    CHALLENGE_REQUIRED: 'challenge_required',
    NOT_FOUND: 'not_found',
    ERROR: 'error',
  });

  const URLS = Object.freeze({
    ORIGIN: LETTERBOXD_ORIGIN,
    SIGN_IN: `${LETTERBOXD_ORIGIN}/sign-in/`,
    WATCHLIST_GENERIC: `${LETTERBOXD_ORIGIN}/watchlist/`,
    FILM_BASE: `${LETTERBOXD_ORIGIN}/film/`,
    IMDB_BASE: `${LETTERBOXD_ORIGIN}/imdb/`,
    TMDB_BASE: `${LETTERBOXD_ORIGIN}/tmdb/`,
    SEARCH_FILMS_BASE: `${LETTERBOXD_ORIGIN}/search/films/`,
    METADATA_ENDPOINT: `${LETTERBOXD_ORIGIN}/ajax/letterboxd-metadata/`,
    ADD_FILMS_ENDPOINT: `${LETTERBOXD_ORIGIN}/watchlist/add-films/`,
  });

  const STORAGE_KEYS = Object.freeze({
    ENABLED: 'lbqa_enabled',
  });

  const CACHE = Object.freeze({
    // Public film-resolution cache only (queryKey -> { slug, productionUid, title, year }).
    // Never store passwords, session cookies, or CSRF tokens in storage.
    SESSION_PREFIX: 'lbqa_film_',
    FILM_TTL_MS: 6 * 60 * 60 * 1000,
  });

  const DEBUG = false;

  function debugLog(scope, message, details) {
    if (!DEBUG) {
      return;
    }
    if (details !== undefined) {
      console.debug(`[LBQA] [${scope}] ${message}`, details);
    } else {
      console.debug(`[LBQA] [${scope}] ${message}`);
    }
  }

  root.LBQA = Object.assign(root.LBQA || {}, {
    MSG,
    STATUS,
    URLS,
    CACHE,
    STORAGE_KEYS,
    DEBUG,
    debugLog,
  });
})(globalThis);
