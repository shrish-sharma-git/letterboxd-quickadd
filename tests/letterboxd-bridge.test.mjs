import test from 'node:test';
import assert from 'node:assert/strict';

import '../shared/constants.js';
import '../content/letterboxd-bridge.js';
import {
  createLetterboxdBridgeClient,
  sortCandidateTabs,
} from '../background/letterboxd-bridge-client.js';
import { createLetterboxdClient } from '../background/letterboxd-client.js';

const { MSG, STATUS, createLetterboxdBridge } = globalThis.LBQA;
const EXT_ID = 'ext-bridge-test';

function makeBridgeDoc({
  readyState = 'complete',
  title = 'Dune (1984) • Letterboxd',
  loggedIn = true,
  csrf = '',
  challenge = false,
} = {}) {
  return {
    readyState,
    title: challenge ? 'Just a moment...' : title,
    scripts: [
      {
        textContent: challenge
          ? 'window._cf_chl_opt = {};'
          : `person = { username: "privateuser", loggedIn: ${loggedIn} }; ${csrf ? `supermodelCSRF = '${csrf}';` : ''}`,
      },
    ],
    querySelector: (sel) => (challenge && sel.includes('challenge-form') ? {} : null),
    querySelectorAll: () => [],
  };
}

function makeJsonResponse(
  body,
  { status = 200, url = 'https://letterboxd.com/', headers = { 'content-type': 'application/json' } } = {}
) {
  const headerMap = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    ok: status >= 200 && status < 300,
    status,
    url,
    headers: {
      get: (n) => headerMap.get(n.toLowerCase()) ?? null,
    },
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

test('letterboxd-bridge validates sender, allowed message types, and productionUid strictly', async () => {
  const bridge = createLetterboxdBridge({
    doc: makeBridgeDoc(),
    extensionId: EXT_ID,
    fetchFn: async () => {
      throw new Error('fetch should not be called on invalid messages');
    },
  });

  // Untrusted sender
  const badSender = await bridge.handleMessage({ type: MSG.BRIDGE_PING }, { id: 'other-ext' });
  assert.equal(badSender.ok, false);

  // Disallowed operation
  const badType = await bridge.handleMessage({ type: 'ARBITRARY_FETCH', payload: {} }, { id: EXT_ID });
  assert.equal(badType.ok, false);

  // Invalid production UID formats
  for (const badUid of ['', '12345', 'user:123', 'film:123;drop', '../film:1', null]) {
    const res = await bridge.handleMessage(
      { type: MSG.BRIDGE_CHECK_METADATA, payload: { productionUid: badUid } },
      { id: EXT_ID }
    );
    assert.equal(res.ok, false);
    assert.match(res.error, /Invalid film production UID/);
  }

  // Invalid lid on BRIDGE_ADD_FILM
  for (const badLid of ['', 'a', '../29tY', 'bad lid', null]) {
    const res = await bridge.handleMessage(
      { type: MSG.BRIDGE_ADD_FILM, payload: { productionUid: 'film:51196', lid: badLid } },
      { id: EXT_ID }
    );
    assert.equal(res.ok, false);
    assert.match(res.error, /Invalid film Letterboxd identifier/);
  }
});

test('letterboxd-bridge uses PATCH /api/v0/me/watchlist/{lid}, verifies persistence, isolates CSRF, and enforces duplicate protection', async () => {
  const fetchCalls = [];
  let inWatchlist = false;

  const bridge = createLetterboxdBridge({
    doc: makeBridgeDoc({ loggedIn: true }),
    extensionId: EXT_ID,
    fetchFn: async (path, opts) => {
      fetchCalls.push({ path, opts });
      if (path === '/ajax/letterboxd-metadata/') {
        return makeJsonResponse({
          watchlisted: inWatchlist ? ['film:51196'] : [],
          watched: [],
          liked: [],
          csrf: 'sensitiveCsrfToken999',
        });
      }
      if (path === '/api/v0/me/watchlist/29tY') {
        assert.equal(opts.method, 'PATCH');
        assert.equal(opts.headers['X-CSRF-TOKEN'], 'sensitiveCsrfToken999');
        assert.equal(opts.headers['Content-Type'], 'application/json; charset=UTF-8');
        assert.equal(opts.body, JSON.stringify({ inWatchlist: true }));
        inWatchlist = true;
        return makeJsonResponse({ inWatchlist: true });
      }
      throw new Error(`Unexpected path: ${path}`);
    },
  });

  // Ping readiness
  const ping = await bridge.handleMessage({ type: MSG.BRIDGE_PING }, { id: EXT_ID });
  assert.deepEqual(ping, { ok: true, ready: true, isChallenge: false, loggedIn: true });

  // Check metadata strips csrf and username
  const meta = await bridge.handleMessage(
    { type: MSG.BRIDGE_CHECK_METADATA, payload: { productionUid: 'film:51196' } },
    { id: EXT_ID }
  );
  assert.equal(meta.ok, true);
  assert.equal(meta.isInWatchlist, false);
  assert.equal('csrf' in meta, false);
  assert.equal('ephemeralCsrf' in meta, false);
  assert.equal('username' in meta, false);

  // Add film executes pre-check -> PATCH -> authoritative post-add verification inside bridge
  const added = await bridge.handleMessage(
    { type: MSG.BRIDGE_ADD_FILM, payload: { productionUid: 'film:51196', lid: '29tY' } },
    { id: EXT_ID }
  );
  assert.equal(added.ok, true);
  assert.equal(added.added, true);
  assert.equal(added.verified, true);
  assert.equal(added.isInWatchlist, true);
  assert.equal('csrf' in added, false);
  assert.equal(fetchCalls.filter((c) => c.path === '/api/v0/me/watchlist/29tY').length, 1);
  assert.equal(fetchCalls.filter((c) => c.path === '/ajax/letterboxd-metadata/').length, 3);

  // Subsequent add hits duplicate protection and skips PATCH
  const dup = await bridge.handleMessage(
    { type: MSG.BRIDGE_ADD_FILM, payload: { productionUid: 'film:51196', lid: '29tY' } },
    { id: EXT_ID }
  );
  assert.equal(dup.ok, true);
  assert.equal(dup.alreadyInWatchlist, true);
  assert.equal(dup.verified, true);
  assert.equal(fetchCalls.filter((c) => c.path === '/api/v0/me/watchlist/29tY').length, 1);
});

test('letterboxd-bridge-client handles missing, loading, challenged, logged-out, and multiple tabs deterministically', async () => {
  // 1. Missing tab -> CHALLENGE_REQUIRED (no_letterboxd_tab)
  const noTabClient = createLetterboxdBridgeClient({
    tabsApi: { query: async () => [], sendMessage: async () => null },
  });
  const noTabRes = await noTabClient.checkMetadata('film:101');
  assert.equal(noTabRes.ok, false);
  assert.equal(noTabRes.status, STATUS.CHALLENGE_REQUIRED);
  assert.equal(noTabRes.reason, 'no_letterboxd_tab');

  // 2. Loading tab -> skipped safely
  let sentToLoading = false;
  const loadingClient = createLetterboxdBridgeClient({
    tabsApi: {
      query: async () => [{ id: 10, url: 'https://letterboxd.com/film/dune/', status: 'loading' }],
      sendMessage: async () => {
        sentToLoading = true;
        return null;
      },
    },
  });
  const loadingRes = await loadingClient.checkMetadata('film:101');
  assert.equal(loadingRes.status, STATUS.CHALLENGE_REQUIRED);
  assert.equal(loadingRes.reason, 'letterboxd_tab_loading');
  assert.equal(sentToLoading, false);

  // 3. Logged-out tab -> AUTH_REQUIRED
  const loggedOutClient = createLetterboxdBridgeClient({
    tabsApi: {
      query: async () => [{ id: 11, url: 'https://letterboxd.com/', status: 'complete' }],
      sendMessage: async () => ({ ok: true, ready: true, isChallenge: false, loggedIn: false }),
    },
  });
  const loggedOutRes = await loggedOutClient.checkMetadata('film:101');
  assert.equal(loggedOutRes.status, STATUS.AUTH_REQUIRED);

  // 4. Deterministic sorting & fallback across multiple tabs (stale -> challenge -> usable film tab)
  const tabs = [
    { id: 3, url: 'https://letterboxd.com/sign-in/', status: 'complete', active: false, lastAccessed: 100 },
    { id: 2, url: 'https://letterboxd.com/film/dune/', status: 'complete', active: false, lastAccessed: 200 },
    { id: 1, url: 'https://letterboxd.com/', status: 'complete', active: true, lastAccessed: 300 },
  ];
  const sorted = sortCandidateTabs(tabs);
  assert.deepEqual(
    sorted.map((t) => t.id),
    [2, 1, 3] // Non-sign-in /film/ tab preferred before generic active tab and /sign-in/
  );

  const visitedTabIds = [];
  const multiClient = createLetterboxdBridgeClient({
    tabsApi: {
      query: async () => tabs,
      sendMessage: async (tabId, msg) => {
        visitedTabIds.push(`${tabId}:${msg.type}`);
        if (tabId === 2) {
          throw new Error('Receiving end does not exist'); // Stale pre-reload tab
        }
        if (tabId === 1) {
          if (msg.type === MSG.BRIDGE_PING) {
            return { ok: true, ready: true, isChallenge: false, loggedIn: true };
          }
          return { ok: true, isInWatchlist: false, isWatched: true };
        }
        return null;
      },
    },
  });

  const multiRes = await multiClient.checkMetadata('film:101');
  assert.equal(multiRes.ok, true);
  assert.equal(multiRes.isWatched, true);
  assert.deepEqual(visitedTabIds, [
    '2:LBQA_BRIDGE_PING',
    '1:LBQA_BRIDGE_PING',
    '1:LBQA_BRIDGE_CHECK_METADATA',
  ]);
});

test('letterboxd-client never falls back to service-worker POST when no Letterboxd tab exists', async () => {
  const fetchUrls = [];
  const client = createLetterboxdClient({
    bridgeClient: createLetterboxdBridgeClient({
      tabsApi: { query: async () => [], sendMessage: async () => null },
    }),
    fetchFn: async (url) => {
      fetchUrls.push(url);
      if (url === 'https://letterboxd.com/film/dune/') {
        return makeJsonResponse(
          `<html><head><link rel="canonical" href="https://letterboxd.com/film/dune/"><meta property="og:title" content="Dune (1984)"><script>person = { username: "", loggedIn: true };</script><script>(function(data){data.viewingable={};data.viewingable.uid='film:51196';data.viewingable.type='film';})({});</script></head></html>`,
          { status: 200, url }
        );
      }
      throw new Error(`Service worker must not POST when no bridge tab exists: ${url}`);
    },
  });

  const res = await client.checkMovieStatus({ letterboxdSlug: 'dune', year: 1984 });
  assert.equal(res.ok, false);
  assert.equal(res.status, STATUS.CHALLENGE_REQUIRED);
  assert.equal(res.film?.slug, 'dune');
  assert.equal(res.film?.url, 'https://letterboxd.com/film/dune/');
  assert.deepEqual(fetchUrls, ['https://letterboxd.com/film/dune/']);
});

test('regression: passive jsd/main.js telemetry passes BRIDGE_PING while genuine Cloudflare interstitial is flagged', async () => {
  // 1. Normal Letterboxd page with passive /cdn-cgi/challenge-platform/scripts/jsd/main.js
  const normalDocWithPassiveJsd = {
    readyState: 'complete',
    title: 'Dune (1984) • Letterboxd',
    scripts: [
      { textContent: 'person = { username: "shrish", loggedIn: true };' },
      {
        src: 'https://letterboxd.com/cdn-cgi/challenge-platform/scripts/jsd/main.js?ray=a7219b36',
        textContent: "var u='/cdn-cgi/challenge-platform/scripts/jsd/main.js?ray=a7219b36';",
      },
    ],
    querySelector: () => null,
    querySelectorAll: () => [],
  };

  const normalBridge = createLetterboxdBridge({
    doc: normalDocWithPassiveJsd,
    extensionId: EXT_ID,
    fetchFn: async () => makeJsonResponse({ watchlisted: [], watched: [], csrf: 'validCsrf123' }),
  });

  const normalPing = await normalBridge.handleMessage({ type: MSG.BRIDGE_PING }, { id: EXT_ID });
  assert.equal(normalPing.ok, true);
  assert.equal(normalPing.isChallenge, false);
  assert.equal(normalPing.loggedIn, true);

  const metaRes = await normalBridge.handleMessage(
    { type: MSG.BRIDGE_CHECK_METADATA, payload: { productionUid: 'film:51196' } },
    { id: EXT_ID }
  );
  assert.equal(metaRes.ok, true);
  assert.equal(metaRes.isInWatchlist, false);

  // 2. Genuine Cloudflare interstitial (Just a moment + _cf_chl_opt + orchestrate/chl_page)
  const challengeDoc = {
    readyState: 'complete',
    title: 'Just a moment...',
    scripts: [
      {
        src: 'https://letterboxd.com/cdn-cgi/challenge-platform/h/g/orchestrate/chl_page/v1?ray=abc',
        textContent: 'window._cf_chl_opt = { cType: "managed" };',
      },
    ],
    querySelector: (sel) => (sel.includes('challenge-error-text') ? {} : null),
    querySelectorAll: () => [],
  };

  const challengeBridge = createLetterboxdBridge({
    doc: challengeDoc,
    extensionId: EXT_ID,
    fetchFn: async () => {
      throw new Error('Should not fetch when page is an active challenge');
    },
  });

  const challengePing = await challengeBridge.handleMessage({ type: MSG.BRIDGE_PING }, { id: EXT_ID });
  assert.equal(challengePing.isChallenge, true);

  const blockedMeta = await challengeBridge.handleMessage(
    { type: MSG.BRIDGE_CHECK_METADATA, payload: { productionUid: 'film:51196' } },
    { id: EXT_ID }
  );
  assert.equal(blockedMeta.ok, false);
  assert.equal(blockedMeta.status, STATUS.CHALLENGE_REQUIRED);
});

test('regression: persistence failures, rejected adds, and inconclusive verification never falsely report added', async () => {
  // 1. HTTP 200 non-JSON (HTML/login redirect) on PATCH -> rejected cleanly
  const nonJsonBridge = createLetterboxdBridge({
    doc: makeBridgeDoc({ loggedIn: true }),
    extensionId: EXT_ID,
    fetchFn: async (path) => {
      if (path === '/ajax/letterboxd-metadata/') {
        return makeJsonResponse({ watchlisted: [], watched: [], csrf: 'csrf12345' });
      }
      return makeJsonResponse('<html><body>Unexpected HTML</body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    },
  });
  const nonJsonRes = await nonJsonBridge.handleMessage(
    { type: MSG.BRIDGE_ADD_FILM, payload: { productionUid: 'film:51196', lid: '29tY' } },
    { id: EXT_ID }
  );
  assert.equal(nonJsonRes.ok, false);
  assert.equal(nonJsonRes.status, STATUS.ERROR);
  assert.equal(nonJsonRes.reason, 'non_json_add_response');

  // 2. HTTP 200 JSON application-level error ({ error: true }) -> rejected cleanly
  const appErrBridge = createLetterboxdBridge({
    doc: makeBridgeDoc({ loggedIn: true }),
    extensionId: EXT_ID,
    fetchFn: async (path) => {
      if (path === '/ajax/letterboxd-metadata/') {
        return makeJsonResponse({ watchlisted: [], watched: [], csrf: 'csrf12345' });
      }
      return makeJsonResponse({ error: true, message: 'Cannot modify watchlist' });
    },
  });
  const appErrRes = await appErrBridge.handleMessage(
    { type: MSG.BRIDGE_ADD_FILM, payload: { productionUid: 'film:51196', lid: '29tY' } },
    { id: EXT_ID }
  );
  assert.equal(appErrRes.ok, false);
  assert.equal(appErrRes.status, STATUS.ERROR);
  assert.equal(appErrRes.reason, 'add_rejected');

  // 3. HTTP 400/401 rejection from Letterboxd
  const httpRejectBridge = createLetterboxdBridge({
    doc: makeBridgeDoc({ loggedIn: true }),
    extensionId: EXT_ID,
    fetchFn: async (path) => {
      if (path === '/ajax/letterboxd-metadata/') {
        return makeJsonResponse({ watchlisted: [], watched: [], csrf: 'csrf12345' });
      }
      return makeJsonResponse({ message: 'Forbidden action' }, { status: 400 });
    },
  });
  const httpRejectRes = await httpRejectBridge.handleMessage(
    { type: MSG.BRIDGE_ADD_FILM, payload: { productionUid: 'film:51196', lid: '29tY' } },
    { id: EXT_ID }
  );
  assert.equal(httpRejectRes.ok, false);
  assert.equal(httpRejectRes.status, STATUS.ERROR);
  assert.equal(httpRejectRes.reason, 'add_rejected');

  // 4. PATCH succeeds (200 JSON), but post-add verification shows film is ABSENT from watchlisted -> not_persisted!
  const notPersistedBridge = createLetterboxdBridge({
    doc: makeBridgeDoc({ loggedIn: true }),
    extensionId: EXT_ID,
    fetchFn: async (path) => {
      if (path === '/ajax/letterboxd-metadata/') {
        return makeJsonResponse({ watchlisted: [], watched: [], csrf: 'csrf12345' });
      }
      return makeJsonResponse({ inWatchlist: true });
    },
  });
  const notPersistedRes = await notPersistedBridge.handleMessage(
    { type: MSG.BRIDGE_ADD_FILM, payload: { productionUid: 'film:51196', lid: '29tY' } },
    { id: EXT_ID }
  );
  assert.equal(notPersistedRes.ok, false);
  assert.equal(notPersistedRes.status, STATUS.ERROR);
  assert.equal(notPersistedRes.reason, 'not_persisted');
  assert.equal(notPersistedRes.verified, false);

  // 5. PATCH succeeds, but post-add verification fails (network error) -> verification_failed, NEVER marked added!
  let metaCalls = 0;
  const verifyFailBridge = createLetterboxdBridge({
    doc: makeBridgeDoc({ loggedIn: true }),
    extensionId: EXT_ID,
    fetchFn: async (path) => {
      if (path === '/ajax/letterboxd-metadata/') {
        metaCalls++;
        if (metaCalls === 1) {
          return makeJsonResponse({ watchlisted: [], watched: [], csrf: 'csrf12345' });
        }
        throw new TypeError('Network dropped');
      }
      return makeJsonResponse({ inWatchlist: true });
    },
  });
  const verifyFailRes = await verifyFailBridge.handleMessage(
    { type: MSG.BRIDGE_ADD_FILM, payload: { productionUid: 'film:51196', lid: '29tY' } },
    { id: EXT_ID }
  );
  assert.equal(verifyFailRes.ok, false);
  assert.equal(verifyFailRes.status, STATUS.ERROR);
  assert.equal(verifyFailRes.reason, 'verification_failed');
  assert.equal(verifyFailRes.verified, false);
});
