/**
 * Modular Letterboxd client for resolving films, checking watchlist/watched status,
 * and adding films to the authenticated user's watchlist.
 *
 * Security invariants:
 * - Uses browser session cookies (`credentials: 'include'`) only.
 * - Never persists passwords, session cookies, or CSRF tokens to storage.
 * - Ephemeral CSRF tokens stay strictly in local function scope during a request flow.
 */

import '../shared/constants.js';
import {
  extractFilmSlugFromUrl,
  isCloudflareChallenge,
  parseAutocompleteCandidates,
  parseFilmPageHtml,
  parseSearchFilmsHtml,
  scoreAndSelectCandidate,
} from './letterboxd-parsers.js';
import { createLetterboxdBridgeClient } from './letterboxd-bridge-client.js';

const { STATUS, URLS, CACHE, debugLog = () => {} } = globalThis.LBQA;

const DEFAULT_TIMEOUT_MS = 10000;

function sanitizeFilmForCache(film) {
  if (!film || !film.slug || !film.productionUid) {
    return null;
  }
  // Explicitly copy ONLY public film identity fields (never csrf, username, cookies, etc.)
  return {
    slug: film.slug,
    productionUid: film.productionUid,
    lid: film.lid ?? null,
    title: film.title,
    year: film.year ?? null,
    url: film.url || `${URLS.FILM_BASE}${film.slug}/`,
    cachedAt: Date.now(),
  };
}

function buildQueryCacheKey(query) {
  if (query.letterboxdSlug) {
    return `${CACHE.SESSION_PREFIX}slug:${query.letterboxdSlug.toLowerCase()}`;
  }
  if (query.imdbId) {
    return `${CACHE.SESSION_PREFIX}imdb:${query.imdbId.toLowerCase()}`;
  }
  if (query.tmdbId) {
    return `${CACHE.SESSION_PREFIX}tmdb:${String(query.tmdbId)}`;
  }
  return null;
}

function normalizeFilmResult(film, extra = {}) {
  return {
    slug: film.slug,
    productionUid: film.productionUid,
    lid: film.lid ?? null,
    title: film.title,
    year: film.year ?? null,
    url: film.url || `${URLS.FILM_BASE}${film.slug}/`,
    ...extra,
  };
}

/**
 * Create a Letterboxd client with injectable fetch and optional session storage
 * for deterministic unit testing.
 */
export function createLetterboxdClient({
  fetchFn = (...args) => globalThis.fetch(...args),
  sessionStorage = globalThis.chrome?.storage?.session ?? null,
  bridgeClient = createLetterboxdBridgeClient(),
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  async function requestText(url, options = {}) {
    const controller = new AbortController();
    const timerId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchFn(url, {
        credentials: 'include',
        cache: 'no-store',
        redirect: 'follow',
        ...options,
        signal: controller.signal,
      });
      const bodyText = await response.text();
      return { ok: true, response, bodyText };
    } catch (err) {
      const isTimeout = err?.name === 'AbortError';
      return {
        ok: false,
        errorKind: isTimeout ? 'timeout' : 'network_error',
        message: isTimeout
          ? 'Request to Letterboxd timed out. Please try again.'
          : 'Network error while contacting Letterboxd.',
      };
    } finally {
      clearTimeout(timerId);
    }
  }

  function classifyHttpOrChallengeFailure(response, bodyText) {
    if (isCloudflareChallenge({ status: response.status, headers: response.headers, bodyText })) {
      return {
        ok: false,
        status: STATUS.CHALLENGE_REQUIRED,
        message: 'Letterboxd requires a browser security check. Open Letterboxd once and try again.',
      };
    }

    if (response.status === 401 || (response.url && response.url.includes('/sign-in'))) {
      return {
        ok: false,
        status: STATUS.AUTH_REQUIRED,
        message: 'Please sign in to Letterboxd to manage your watchlist.',
      };
    }

    if (response.status === 403) {
      return {
        ok: false,
        status: STATUS.AUTH_REQUIRED,
        message: 'Letterboxd session expired or unauthorized. Please sign in again.',
      };
    }

    return null;
  }

  async function readCachedResolution(key) {
    if (!key || !sessionStorage) {
      return null;
    }
    try {
      const result = await sessionStorage.get(key);
      const entry = result?.[key];
      if (!entry || !entry.cachedAt || Date.now() - entry.cachedAt > CACHE.FILM_TTL_MS) {
        return null;
      }
      return entry;
    } catch {
      return null;
    }
  }

  async function writeCachedResolution(key, film) {
    if (!key || !sessionStorage) {
      return;
    }
    const sanitized = sanitizeFilmForCache(film);
    if (!sanitized) {
      return;
    }
    try {
      await sessionStorage.set({ [key]: sanitized });
    } catch {
      // Cache write failure is non-fatal
    }
  }

  function unresolvedChallengeError(message = 'Could not resolve film on Letterboxd (browser security check blocked lookup). Click Retry to try again.') {
    return {
      ok: false,
      status: STATUS.ERROR,
      reason: 'unresolved_challenge',
      message,
    };
  }

  /**
   * Fetch and parse a Letterboxd film page (supporting /film/<slug>/, /imdb/<id>/, /tmdb/<id>/).
   * Distinguishes 404 (not found on Letterboxd) from auth/challenge/network errors.
   */
  async function fetchFilmFromUrl(url, knownFilm = null) {
    const req = await requestText(url, { method: 'GET' });
    if (!req.ok) {
      return {
        ok: false,
        status: STATUS.ERROR,
        reason: req.errorKind,
        message: req.message,
      };
    }

    const { response, bodyText } = req;
    const blocked = classifyHttpOrChallengeFailure(response, bodyText);
    if (blocked) {
      if (blocked.status === STATUS.CHALLENGE_REQUIRED) {
        const directSlug = extractFilmSlugFromUrl(url);
        if (directSlug) {
          return {
            ...blocked,
            film: {
              slug: directSlug,
              productionUid: knownFilm?.productionUid || null,
              title: knownFilm?.title || directSlug,
              year: knownFilm?.year ?? null,
              url: `${URLS.FILM_BASE}${directSlug}/`,
            },
          };
        }
        return unresolvedChallengeError();
      }
      return blocked;
    }

    if (response.status === 404) {
      return {
        ok: false,
        status: STATUS.NOT_FOUND,
        reason: 'http_404',
        message: 'Film not found on Letterboxd.',
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        status: STATUS.ERROR,
        reason: `http_${response.status}`,
        message: `Letterboxd returned HTTP ${response.status}.`,
      };
    }

    const parsed = parseFilmPageHtml(bodyText, response.url || url, response.headers);
    if (!parsed.ok) {
      return {
        ok: false,
        status: STATUS.NOT_FOUND,
        reason: parsed.reason,
        message: 'Could not verify a Letterboxd film page.',
      };
    }

    return { ok: true, film: parsed };
  }

  /**
   * Tier 4 fallback: query Letterboxd autocomplete (and search HTML fallback) by title + year.
   */
  async function resolveByTitleAndYear(query) {
    const searchUrl = `${URLS.ORIGIN}/s/autocompletefilm?q=${encodeURIComponent(query.title)}`;
    let candidates = [];

    const autoReq = await requestText(searchUrl, {
      method: 'GET',
      headers: { Accept: 'application/json, text/plain, */*' },
    });

    if (!autoReq.ok) {
      return {
        ok: false,
        status: STATUS.ERROR,
        reason: autoReq.errorKind,
        message: autoReq.message,
      };
    }

    const blocked = classifyHttpOrChallengeFailure(autoReq.response, autoReq.bodyText);
    if (blocked) {
      return blocked.status === STATUS.CHALLENGE_REQUIRED ? unresolvedChallengeError() : blocked;
    }

    if (autoReq.response.ok) {
      try {
        const json = JSON.parse(autoReq.bodyText);
        candidates = parseAutocompleteCandidates(json);
      } catch {
        candidates = [];
      }
    }

    // Secondary fallback to HTML search if autocomplete returned no usable candidates
    if (candidates.length === 0) {
      const searchQuery = query.year ? `${query.title} ${query.year}` : query.title;
      const htmlSearchUrl = `${URLS.SEARCH_FILMS_BASE}${encodeURIComponent(searchQuery)}/`;
      const htmlReq = await requestText(htmlSearchUrl, { method: 'GET' });
      if (!htmlReq.ok) {
        return {
          ok: false,
          status: STATUS.ERROR,
          reason: htmlReq.errorKind,
          message: htmlReq.message,
        };
      }
      const htmlBlocked = classifyHttpOrChallengeFailure(htmlReq.response, htmlReq.bodyText);
      if (htmlBlocked) {
        return htmlBlocked.status === STATUS.CHALLENGE_REQUIRED ? unresolvedChallengeError() : htmlBlocked;
      }
      if (htmlReq.response.ok) {
        candidates = parseSearchFilmsHtml(htmlReq.bodyText);
      }
    }

    const selection = scoreAndSelectCandidate(candidates, query);
    if (selection.confidence === 'none' || !selection.best) {
      return {
        ok: false,
        status: STATUS.NOT_FOUND,
        reason: selection.reason,
        message: 'No matching film found on Letterboxd.',
      };
    }

    const knownCandidate = selection.confidence === 'high' ? selection.best : null;
    const filmRes = await fetchFilmFromUrl(`${URLS.FILM_BASE}${selection.best.slug}/`, knownCandidate);
    if (!filmRes.ok) {
      if (filmRes.status === STATUS.CHALLENGE_REQUIRED && selection.confidence !== 'high') {
        return unresolvedChallengeError();
      }
      return filmRes;
    }

    return {
      ok: true,
      film: filmRes.film,
      confidence: selection.confidence,
      matchedBy: 'title_year_search',
      matchReason: selection.reason,
      alternatives: selection.alternatives || [],
    };
  }

  /**
   * 4-tier film resolution waterfall:
   * 1) Direct Letterboxd slug -> 2) IMDb ID -> 3) TMDB ID -> 4) Title + Year search.
   */
  async function resolveFilm(query) {
    if (!query || (!query.letterboxdSlug && !query.imdbId && !query.tmdbId && !query.title)) {
      return {
        ok: false,
        status: STATUS.ERROR,
        reason: 'invalid_query',
        message: 'Missing movie identifiers or title.',
      };
    }

    // Tier 1: Direct Letterboxd slug
    if (query.letterboxdSlug) {
      const slug = extractFilmSlugFromUrl(`/film/${query.letterboxdSlug}/`) || query.letterboxdSlug;
      const res = await fetchFilmFromUrl(`${URLS.FILM_BASE}${encodeURIComponent(slug)}/`);
      if (res.ok) {
        return { ok: true, film: res.film, confidence: 'high', matchedBy: 'letterboxd_slug' };
      }
      if (res.status !== STATUS.NOT_FOUND) {
        return res;
      }
    }

    // Tier 2: IMDb ID redirect
    if (query.imdbId && /^tt\d+$/i.test(query.imdbId)) {
      const res = await fetchFilmFromUrl(`${URLS.IMDB_BASE}${encodeURIComponent(query.imdbId)}/`);
      if (res.ok) {
        const yearDiff =
          Number.isInteger(query.year) && Number.isInteger(res.film.year)
            ? Math.abs(query.year - res.film.year)
            : 0;
        return {
          ok: true,
          film: res.film,
          confidence: yearDiff >= 3 ? 'low' : 'high',
          matchedBy: 'imdb_id',
          matchReason: yearDiff >= 3 ? 'year_mismatch_with_imdb' : 'exact_imdb_id',
        };
      }
      if (res.status !== STATUS.NOT_FOUND) {
        return res;
      }
    }

    // Tier 3: TMDB ID redirect
    if (query.tmdbId && /^\d+$/.test(String(query.tmdbId))) {
      const res = await fetchFilmFromUrl(`${URLS.TMDB_BASE}${encodeURIComponent(String(query.tmdbId))}/`);
      if (res.ok) {
        const yearDiff =
          Number.isInteger(query.year) && Number.isInteger(res.film.year)
            ? Math.abs(query.year - res.film.year)
            : 0;
        return {
          ok: true,
          film: res.film,
          confidence: yearDiff >= 3 ? 'low' : 'high',
          matchedBy: 'tmdb_id',
          matchReason: yearDiff >= 3 ? 'year_mismatch_with_tmdb' : 'exact_tmdb_id',
        };
      }
      if (res.status !== STATUS.NOT_FOUND) {
        return res;
      }
    }

    // Tier 4: Title + Year fallback
    if (query.title) {
      return resolveByTitleAndYear(query);
    }

    return {
      ok: false,
      status: STATUS.NOT_FOUND,
      reason: 'all_tiers_exhausted',
      message: 'Film not found on Letterboxd.',
    };
  }

  /**
   * Resolve a Google Search movie query and check its live Letterboxd watchlist/watched state
   * via the first-party Letterboxd tab bridge (never falling back to service-worker POSTs).
   */
  async function checkMovieStatus(movieQuery, options = {}) {
    const cacheKey = buildQueryCacheKey(movieQuery || {});
    let resolved;

    const cached = await readCachedResolution(cacheKey);
    if (cached) {
      const freshFilmRes = await fetchFilmFromUrl(`${URLS.FILM_BASE}${cached.slug}/`, cached);
      if (freshFilmRes.ok) {
        resolved = {
          ok: true,
          film: freshFilmRes.film,
          confidence: 'high',
          matchedBy: 'session_cache',
        };
      } else if (freshFilmRes.status !== STATUS.NOT_FOUND) {
        return freshFilmRes;
      }
    }

    if (!resolved) {
      resolved = await resolveFilm(movieQuery);
      if (!resolved.ok) {
        return resolved;
      }
      if (resolved.confidence === 'high' && cacheKey) {
        await writeCachedResolution(cacheKey, resolved.film);
      }
    }

    const { film, confidence, matchedBy, matchReason, alternatives } = resolved;

    const metadata = await bridgeClient.checkMetadata(film.productionUid);
    debugLog('letterboxd-client', 'checked movie status', {
      slug: film.slug,
      matchedBy,
      status: metadata?.status ?? (metadata?.ok ? 'ok' : null),
      reason: metadata?.reason ?? null,
    });
    if (!metadata.ok) {
      // If no usable bridge tab is open and the film page itself showed loggedOut, prefer AUTH_REQUIRED.
      if (metadata.reason === 'no_letterboxd_tab' && film.loggedIn === false) {
        return {
          ok: false,
          status: STATUS.AUTH_REQUIRED,
          film: normalizeFilmResult(film),
          confidence,
          matchedBy,
          message: 'Sign in to Letterboxd in Chrome to add films to your watchlist.',
        };
      }
      return {
        ...metadata,
        film: normalizeFilmResult(film),
      };
    }

    const filmSummary = normalizeFilmResult(film, {
      confidence,
      matchedBy,
      matchReason: matchReason || null,
      alternatives: alternatives || [],
      isInWatchlist: Boolean(metadata.isInWatchlist),
      isWatched: Boolean(metadata.isWatched),
    });

    if (confidence === 'low' && !options.allowLowConfidence) {
      return {
        ok: true,
        status: STATUS.LOW_CONFIDENCE,
        film: filmSummary,
        isInWatchlist: Boolean(metadata.isInWatchlist),
        isWatched: Boolean(metadata.isWatched),
        message: `Confirm match: ${film.title}${film.year ? ` (${film.year})` : ''}?`,
      };
    }

    if (metadata.isInWatchlist) {
      return {
        ok: true,
        status: STATUS.IN_WATCHLIST,
        film: filmSummary,
        isInWatchlist: true,
        isWatched: Boolean(metadata.isWatched),
      };
    }

    if (metadata.isWatched) {
      return {
        ok: true,
        status: STATUS.WATCHED,
        film: filmSummary,
        isInWatchlist: false,
        isWatched: true,
      };
    }

    return {
      ok: true,
      status: STATUS.READY,
      film: filmSummary,
      isInWatchlist: false,
      isWatched: false,
    };
  }

  /**
   * Add a resolved film to the user's watchlist via the first-party Letterboxd tab bridge.
   */
  async function addFilmToWatchlist(payload) {
    if (!payload || !payload.slug) {
      return {
        ok: false,
        status: STATUS.ERROR,
        reason: 'missing_film_slug',
        message: 'Missing resolved film slug.',
      };
    }

    if (payload.confidence === 'low' && !payload.confirmedLowConfidence) {
      return {
        ok: false,
        status: STATUS.LOW_CONFIDENCE,
        reason: 'confirmation_required',
        message: 'Please confirm this movie match before adding it to your watchlist.',
      };
    }

    // Re-fetch live film page to confirm slug, productionUid, and title/year
    const slug = extractFilmSlugFromUrl(`/film/${payload.slug}/`) || payload.slug;
    const filmRes = await fetchFilmFromUrl(`${URLS.FILM_BASE}${encodeURIComponent(slug)}/`, {
      productionUid: payload.productionUid,
      title: payload.title,
      year: payload.year,
    });
    if (!filmRes.ok) {
      return filmRes;
    }

    const { film } = filmRes;
    const lid = film.lid || payload.lid;
    if (!lid) {
      return {
        ok: false,
        status: STATUS.ERROR,
        reason: 'missing_film_lid',
        film: normalizeFilmResult(film),
        message: 'Could not identify the Letterboxd film ID for watchlist mutation.',
      };
    }

    debugLog('letterboxd-client', 'adding film via bridge', {
      title: film.title,
      productionUid: film.productionUid,
      lid,
    });

    const bridgeAdd = await bridgeClient.addFilm(film.productionUid, lid);
    if (!bridgeAdd.ok) {
      if (bridgeAdd.reason === 'no_letterboxd_tab' && film.loggedIn === false) {
        return {
          ok: false,
          status: STATUS.AUTH_REQUIRED,
          film: normalizeFilmResult(film),
          message: 'Your Letterboxd session is signed out. Please sign in and retry.',
        };
      }
      return {
        ...bridgeAdd,
        film: normalizeFilmResult(film),
      };
    }

    // Never report success unless bridge verification explicitly confirmed persistence
    if (bridgeAdd.verified !== true || bridgeAdd.isInWatchlist !== true) {
      return {
        ok: false,
        status: STATUS.ERROR,
        reason: 'verification_failed',
        film: normalizeFilmResult(film),
        message: 'QuickAdd could not confirm that the film was saved to your watchlist. Please retry.',
      };
    }

    if (bridgeAdd.alreadyInWatchlist) {
      return {
        ok: true,
        status: STATUS.IN_WATCHLIST,
        alreadyInWatchlist: true,
        verified: true,
        film: normalizeFilmResult(film, {
          isInWatchlist: true,
          isWatched: Boolean(bridgeAdd.isWatched),
        }),
        message: `${film.title}${film.year ? ` (${film.year})` : ''} is already in your watchlist.`,
      };
    }

    return {
      ok: true,
      status: STATUS.ADDED,
      alreadyInWatchlist: false,
      verified: true,
      film: normalizeFilmResult(film, {
        isInWatchlist: true,
        isWatched: Boolean(bridgeAdd.isWatched),
      }),
      messages: bridgeAdd.messages || [],
      message: `Added ${film.title}${film.year ? ` (${film.year})` : ''} to your Letterboxd watchlist.`,
    };
  }

  return {
    resolveFilm,
    checkMovieStatus,
    addFilmToWatchlist,
  };
}

const defaultClient = createLetterboxdClient();

export const checkMovieStatus = (movieQuery, options) =>
  defaultClient.checkMovieStatus(movieQuery, options);

export const addFilmToWatchlist = (payload) =>
  defaultClient.addFilmToWatchlist(payload);
