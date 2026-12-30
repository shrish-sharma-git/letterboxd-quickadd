/**
 * Pure, DOM-free parsers and candidate matchers for Letterboxd HTML and JSON payloads.
 * Designed for MV3 service workers (no DOMParser dependency) and deterministic unit testing.
 */

const HTML_ENTITY_MAP = Object.freeze({
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#34;': '"',
  '&#034;': '"',
  '&#39;': "'",
  '&#039;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
});

export function decodeHtmlEntities(text) {
  if (typeof text !== 'string') {
    return '';
  }
  return text.replace(/&(?:amp|lt|gt|quot|apos|nbsp|#0?34|#0?39);/gi, (match) => {
    const key = match.toLowerCase();
    return HTML_ENTITY_MAP[key] ?? match;
  });
}

const ACTIVE_CHALLENGE_PATH_RE = /\/cdn-cgi\/challenge-platform\/[^\s'"]*orchestrate\/chl_page/i;

/**
 * Detect Cloudflare managed/Turnstile challenge pages or WAF blocks.
 * Explicitly ignores passive `/cdn-cgi/challenge-platform/scripts/jsd/main.js` telemetry
 * embedded on normal HTTP 200 Letterboxd pages.
 */
export function isCloudflareChallenge({ status = 200, headers = null, bodyText = '' } = {}) {
  const cfMitigated = headers && typeof headers.get === 'function' ? headers.get('cf-mitigated') : null;
  if (cfMitigated && cfMitigated.toLowerCase() === 'challenge') {
    return true;
  }

  if (typeof bodyText === 'string' && bodyText.length > 0) {
    if (
      bodyText.includes('window._cf_chl_opt') ||
      ACTIVE_CHALLENGE_PATH_RE.test(bodyText) ||
      /<title>\s*(?:Just a moment\.\.\.|Attention Required!\s*\|)/i.test(bodyText) ||
      /id=["']challenge-(?:form|error-text)["']/i.test(bodyText)
    ) {
      return true;
    }
  }

  // Only treat bare 403/503 as Cloudflare if body hints at Cloudflare; plain 403 JSON/app errors are handled separately.
  if ((status === 403 || status === 503) && typeof bodyText === 'string') {
    if (/cloudflare/i.test(bodyText) && /challenge|attention required|enable javascript and cookies/i.test(bodyText)) {
      return true;
    }
  }

  return false;
}

/**
 * Extract `/film/<slug>/` slug from a Letterboxd URL or path.
 */
export function extractFilmSlugFromUrl(urlOrPath) {
  if (typeof urlOrPath !== 'string') {
    return null;
  }
  const match = urlOrPath.match(/(?:https?:\/\/letterboxd\.com)?\/film\/([a-z0-9-]+)(?:\/|$|\?|#)/i);
  return match ? match[1].toLowerCase() : null;
}

/**
 * Extract title and optional 4-digit release year from strings like "Inception (2010)".
 */
export function parseTitleAndYear(rawTitle) {
  if (typeof rawTitle !== 'string') {
    return { title: '', year: null };
  }
  const cleaned = decodeHtmlEntities(rawTitle).replace(/\s+/g, ' ').trim();
  const yearMatch = cleaned.match(/^(.*?)\s*\((\d{4})\)\s*$/);
  if (yearMatch) {
    return {
      title: yearMatch[1].trim(),
      year: Number.parseInt(yearMatch[2], 10),
    };
  }
  return { title: cleaned, year: null };
}

/**
 * Extract the non-empty CSRF token from Letterboxd HTML.
 * Note: Letterboxd initializes `supermodelCSRF = ""` first and sets the real token later in the page.
 */
export function extractCsrfFromHtml(html) {
  if (typeof html !== 'string' || !html) {
    return null;
  }
  const matches = [...html.matchAll(/supermodelCSRF\s*=\s*['"]([a-zA-Z0-9_-]{8,})['"]/g)];
  if (matches.length > 0) {
    return matches[matches.length - 1][1];
  }

  // Fallback: meta/input CSRF if Letterboxd alters inline script format
  const inputMatch = html.match(/name=["']__csrf["'][^>]*value=["']([a-zA-Z0-9_-]{8,})["']/i);
  if (inputMatch && inputMatch[1] !== 'placeholder') {
    return inputMatch[1];
  }

  return null;
}

/**
 * Parse a Letterboxd film HTML page into verified metadata.
 */
export function parseFilmPageHtml(html, finalUrl = '', headers = null) {
  if (typeof html !== 'string' || !html.trim()) {
    return { ok: false, reason: 'empty_html' };
  }

  const canonicalMatch = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i);
  const canonicalUrl = canonicalMatch ? canonicalMatch[1] : finalUrl;
  const slug = extractFilmSlugFromUrl(canonicalUrl) || extractFilmSlugFromUrl(finalUrl);

  // Production UID (e.g. `film:34722`) and Letterboxd short ID (`lid`, e.g. `29tY`)
  let productionUid = null;
  let lid = null;

  const headerLid =
    headers && typeof headers.get === 'function' ? headers.get('x-letterboxd-identifier') : null;
  if (headerLid && /^[a-zA-Z0-9_-]{2,20}$/.test(headerLid.trim())) {
    lid = headerLid.trim();
  }

  const bxdUidMatch = html.match(/viewingable\.uid\s*=\s*['"](film:\d+)['"]/i);
  const panelUidMatch = html.match(/data-production-uid=["'](film:\d+)["']/i);
  const metaUidMatch = html.match(/name=["']production:identifier["'][^>]*content=["']([^"']+)["']/i);

  if (bxdUidMatch) {
    productionUid = bxdUidMatch[1];
  } else if (panelUidMatch) {
    productionUid = panelUidMatch[1];
  }

  if (metaUidMatch) {
    try {
      const parsedMeta = JSON.parse(decodeHtmlEntities(metaUidMatch[1]));
      if (!productionUid && parsedMeta && typeof parsedMeta.uid === 'string' && parsedMeta.uid.startsWith('film:')) {
        productionUid = parsedMeta.uid;
      }
      if (!lid && parsedMeta && typeof parsedMeta.lid === 'string' && /^[a-zA-Z0-9_-]{2,20}$/.test(parsedMeta.lid)) {
        lid = parsedMeta.lid;
      }
    } catch {
      // Ignore malformed meta JSON
    }
  }

  if (!lid) {
    const analyticLidMatch = html.match(/analytic_params\[['"]film_id['"]\]\s*=\s*['"]([a-zA-Z0-9_-]{2,20})['"]/);
    if (analyticLidMatch) {
      lid = analyticLidMatch[1];
    }
  }

  if (!lid && productionUid) {
    const posteredMatches = html.matchAll(/data-postered-identifier=["']([^"']+)["']/gi);
    for (const m of posteredMatches) {
      try {
        const obj = JSON.parse(decodeHtmlEntities(m[1]));
        if (obj?.uid === productionUid && typeof obj?.lid === 'string' && /^[a-zA-Z0-9_-]{2,20}$/.test(obj.lid)) {
          lid = obj.lid;
          break;
        }
      } catch {
        // Ignore malformed JSON
      }
    }
  }

  const viewingableTypeMatch = html.match(/viewingable\.type\s*=\s*['"]([a-z]+)['"]/i);
  const isFilmType =
    Boolean(slug) &&
    (!viewingableTypeMatch || viewingableTypeMatch[1].toLowerCase() === 'film');

  if (!isFilmType || !productionUid) {
    return { ok: false, reason: 'not_a_film_page', slug, productionUid };
  }

  // Title & Year: prefer og:title / production:name-and-year over poster cards (page includes similar films)
  const ogTitleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
  const prodNameYearMatch = html.match(/<meta[^>]+name=["']production:name-and-year["'][^>]+content=["']([^"']+)["']/i);
  const h1Match = html.match(/<h1[^>]*class=["'][^"']*headline-1[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i);

  const rawDisplayTitle =
    (ogTitleMatch && ogTitleMatch[1]) ||
    (prodNameYearMatch && prodNameYearMatch[1]) ||
    (h1Match && h1Match[1].replace(/<[^>]+>/g, '')) ||
    '';

  const { title, year } = parseTitleAndYear(rawDisplayTitle);

  // Authentication status from inline `person` object
  let loggedIn = null;
  let username = null;
  const personBlockMatch = html.match(/person\s*=\s*\{([\s\S]{0,400}?)\}/);
  if (personBlockMatch) {
    const block = personBlockMatch[1];
    const loggedInMatch = block.match(/loggedIn\s*:\s*(true|false)/);
    if (loggedInMatch) {
      loggedIn = loggedInMatch[1] === 'true';
    }
    const usernameMatch = block.match(/username\s*:\s*["']([^"']*)["']/);
    if (usernameMatch && usernameMatch[1]) {
      username = usernameMatch[1];
    }
  }

  const csrf = extractCsrfFromHtml(html);

  return {
    ok: true,
    slug,
    productionUid,
    lid,
    title: title || slug,
    year,
    csrf,
    loggedIn,
    username,
    url: `https://letterboxd.com/film/${slug}/`,
  };
}

/**
 * Validate and extract status + CSRF from POST /ajax/letterboxd-metadata/.
 */
export function parseMetadataResponse(json, productionUid) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    return { ok: false, reason: 'malformed_metadata' };
  }

  const hasKnownShape =
    Array.isArray(json.watchlisted) ||
    Array.isArray(json.watched) ||
    Array.isArray(json.liked) ||
    typeof json.csrf === 'string';

  if (!hasKnownShape) {
    return { ok: false, reason: 'unexpected_metadata_shape' };
  }

  const watchlisted = Array.isArray(json.watchlisted) ? json.watchlisted : [];
  const watched = Array.isArray(json.watched) ? json.watched : [];
  const liked = Array.isArray(json.liked) ? json.liked : [];
  const csrf = typeof json.csrf === 'string' && json.csrf.length >= 8 ? json.csrf : null;

  return {
    ok: true,
    isInWatchlist: watchlisted.includes(productionUid),
    isWatched: watched.includes(productionUid),
    isLiked: liked.includes(productionUid),
    csrf,
  };
}

/**
 * Validate JSON response from POST /watchlist/add-films/.
 */
export function parseAddFilmsResponse(json) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    return { ok: false, reason: 'malformed_add_response', messages: [] };
  }

  const messages = Array.isArray(json.messages)
    ? json.messages.filter((m) => typeof m === 'string')
    : [];

  if (json.result !== true) {
    const joined = messages.join(' ').toLowerCase();
    const isAuthError = /sign in|log in|logged in|session|unauthorized/.test(joined);
    const isCsrfError = /csrf|token|security/.test(joined);
    return {
      ok: false,
      reason: isAuthError ? 'auth_required' : isCsrfError ? 'csrf_expired' : 'add_rejected',
      messages,
    };
  }

  return {
    ok: true,
    csrf: typeof json.csrf === 'string' && json.csrf.length >= 8 ? json.csrf : null,
    messages,
  };
}

/**
 * Parse candidate films from /s/autocompletefilm JSON payload.
 */
export function parseAutocompleteCandidates(payload) {
  const items = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload?.results)
        ? payload.results
        : null;

  if (!items) {
    return [];
  }

  const candidates = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const type = typeof item.type === 'string' ? item.type.toLowerCase() : 'film';
    if (type && type !== 'film') {
      continue;
    }

    const slug =
      (typeof item.slug === 'string' && item.slug.trim()) ||
      extractFilmSlugFromUrl(item.url) ||
      extractFilmSlugFromUrl(item.link);
    if (!slug) {
      continue;
    }

    const rawName = item.name || item.title || '';
    const parsed = parseTitleAndYear(rawName);
    const yearValue =
      Number.isInteger(item.releaseYear)
        ? item.releaseYear
        : Number.isInteger(item.year)
          ? item.year
          : /^\d{4}$/.test(String(item.releaseYear || item.year || ''))
            ? Number.parseInt(String(item.releaseYear || item.year), 10)
            : parsed.year;

    const uid = typeof item.uid === 'string' && item.uid.startsWith('film:') ? item.uid : null;
    const directors = Array.isArray(item.directors)
      ? item.directors.map((d) => (typeof d === 'string' ? d : d?.name)).filter(Boolean)
      : typeof item.director === 'string'
        ? [item.director]
        : [];

    candidates.push({
      slug: slug.toLowerCase(),
      title: parsed.title || decodeHtmlEntities(String(rawName)),
      year: yearValue ?? null,
      uid,
      directors,
    });
  }

  return candidates;
}

/**
 * Parse candidate films from /search/films/<query>/ HTML as secondary fallback.
 */
export function parseSearchFilmsHtml(html) {
  if (typeof html !== 'string' || !html) {
    return [];
  }

  const seen = new Set();
  const candidates = [];

  // Match poster/react-component blocks containing data-item-slug or data-film-slug
  const tagRegex = /<(?:div|li|span)[^>]+data-(?:item|film)-slug=["']([a-z0-9-]+)["'][^>]*>/gi;
  for (const match of html.matchAll(tagRegex)) {
    const tag = match[0];
    const slug = match[1].toLowerCase();
    if (seen.has(slug)) {
      continue;
    }
    seen.add(slug);

    const nameMatch = tag.match(/data-(?:item|film)-name=["']([^"']+)["']/i);
    const yearMatch = tag.match(/data-film-release-year=["'](\d{4})["']/i);
    const parsed = parseTitleAndYear(nameMatch ? nameMatch[1] : slug.replace(/-/g, ' '));
    const year = yearMatch ? Number.parseInt(yearMatch[1], 10) : parsed.year;

    candidates.push({
      slug,
      title: parsed.title,
      year: year ?? null,
      uid: null,
      directors: [],
    });
  }

  // Fallback: match <a href="/film/<slug>/">Title</a> links if data attributes were absent
  if (candidates.length === 0) {
    const linkRegex = /<a[^>]+href=["']\/film\/([a-z0-9-]+)\/["'][^>]*>([\s\S]*?)<\/a>/gi;
    for (const match of html.matchAll(linkRegex)) {
      const slug = match[1].toLowerCase();
      if (seen.has(slug)) {
        continue;
      }
      const text = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
      if (!text) {
        continue;
      }
      seen.add(slug);
      const parsed = parseTitleAndYear(text);
      candidates.push({
        slug,
        title: parsed.title,
        year: parsed.year,
        uid: null,
        directors: [],
      });
    }
  }

  return candidates;
}

export function normalizeTitle(title) {
  if (typeof title !== 'string') {
    return '';
  }
  return decodeHtmlEntities(title)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function diceSimilarity(a, b) {
  if (!a || !b) {
    return 0;
  }
  if (a === b) {
    return 1;
  }
  if (a.length < 2 || b.length < 2) {
    return 0;
  }
  const bigramsA = new Map();
  for (let i = 0; i < a.length - 1; i++) {
    const gram = a.slice(i, i + 2);
    bigramsA.set(gram, (bigramsA.get(gram) || 0) + 1);
  }
  let intersection = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const gram = b.slice(i, i + 2);
    const count = bigramsA.get(gram) || 0;
    if (count > 0) {
      bigramsA.set(gram, count - 1);
      intersection++;
    }
  }
  return (2 * intersection) / (a.length - 1 + (b.length - 1));
}

/**
 * Score candidate films against a Google Search movie query and classify match confidence.
 * Never silently selects an ambiguous remake or mismatched year.
 */
export function scoreAndSelectCandidate(candidates, query) {
  if (!Array.isArray(candidates) || candidates.length === 0 || !query?.title) {
    return { confidence: 'none', best: null, reason: 'no_candidates' };
  }

  const targetNorm = normalizeTitle(query.title);
  const targetYear = Number.isInteger(query.year) ? query.year : null;
  const targetDirectorNorm = query.director ? normalizeTitle(query.director) : '';

  const scored = candidates
    .map((candidate) => {
      const candNorm = normalizeTitle(candidate.title);
      const exactTitle = candNorm === targetNorm;
      const similarity = exactTitle ? 1 : diceSimilarity(targetNorm, candNorm);

      let yearScore = 0;
      let yearDelta = null;
      if (targetYear !== null && candidate.year !== null) {
        yearDelta = Math.abs(targetYear - candidate.year);
        if (yearDelta === 0) {
          yearScore = 0.45;
        } else if (yearDelta === 1) {
          yearScore = 0.20;
        } else {
          yearScore = -0.60;
        }
      }

      let directorBonus = 0;
      if (targetDirectorNorm && Array.isArray(candidate.directors) && candidate.directors.length > 0) {
        const hasDirectorMatch = candidate.directors.some((d) => {
          const dNorm = normalizeTitle(d);
          return dNorm && (dNorm === targetDirectorNorm || dNorm.includes(targetDirectorNorm));
        });
        if (hasDirectorMatch) {
          directorBonus = 0.20;
        }
      }

      const totalScore = similarity + yearScore + directorBonus;
      return {
        candidate,
        exactTitle,
        similarity,
        yearDelta,
        directorBonus,
        totalScore,
      };
    })
    .filter((entry) => entry.similarity >= 0.55)
    .sort((a, b) => b.totalScore - a.totalScore);

  if (scored.length === 0) {
    return { confidence: 'none', best: null, reason: 'no_similar_title' };
  }

  const top = scored[0];
  const second = scored[1] || null;

  // Reject clear year mismatches (> 1 year off when both years are known)
  if (top.yearDelta !== null && top.yearDelta > 1) {
    return {
      confidence: 'low',
      best: top.candidate,
      reason: 'year_mismatch',
      alternatives: scored.slice(0, 3).map((s) => s.candidate),
    };
  }

  // Exact title + exact year (with clear lead over runner-up, or director confirmation) -> high confidence
  const closeTie = second && Math.abs(top.totalScore - second.totalScore) < 0.12;
  if (top.exactTitle && top.yearDelta === 0 && !closeTie) {
    return {
      confidence: 'high',
      best: top.candidate,
      reason: 'exact_title_and_year',
    };
  }

  // Exact title when query has NO year: require confirmation safeguard even if a single result appears
  if (top.exactTitle && targetYear === null) {
    const competingExact = scored.filter((s) => s.exactTitle).length > 1;
    return {
      confidence: 'low',
      best: top.candidate,
      reason: competingExact ? 'ambiguous_multiple_years' : 'missing_query_year',
      alternatives: scored.slice(0, 3).map((s) => s.candidate),
    };
  }

  // ±1 year festival release or near-exact title -> require confirmation safeguard
  return {
    confidence: 'low',
    best: top.candidate,
    reason: top.yearDelta === 1 ? 'adjacent_year_match' : closeTie ? 'ambiguous_tie' : 'fuzzy_title_match',
    alternatives: scored.slice(0, 3).map((s) => s.candidate),
  };
}
