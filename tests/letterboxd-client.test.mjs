import test from 'node:test';
import assert from 'node:assert/strict';

import '../shared/constants.js';
import '../content/letterboxd-bridge.js';
import {
  extractCsrfFromHtml,
  isCloudflareChallenge,
  parseAddFilmsResponse,
  parseAutocompleteCandidates,
  parseFilmPageHtml,
  parseMetadataResponse,
  parseSearchFilmsHtml,
  scoreAndSelectCandidate,
} from '../background/letterboxd-parsers.js';
import { createLetterboxdClient } from '../background/letterboxd-client.js';
import { createLetterboxdBridgeClient } from '../background/letterboxd-bridge-client.js';

const { STATUS, URLS, createLetterboxdBridge } = globalThis.LBQA;
const TEST_EXT_ID = 'test-extension-id';

function createBridgedTestClient({ fetchFn, sessionStorage = createMemorySessionStorage(), loggedIn = true } = {}) {
  const bridge = createLetterboxdBridge({
    doc: {
      readyState: 'complete',
      title: 'Letterboxd',
      scripts: [{ textContent: `person = { username: "", loggedIn: ${loggedIn} };` }],
      querySelector: () => null,
      querySelectorAll: () => [],
    },
    extensionId: TEST_EXT_ID,
    fetchFn: (path, opts) => fetchFn(`${URLS.ORIGIN}${path}`, opts),
  });

  const bridgeClient = createLetterboxdBridgeClient({
    tabsApi: {
      query: async () => [{ id: 1, url: 'https://letterboxd.com/film/inception/', status: 'complete', active: true }],
      sendMessage: async (_tabId, msg) => bridge.handleMessage(msg, { id: TEST_EXT_ID }),
    },
  });

  return createLetterboxdClient({ fetchFn, sessionStorage, bridgeClient });
}

function makeFilmHtml({
  slug = 'inception',
  uid = 'film:34722',
  lid = '1skk',
  ogTitle = 'Inception (2010)',
  loggedIn = true,
  username = 'shrish',
  csrf = '48a447d2b012dfa6b7d9',
} = {}) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <link rel="canonical" href="https://letterboxd.com/film/${slug}/">
  <meta property="og:title" content="${ogTitle}">
  <script>
    var configuration = {}, supermodelCSRF = "",
    person = {
      username: "${username}",
      loggedIn: ${loggedIn}
    };
    ${csrf ? `supermodelCSRF = '${csrf}';` : ''}
    var analytic_params = {};
    ${lid ? `analytic_params['film_id'] = '${lid}';` : ''}
  </script>
  <script type="text/javascript">
    (function(data) {
      data.viewingable = data.viewingable || {};
      data.viewingable.uid = '${uid}';
      data.viewingable.type = 'film';
    })(window.__BXD_DATA = window.__BXD_DATA || {});
  </script>
</head>
<body>
  <section id="userpanel" class="actions-panel" data-production-uid="${uid}"></section>
  <div class="similar-films">
    <div class="react-component" data-item-name="Tenet (2020)" data-item-slug="tenet"></div>
  </div>
</body>
</html>`;
}

function makeResponse({
  status = 200,
  url = 'https://letterboxd.com/film/inception/',
  body = '',
  headers = { 'content-type': 'application/json' },
} = {}) {
  const headerMap = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    ok: status >= 200 && status < 300,
    status,
    url,
    headers: {
      get(name) {
        return headerMap.get(name.toLowerCase()) ?? null;
      },
    },
    async text() {
      return typeof body === 'string' ? body : JSON.stringify(body);
    },
  };
}

function createMemorySessionStorage() {
  const store = new Map();
  return {
    async get(key) {
      return store.has(key) ? { [key]: store.get(key) } : {};
    },
    async set(obj) {
      for (const [k, v] of Object.entries(obj)) {
        store.set(k, v);
      }
    },
    entries() {
      return [...store.entries()];
    },
  };
}

test('parseFilmPageHtml extracts main film, ignores empty supermodelCSRF placeholder, and ignores similar films', () => {
  const html = makeFilmHtml();
  const parsed = parseFilmPageHtml(html, 'https://letterboxd.com/film/inception/');
  assert.equal(parsed.ok, true);
  assert.equal(parsed.slug, 'inception');
  assert.equal(parsed.productionUid, 'film:34722');
  assert.equal(parsed.title, 'Inception');
  assert.equal(parsed.year, 2010);
  assert.equal(parsed.csrf, '48a447d2b012dfa6b7d9');
  assert.equal(parsed.loggedIn, true);
  assert.equal(parsed.username, 'shrish');
});

test('extractCsrfFromHtml returns null when only placeholder exists and rejects form placeholder', () => {
  assert.equal(extractCsrfFromHtml('supermodelCSRF = ""; <input name="__csrf" value="placeholder">'), null);
});

test('parseMetadataResponse and parseAddFilmsResponse reject malformed payloads', () => {
  assert.equal(parseMetadataResponse(null, 'film:34722').ok, false);
  assert.equal(parseMetadataResponse([], 'film:34722').ok, false);
  assert.equal(parseMetadataResponse({ foo: 'bar' }, 'film:34722').ok, false);

  const validMeta = parseMetadataResponse(
    { watchlisted: ['film:34722'], watched: [], liked: [], csrf: 'freshcsrf123' },
    'film:34722'
  );
  assert.equal(validMeta.ok, true);
  assert.equal(validMeta.isInWatchlist, true);
  assert.equal(validMeta.isWatched, false);
  assert.equal(validMeta.csrf, 'freshcsrf123');

  assert.equal(parseAddFilmsResponse(null).ok, false);
  assert.equal(parseAddFilmsResponse({ result: false, messages: ['Please sign in'] }).reason, 'auth_required');
  assert.equal(parseAddFilmsResponse({ result: false, messages: ['Invalid CSRF token'] }).reason, 'csrf_expired');
});

test('isCloudflareChallenge detects Turnstile/managed challenge markers and ignores passive jsd telemetry', () => {
  assert.equal(
    isCloudflareChallenge({ status: 403, bodyText: '<title>Just a moment...</title><script>window._cf_chl_opt={}</script>' }),
    true
  );
  assert.equal(
    isCloudflareChallenge({
      status: 403,
      bodyText: '<script src="/cdn-cgi/challenge-platform/h/g/orchestrate/chl_page/v1?ray=abc"></script>',
    }),
    true
  );
  assert.equal(
    isCloudflareChallenge({ status: 403, headers: new Map([['cf-mitigated', 'challenge']]), bodyText: '' }),
    true
  );
  assert.equal(isCloudflareChallenge({ status: 403, bodyText: '{"error":"unauthorized"}' }), false);

  // Regression: passive jsd/main.js script on normal 200 OK Letterboxd film HTML must NOT trigger false positive
  const normalHtmlWithJsd =
    makeFilmHtml() +
    `<script>(function(){var u='/cdn-cgi/challenge-platform/scripts/jsd/main.js?ray=a7219b36';})();</script>`;
  assert.equal(isCloudflareChallenge({ status: 200, bodyText: normalHtmlWithJsd }), false);
});

test('scoreAndSelectCandidate distinguishes remakes and flags ambiguous/missing-year matches as low confidence', () => {
  const candidates = [
    { slug: 'dune', title: 'Dune', year: 1984, uid: 'film:1', directors: ['David Lynch'] },
    { slug: 'dune-2021', title: 'Dune', year: 2021, uid: 'film:2', directors: ['Denis Villeneuve'] },
  ];

  const exact = scoreAndSelectCandidate(candidates, { title: 'Dune', year: 2021 });
  assert.equal(exact.confidence, 'high');
  assert.equal(exact.best.slug, 'dune-2021');

  const noYear = scoreAndSelectCandidate(candidates, { title: 'Dune', year: null });
  assert.equal(noYear.confidence, 'low');
  assert.equal(noYear.reason, 'ambiguous_multiple_years');

  const wrongYear = scoreAndSelectCandidate([candidates[0]], { title: 'Dune', year: 2021 });
  assert.equal(wrongYear.confidence, 'low');
  assert.equal(wrongYear.reason, 'year_mismatch');

  const none = scoreAndSelectCandidate(candidates, { title: 'Completely Different Movie', year: 2021 });
  assert.equal(none.confidence, 'none');
});

test('parseAutocompleteCandidates and parseSearchFilmsHtml parse representative responses', () => {
  const auto = parseAutocompleteCandidates([
    { type: 'film', name: 'Dune', releaseYear: 2021, slug: 'dune-2021', uid: 'film:617988' },
    { type: 'person', name: 'Denis Villeneuve', slug: 'denis-villeneuve' },
  ]);
  assert.equal(auto.length, 1);
  assert.equal(auto[0].slug, 'dune-2021');
  assert.equal(auto[0].year, 2021);

  const html = `
    <ul class="results">
      <li><div class="react-component" data-item-slug="dune-2021" data-item-name="Dune (2021)"></div></li>
      <li><div class="react-component" data-item-slug="dune" data-item-name="Dune (1984)"></div></li>
    </ul>`;
  const parsedHtml = parseSearchFilmsHtml(html);
  assert.equal(parsedHtml.length, 2);
  assert.equal(parsedHtml[0].slug, 'dune-2021');
  assert.equal(parsedHtml[0].year, 2021);
});

test('resolution waterfall falls through IMDb 404 -> TMDB 404 -> title/year search', async () => {
  const calls = [];
  const client = createBridgedTestClient({
    fetchFn: async (url) => {
      calls.push(url);
      if (url.includes('/imdb/tt9999999/')) {
        return makeResponse({ status: 404, url, body: 'Not found' });
      }
      if (url.includes('/tmdb/999999/')) {
        return makeResponse({ status: 404, url, body: 'Not found' });
      }
      if (url.includes('/s/autocompletefilm')) {
        return makeResponse({
          status: 200,
          url,
          body: [{ type: 'film', name: 'Inception', releaseYear: 2010, slug: 'inception' }],
        });
      }
      if (url === 'https://letterboxd.com/film/inception/') {
        return makeResponse({ status: 200, url, body: makeFilmHtml() });
      }
      if (url === URLS.METADATA_ENDPOINT) {
        return makeResponse({
          status: 200,
          url,
          body: { watchlisted: [], watched: ['film:34722'], liked: [], csrf: 'metaCsrf123' },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  const res = await client.checkMovieStatus({
    title: 'Inception',
    year: 2010,
    imdbId: 'tt9999999',
    tmdbId: '999999',
  });

  assert.equal(res.ok, true);
  assert.equal(res.status, STATUS.WATCHED);
  assert.equal(res.film.slug, 'inception');
  assert.equal(res.film.matchedBy, 'title_year_search');
  assert.ok(calls.some((u) => u.includes('/imdb/tt9999999/')));
  assert.ok(calls.some((u) => u.includes('/tmdb/999999/')));
  assert.ok(calls.some((u) => u.includes('/s/autocompletefilm')));
});

test('low-confidence safeguard requires confirmation before adding', async () => {
  let addPatchCalled = false;
  let inWatchlist = false;
  const client = createBridgedTestClient({
    fetchFn: async (url) => {
      if (url.includes('/s/autocompletefilm')) {
        return makeResponse({
          status: 200,
          url,
          body: [
            { type: 'film', name: 'Dune', releaseYear: 2021, slug: 'dune-2021' },
            { type: 'film', name: 'Dune', releaseYear: 1984, slug: 'dune' },
          ],
        });
      }
      if (url === 'https://letterboxd.com/film/dune-2021/') {
        return makeResponse({
          status: 200,
          url,
          body: makeFilmHtml({ slug: 'dune-2021', uid: 'film:617988', lid: 't2kL', ogTitle: 'Dune (2021)' }),
          headers: { 'content-type': 'text/html' },
        });
      }
      if (url === URLS.METADATA_ENDPOINT) {
        return makeResponse({
          status: 200,
          url,
          body: { watchlisted: inWatchlist ? ['film:617988'] : [], watched: [], csrf: 'metaCsrf999' },
        });
      }
      if (url === 'https://letterboxd.com/api/v0/me/watchlist/t2kL') {
        addPatchCalled = true;
        inWatchlist = true;
        return makeResponse({ status: 200, url, body: { inWatchlist: true } });
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  // Search without year -> low confidence
  const checkRes = await client.checkMovieStatus({ title: 'Dune' });
  assert.equal(checkRes.ok, true);
  assert.equal(checkRes.status, STATUS.LOW_CONFIDENCE);

  // Unconfirmed add must be blocked
  const blockedAdd = await client.addFilmToWatchlist({ slug: 'dune-2021', confidence: 'low' });
  assert.equal(blockedAdd.ok, false);
  assert.equal(blockedAdd.status, STATUS.LOW_CONFIDENCE);
  assert.equal(addPatchCalled, false);

  // Confirmed add proceeds
  const confirmedAdd = await client.addFilmToWatchlist({
    slug: 'dune-2021',
    confidence: 'low',
    confirmedLowConfidence: true,
  });
  assert.equal(confirmedAdd.ok, true);
  assert.equal(confirmedAdd.status, STATUS.ADDED);
  assert.equal(confirmedAdd.verified, true);
  assert.equal(addPatchCalled, true);
});

test('addFilmToWatchlist prevents duplicate POST if film is already watchlisted and never stores CSRF', async () => {
  const sessionStorage = createMemorySessionStorage();
  let addPostCalled = false;

  const client = createBridgedTestClient({
    sessionStorage,
    fetchFn: async (url) => {
      if (url === 'https://letterboxd.com/imdb/tt1375666/' || url === 'https://letterboxd.com/film/inception/') {
        return makeResponse({
          status: 200,
          url: 'https://letterboxd.com/film/inception/',
          body: makeFilmHtml(),
        });
      }
      if (url === URLS.METADATA_ENDPOINT) {
        return makeResponse({
          status: 200,
          url,
          body: { watchlisted: ['film:34722'], watched: [], csrf: 'secretCsrfToken123' },
        });
      }
      if (url === URLS.ADD_FILMS_ENDPOINT) {
        addPostCalled = true;
        return makeResponse({ status: 200, url, body: { result: true } });
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  const checkRes = await client.checkMovieStatus({ title: 'Inception', year: 2010, imdbId: 'tt1375666' });
  assert.equal(checkRes.status, STATUS.IN_WATCHLIST);

  const addRes = await client.addFilmToWatchlist({ slug: 'inception', confidence: 'high' });
  assert.equal(addRes.ok, true);
  assert.equal(addRes.status, STATUS.IN_WATCHLIST);
  assert.equal(addRes.alreadyInWatchlist, true);
  assert.equal(addPostCalled, false);

  // Verify session cache never stores csrf, cookies, or username
  const cachedEntries = sessionStorage.entries();
  assert.equal(cachedEntries.length, 1);
  const [, cachedValue] = cachedEntries[0];
  assert.equal('csrf' in cachedValue, false);
  assert.equal('username' in cachedValue, false);
  assert.equal('cookie' in cachedValue, false);
});

test('explicit error handling for missing CSRF, logged-out session, Cloudflare challenge, and network errors', async () => {
  // 1. Logged out in HTML (no bridge tab open -> AUTH_REQUIRED)
  const loggedOutClient = createLetterboxdClient({
    bridgeClient: createLetterboxdBridgeClient({
      tabsApi: { query: async () => [], sendMessage: async () => null },
    }),
    fetchFn: async () =>
      makeResponse({
        status: 200,
        url: 'https://letterboxd.com/film/inception/',
        body: makeFilmHtml({ loggedIn: false, username: '' }),
      }),
  });
  const authRes = await loggedOutClient.checkMovieStatus({ letterboxdSlug: 'inception' });
  assert.equal(authRes.ok, false);
  assert.equal(authRes.status, STATUS.AUTH_REQUIRED);

  // 2. Missing CSRF token on add
  const noCsrfClient = createBridgedTestClient({
    fetchFn: async (url) => {
      if (url.includes('/film/inception/')) {
        return makeResponse({ status: 200, url, body: makeFilmHtml({ csrf: '' }) });
      }
      return makeResponse({ status: 200, url, body: { watchlisted: [], watched: [] } });
    },
  });
  const missingCsrfRes = await noCsrfClient.addFilmToWatchlist({ slug: 'inception', confidence: 'high' });
  assert.equal(missingCsrfRes.ok, false);
  assert.equal(missingCsrfRes.status, STATUS.ERROR);
  assert.equal(missingCsrfRes.reason, 'missing_csrf');

  // 3. Cloudflare challenge on metadata
  const cfClient = createBridgedTestClient({
    fetchFn: async (url) => {
      if (url.includes('/film/inception/')) {
        return makeResponse({ status: 200, url, body: makeFilmHtml() });
      }
      return makeResponse({
        status: 403,
        url,
        body: '<title>Just a moment...</title><script>window._cf_chl_opt={}</script>',
      });
    },
  });
  const cfRes = await cfClient.checkMovieStatus({ letterboxdSlug: 'inception' });
  assert.equal(cfRes.ok, false);
  assert.equal(cfRes.status, STATUS.CHALLENGE_REQUIRED);

  // 4. Network error
  const netErrClient = createBridgedTestClient({
    fetchFn: async () => {
      throw new TypeError('Failed to fetch');
    },
  });
  const netRes = await netErrClient.checkMovieStatus({ letterboxdSlug: 'inception' });
  assert.equal(netRes.ok, false);
  assert.equal(netRes.status, STATUS.ERROR);
  assert.equal(netRes.reason, 'network_error');
});

test('regression: unresolved Cloudflare challenge returns ERROR while resolved-film metadata challenge preserves exact film URL', async () => {
  // 1. Unresolved challenge during Tier 4 search -> STATUS.ERROR (unresolved_challenge), no homepage redirect target
  const unresolvedClient = createBridgedTestClient({
    fetchFn: async () =>
      makeResponse({
        status: 403,
        url: 'https://letterboxd.com/s/autocompletefilm?q=Past+Lives',
        body: '<title>Just a moment...</title><script>window._cf_chl_opt={}</script>',
      }),
  });
  const unresolvedRes = await unresolvedClient.checkMovieStatus({ title: 'Past Lives', year: 2023 });
  assert.equal(unresolvedRes.ok, false);
  assert.equal(unresolvedRes.status, STATUS.ERROR);
  assert.equal(unresolvedRes.reason, 'unresolved_challenge');
  assert.equal(unresolvedRes.film, undefined);

  // 2. Resolved film (/film/past-lives/) followed by metadata Cloudflare challenge -> CHALLENGE_REQUIRED with exact film URL preserved
  const resolvedMetaCfClient = createBridgedTestClient({
    fetchFn: async (url) => {
      if (url === 'https://letterboxd.com/imdb/tt13238346/') {
        return makeResponse({
          status: 200,
          url: 'https://letterboxd.com/film/past-lives/',
          body: makeFilmHtml({ slug: 'past-lives', uid: 'film:835433', ogTitle: 'Past Lives (2023)' }),
        });
      }
      if (url === URLS.METADATA_ENDPOINT) {
        return makeResponse({
          status: 403,
          url,
          body: '<title>Just a moment...</title><script>window._cf_chl_opt={}</script>',
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });
  const resolvedMetaRes = await resolvedMetaCfClient.checkMovieStatus({
    title: 'Past Lives',
    year: 2023,
    imdbId: 'tt13238346',
  });
  assert.equal(resolvedMetaRes.ok, false);
  assert.equal(resolvedMetaRes.status, STATUS.CHALLENGE_REQUIRED);
  assert.equal(resolvedMetaRes.film?.slug, 'past-lives');
  assert.equal(resolvedMetaRes.film?.url, 'https://letterboxd.com/film/past-lives/');

  // 3. Direct slug challenge during addFilmToWatchlist still preserves exact film URL
  const directSlugCfClient = createBridgedTestClient({
    fetchFn: async () =>
      makeResponse({
        status: 403,
        url: 'https://letterboxd.com/film/past-lives/',
        body: '<title>Just a moment...</title><script>window._cf_chl_opt={}</script>',
      }),
  });
  const addChallengeRes = await directSlugCfClient.addFilmToWatchlist({
    slug: 'past-lives',
    title: 'Past Lives',
    year: 2023,
    confidence: 'high',
  });
  assert.equal(addChallengeRes.ok, false);
  assert.equal(addChallengeRes.status, STATUS.CHALLENGE_REQUIRED);
  assert.equal(addChallengeRes.film?.url, 'https://letterboxd.com/film/past-lives/');
});

test('regression: parseFilmPageHtml extracts lid and client rejects unverified add responses', async () => {
  const htmlWithoutInlineLid = makeFilmHtml({ slug: 'dune', uid: 'film:51196', lid: '' });
  const parsedFromHeader = parseFilmPageHtml(
    htmlWithoutInlineLid,
    'https://letterboxd.com/film/dune/',
    new Map([['x-letterboxd-identifier', '29tY']])
  );
  assert.equal(parsedFromHeader.ok, true);
  assert.equal(parsedFromHeader.lid, '29tY');

  const unverifiedClient = createLetterboxdClient({
    bridgeClient: {
      checkMetadata: async () => ({ ok: true, isInWatchlist: false, isWatched: false }),
      addFilm: async () => ({ ok: true, added: true, isInWatchlist: true, verified: false }),
    },
    fetchFn: async () =>
      makeResponse({
        status: 200,
        url: 'https://letterboxd.com/film/dune/',
        body: makeFilmHtml({ slug: 'dune', uid: 'film:51196', lid: '29tY', ogTitle: 'Dune (1984)' }),
        headers: { 'content-type': 'text/html' },
      }),
  });

  const addRes = await unverifiedClient.addFilmToWatchlist({ slug: 'dune', confidence: 'high' });
  assert.equal(addRes.ok, false);
  assert.equal(addRes.status, STATUS.ERROR);
  assert.equal(addRes.reason, 'verification_failed');
});
