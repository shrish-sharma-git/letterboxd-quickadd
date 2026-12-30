import test from 'node:test';
import assert from 'node:assert/strict';

import '../shared/constants.js';
import '../content/google-detector.js';
import '../content/ui-injector.js';
import '../content/content-main.js';
import '../content/letterboxd-bridge.js';

import { createLetterboxdBridgeClient } from '../background/letterboxd-bridge-client.js';
import { createLetterboxdClient } from '../background/letterboxd-client.js';
import { MockDocument, buildEl } from './dom-mock.mjs';

const { MSG, STATUS, URLS, detector, ui, createContentController, createLetterboxdBridge } = globalThis.LBQA;

function makeMovieKnowledgePanelDoc({
  title = 'Inception',
  subtitle = '2010 ‧ Sci-fi/Action ‧ 2h 28m',
  attridPrefix = 'kc:/film/film',
  imdbHref = 'https://www.imdb.com/title/tt1375666/',
  letterboxdHref = null,
  director = 'Christopher Nolan',
  includeWatchButton = true,
  searchLinks = [],
} = {}) {
  const doc = new MockDocument();

  const kpChildren = [
    buildEl(doc, 'div', { 'data-attrid': 'title' }, title),
    ...(subtitle ? [buildEl(doc, 'div', { 'data-attrid': 'subtitle' }, subtitle)] : []),
    ...(includeWatchButton
      ? [
          buildEl(doc, 'div', { 'data-attrid': 'kc:/film/film:watchlist' }, '', [
            buildEl(doc, 'button', { 'aria-label': 'Want to watch' }, 'Want to watch'),
          ]),
        ]
      : []),
    ...(imdbHref ? [buildEl(doc, 'a', { href: imdbHref }, 'IMDb')] : []),
    ...(letterboxdHref ? [buildEl(doc, 'a', { href: letterboxdHref }, 'Letterboxd')] : []),
    ...(director
      ? [
          buildEl(doc, 'div', { 'data-attrid': `${attridPrefix}:director` }, '', [
            buildEl(doc, 'span', {}, 'Director: '),
            buildEl(doc, 'a', { href: '#' }, director),
          ]),
        ]
      : []),
  ];

  const kp = buildEl(doc, 'div', { class: 'kp-wholepage', 'data-attrid': attridPrefix }, '', kpChildren);
  const rhs = buildEl(doc, 'div', { id: 'rhs' }, '', [kp]);
  doc.body.appendChild(rhs);

  if (searchLinks.length > 0) {
    const rso = buildEl(
      doc,
      'div',
      { id: 'search' },
      '',
      searchLinks.map((item) =>
        buildEl(doc, 'div', { class: 'MjjYud' }, '', [
          buildEl(doc, 'a', { href: item.href }, item.text),
        ])
      )
    );
    doc.body.appendChild(rso);
  }

  return doc;
}

test('google-detector extracts movie title, release year, IMDb/LB IDs, and director', () => {
  const doc = makeMovieKnowledgePanelDoc();
  const detected = detector.detectMovieFromDocument(doc);
  assert.ok(detected);
  assert.equal(detected.query.title, 'Inception');
  assert.equal(detected.query.year, 2010);
  assert.equal(detected.query.imdbId, 'tt1375666');
  assert.equal(detected.query.director, 'Christopher Nolan');
  assert.ok(detected.signature.includes('inception|2010'));
});

test('google-detector uses title-guarded search links and handles missing metadata gracefully', () => {
  const doc = makeMovieKnowledgePanelDoc({
    title: 'Past Lives',
    subtitle: 'Drama film',
    imdbHref: null,
    director: null,
    searchLinks: [
      { href: 'https://www.imdb.com/title/tt9999999/', text: 'Unrelated Movie (2019) - IMDb' },
      { href: 'https://letterboxd.com/film/past-lives/', text: 'Past Lives (2023) directed by Celine Song' },
    ],
  });

  const detected = detector.detectMovieFromDocument(doc);
  assert.ok(detected);
  assert.equal(detected.query.title, 'Past Lives');
  assert.equal(detected.query.year, null);
  assert.equal(detected.query.imdbId, null); // Unrelated IMDb link rejected by title guard
  assert.equal(detected.query.letterboxdSlug, 'past-lives');
});

test('google-detector excludes TV shows, people, books, and unrelated knowledge panels', () => {
  // TV series (even with Want to watch button)
  const tvDoc = makeMovieKnowledgePanelDoc({
    title: 'Severance',
    subtitle: '2022 ‧ Thriller ‧ 2 seasons',
    attridPrefix: 'kc:/tv/tv_program',
    includeWatchButton: true,
  });
  assert.equal(detector.detectMovieFromDocument(tvDoc), null);

  // TV series detected via subtitle alone
  const tvSubtitleDoc = makeMovieKnowledgePanelDoc({
    title: 'Breaking Bad',
    subtitle: 'American TV series',
    attridPrefix: 'kc:/media/entity',
    imdbHref: null,
  });
  assert.equal(detector.detectMovieFromDocument(tvSubtitleDoc), null);

  // Person
  const personDoc = makeMovieKnowledgePanelDoc({
    title: 'Christopher Nolan',
    subtitle: 'British and American filmmaker',
    attridPrefix: 'kc:/people/person',
    imdbHref: 'https://www.imdb.com/name/nm0634240/',
    includeWatchButton: false,
  });
  assert.equal(detector.detectMovieFromDocument(personDoc), null);

  // Book
  const bookDoc = makeMovieKnowledgePanelDoc({
    title: 'Dune',
    subtitle: '1965 novel by Frank Herbert',
    attridPrefix: 'kc:/book/book',
    imdbHref: null,
    includeWatchButton: false,
  });
  assert.equal(detector.detectMovieFromDocument(bookDoc), null);

  // Unrelated panel (no film signals)
  const cityDoc = makeMovieKnowledgePanelDoc({
    title: 'Bengaluru',
    subtitle: 'City in India',
    attridPrefix: 'kc:/location/citytown',
    imdbHref: null,
    includeWatchButton: false,
  });
  assert.equal(detector.detectMovieFromDocument(cityDoc), null);
});

test('ui-injector prevents duplicate hosts and renders dedicated card with all required states', () => {
  const doc = makeMovieKnowledgePanelDoc();
  const detection = detector.detectMovieFromDocument(doc);
  const actions = [];
  const ctrl = ui.createUiController({
    doc,
    onAction: (a) => actions.push(a),
  });

  const states = [
    [STATUS.CHECKING, 'Checking Letterboxd...'],
    [STATUS.READY, 'Add to Watchlist'],
    [STATUS.ADDING, 'Adding...'],
    [STATUS.IN_WATCHLIST, 'In Watchlist'],
    [STATUS.WATCHED, 'Watched'],
    [STATUS.AUTH_REQUIRED, 'Sign in to Letterboxd'],
    [STATUS.CHALLENGE_REQUIRED, 'Verify on Letterboxd'],
    [STATUS.NOT_FOUND, 'Film not found'],
    [STATUS.ERROR, 'Retry'],
  ];

  for (const [state, expectedLabel] of states) {
    ctrl.mountOrUpdate(detection, {
      state,
      film: { title: 'Inception', year: 2010, slug: 'inception', url: 'https://letterboxd.com/film/inception/' },
      query: detection.query,
    });
    assert.equal(doc.querySelectorAll('[data-lbqa-host="true"]').length, 1);
    const shadow = ctrl.getStateSnapshot().shadowRoot;
    assert.equal(shadow.querySelector('.lbqa-brand').textContent, 'LETTERBOXD QUICKADD');
    assert.equal(shadow.querySelector('.lbqa-subtitle').textContent, 'Save movies to your watchlist');
    assert.equal(shadow.querySelector('.lbqa-movie-title').textContent, 'Inception');
    assert.equal(shadow.querySelector('.lbqa-movie-year').textContent, '2010');
    const btn = shadow.querySelector('.lbqa-btn');
    assert.ok(btn.textContent.includes(expectedLabel), `Expected "${expectedLabel}" in "${btn.textContent}"`);
  }

  ctrl.unmount();
  assert.equal(doc.querySelectorAll('[data-lbqa-host="true"]').length, 0);
});

test('content-main prevents duplicate network calls, handles panel replacement, and enforces low-confidence confirmation', async () => {
  const doc = makeMovieKnowledgePanelDoc({ title: 'Dune', subtitle: 'Film', imdbHref: null, director: null });
  const sentMessages = [];

  const controller = createContentController({
    doc,
    win: {
      MutationObserver: null,
      addEventListener() {},
      removeEventListener() {},
      getComputedStyle: () => ({ backgroundColor: 'rgb(255, 255, 255)' }),
    },
    sendMessage: async (msg) => {
      sentMessages.push(msg);
      if (msg.type === MSG.CHECK_MOVIE) {
        return {
          ok: true,
          status: STATUS.LOW_CONFIDENCE,
          film: {
            title: 'Dune',
            year: 2021,
            slug: 'dune-2021',
            productionUid: 'film:617988',
            confidence: 'low',
            url: 'https://letterboxd.com/film/dune-2021/',
          },
          message: 'Confirm match: Dune (2021)?',
        };
      }
      if (msg.type === MSG.ADD_TO_WATCHLIST) {
        return {
          ok: true,
          status: STATUS.ADDED,
          film: {
            title: 'Dune',
            year: 2021,
            slug: 'dune-2021',
            productionUid: 'film:617988',
            url: 'https://letterboxd.com/film/dune-2021/',
          },
          message: 'Added Dune (2021) to your Letterboxd watchlist.',
        };
      }
      return { ok: true };
    },
  });

  // Initial check
  await controller.evaluatePage();
  assert.equal(sentMessages.filter((m) => m.type === MSG.CHECK_MOVIE).length, 1);

  // Re-evaluating identical panel does NOT send duplicate CHECK_MOVIE
  await controller.evaluatePage();
  assert.equal(sentMessages.filter((m) => m.type === MSG.CHECK_MOVIE).length, 1);

  // Dynamic DOM replacement with same movie re-mounts without extra network call
  const oldRhs = doc.querySelector('#rhs');
  oldRhs.remove();
  const replacementDoc = makeMovieKnowledgePanelDoc({ title: 'Dune', subtitle: 'Film', imdbHref: null, director: null });
  doc.body.appendChild(replacementDoc.querySelector('#rhs'));
  await controller.evaluatePage();
  assert.equal(sentMessages.filter((m) => m.type === MSG.CHECK_MOVIE).length, 1);
  assert.equal(doc.querySelectorAll('[data-lbqa-host="true"]').length, 1);

  // Low-confidence safeguard: primary click must NOT trigger ADD_TO_WATCHLIST
  const shadow = controller.getSnapshot().ui.shadowRoot;
  const primaryBtn = shadow.querySelector('.lbqa-btn');
  primaryBtn.click();
  assert.equal(sentMessages.filter((m) => m.type === MSG.ADD_TO_WATCHLIST).length, 0);

  // Confirm card displays matched title & year; clicking Cancel hides it without adding
  const confirmTitle = shadow.querySelector('.lbqa-confirm-title');
  assert.ok(confirmTitle.textContent.includes('Dune (2021)'));
  const miniButtons = shadow.querySelectorAll('.lbqa-mini-btn');
  const cancelBtn = miniButtons.find((b) => b.textContent === 'Cancel');
  cancelBtn.click();
  assert.equal(shadow.querySelector('.lbqa-confirm'), null);
  assert.equal(sentMessages.filter((m) => m.type === MSG.ADD_TO_WATCHLIST).length, 0);

  // Clicking primary button re-opens confirmation; clicking Confirm & Add executes add with confirmedLowConfidence: true
  shadow.querySelector('.lbqa-btn').click();
  const confirmBtn = shadow.querySelector('.lbqa-mini-btn--primary');
  confirmBtn.click();
  await new Promise((r) => setTimeout(r, 0));

  const addMsgs = sentMessages.filter((m) => m.type === MSG.ADD_TO_WATCHLIST);
  assert.equal(addMsgs.length, 1);
  assert.equal(addMsgs[0].payload.confirmedLowConfidence, true);
  assert.equal(controller.getSnapshot().view.state, STATUS.ADDED);
  assert.ok(shadow.querySelector('.lbqa-btn').textContent.includes('In Watchlist'));
  assert.ok(shadow.querySelector('.lbqa-toast').textContent.includes('Added Dune (2021)'));

  controller.stop();
});

test('content-main refreshes on focus only for auth/challenge/error states', async () => {
  const doc = makeMovieKnowledgePanelDoc();
  let checkCount = 0;
  let nextStatus = STATUS.AUTH_REQUIRED;

  const controller = createContentController({
    doc,
    win: {
      MutationObserver: null,
      addEventListener() {},
      removeEventListener() {},
      getComputedStyle: () => ({ backgroundColor: 'rgb(32, 33, 36)' }),
    },
    sendMessage: async (msg) => {
      if (msg.type === MSG.CHECK_MOVIE) {
        checkCount++;
        return {
          ok: nextStatus === STATUS.READY,
          status: nextStatus,
          film: { title: 'Inception', year: 2010, slug: 'inception', url: 'https://letterboxd.com/film/inception/' },
        };
      }
      return { ok: true };
    },
  });

  await controller.evaluatePage();
  assert.equal(checkCount, 1);
  assert.equal(controller.getSnapshot().view.state, STATUS.AUTH_REQUIRED);

  // User returns to tab after signing in -> triggers refresh
  nextStatus = STATUS.READY;
  controller.onVisibilityOrFocus();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(checkCount, 2);
  assert.equal(controller.getSnapshot().view.state, STATUS.READY);

  // Subsequent focus when READY does NOT spam network requests
  controller.onVisibilityOrFocus();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(checkCount, 2);

  controller.stop();
});

test('regression: google-detector finds panel links outside .kp-header and search links past 25 anchors', () => {
  const doc = new MockDocument();
  const kpHeader = buildEl(doc, 'div', { class: 'kp-header' }, '', [
    buildEl(doc, 'div', { 'data-attrid': 'title' }, 'Past Lives'),
    buildEl(doc, 'div', { 'data-attrid': 'subtitle' }, '2023 ‧ Romance/Drama ‧ 1h 46m'),
  ]);
  const kpBody = buildEl(doc, 'div', { class: 'kp-ratings' }, '', [
    buildEl(doc, 'a', { href: 'https://www.imdb.com/title/tt13238346/' }, '7.8/10 IMDb'),
  ]);
  const kpWhole = buildEl(doc, 'div', { class: 'kp-wholepage', 'data-attrid': 'kc:/film/film' }, '', [
    kpHeader,
    kpBody,
  ]);
  doc.body.appendChild(buildEl(doc, 'div', { id: 'rhs' }, '', [kpWhole]));

  const detectedFromPanel = detector.detectMovieFromDocument(doc);
  assert.ok(detectedFromPanel);
  assert.equal(detectedFromPanel.query.imdbId, 'tt13238346');

  // Now test organic search link past 30 filler anchors using Google /url?q= wrapper
  kpBody.remove();
  const filler = Array.from({ length: 30 }, (_, i) =>
    buildEl(doc, 'a', { href: `https://example.com/item-${i}` }, `Filler ${i}`)
  );
  const lbResult = buildEl(doc, 'div', { class: 'MjjYud' }, '', [
    buildEl(
      doc,
      'a',
      { href: '/url?q=https://letterboxd.com/film/past-lives/&sa=U' },
      'Past Lives (2023) directed by Celine Song'
    ),
  ]);
  doc.body.appendChild(buildEl(doc, 'div', { id: 'search' }, '', [...filler, lbResult]));

  const detectedFromSearch = detector.detectMovieFromDocument(doc);
  assert.ok(detectedFromSearch);
  assert.equal(detectedFromSearch.query.letterboxdSlug, 'past-lives');
});

test('regression: Verify on Letterboxd opens exact film URL and never falls back to Letterboxd homepage', async () => {
  const doc = makeMovieKnowledgePanelDoc({
    title: 'Past Lives',
    subtitle: '2023 ‧ Romance/Drama ‧ 1h 46m',
    imdbHref: null,
  });
  const sentMessages = [];
  let nextResponse = {
    ok: false,
    status: STATUS.CHALLENGE_REQUIRED,
    film: {
      title: 'Past Lives',
      year: 2023,
      slug: 'past-lives',
      url: 'https://letterboxd.com/film/past-lives/',
    },
    message: 'Verify your browser session on this Letterboxd film page.',
  };

  const controller = createContentController({
    doc,
    win: {
      MutationObserver: null,
      addEventListener() {},
      removeEventListener() {},
      getComputedStyle: () => ({ backgroundColor: 'rgb(255, 255, 255)' }),
    },
    sendMessage: async (msg) => {
      sentMessages.push(msg);
      if (msg.type === MSG.CHECK_MOVIE) {
        return nextResponse;
      }
      return { ok: true };
    },
  });

  // Case 1: Resolved film + CHALLENGE_REQUIRED opens exact film page
  await controller.evaluatePage();
  const shadow = controller.getSnapshot().ui.shadowRoot;
  assert.ok(shadow.querySelector('.lbqa-btn').textContent.includes('Verify on Letterboxd'));
  shadow.querySelector('.lbqa-btn').click();
  await new Promise((r) => setTimeout(r, 0));

  const openMsgs = sentMessages.filter((m) => m.type === MSG.OPEN_URL);
  assert.equal(openMsgs.length, 1);
  assert.equal(openMsgs[0].payload.url, 'https://letterboxd.com/film/past-lives/');

  // Case 2: Unresolved CHALLENGE_REQUIRED (missing film.url) downgrades to Retry and NEVER opens homepage
  nextResponse = {
    ok: false,
    status: STATUS.CHALLENGE_REQUIRED,
    film: null,
    message: 'Browser security check interrupted search.',
  };
  await controller.evaluatePage({ force: true });
  assert.equal(controller.getSnapshot().view.state, STATUS.ERROR);
  assert.ok(shadow.querySelector('.lbqa-btn').textContent.includes('Retry'));
  assert.ok(shadow.querySelector('.lbqa-toast').textContent.includes('Browser security check'));

  shadow.querySelector('.lbqa-btn').click();
  await new Promise((r) => setTimeout(r, 0));
  const openMsgsAfter = sentMessages.filter((m) => m.type === MSG.OPEN_URL);
  assert.equal(openMsgsAfter.length, 1); // Still only the previous film URL call; no homepage redirect!

  controller.stop();
});

test('regression: complete return-to-Google flow updates Verify on Letterboxd to + Add to Letterboxd and adds to watchlist', async () => {
  const doc = makeMovieKnowledgePanelDoc({
    title: 'Dune',
    subtitle: '1984 ‧ Sci-fi/Adventure ‧ 2h 17m',
    imdbHref: 'https://www.imdb.com/title/tt0087182/',
    director: 'David Lynch',
  });

  const EXT_ID = 'return-flow-ext';
  const openTabs = [];
  let inWatchlist = false;

  const makeResponse = (
    body,
    { status = 200, url = 'https://letterboxd.com/film/dune/', contentType = 'application/json' } = {}
  ) => ({
    ok: status >= 200 && status < 300,
    status,
    url,
    headers: { get: (h) => (h.toLowerCase() === 'content-type' ? contentType : null) },
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  });

  const duneHtmlWithPassiveJsd = `<!DOCTYPE html><html><head>
    <link rel="canonical" href="https://letterboxd.com/film/dune/">
    <meta property="og:title" content="Dune (1984)">
    <script>var supermodelCSRF = "", person = { username: "shrish", loggedIn: true }; supermodelCSRF = 'csrfToken84';</script>
    <script>var analytic_params = {}; analytic_params['film_id'] = '29tY';</script>
    <script>(function(d){d.viewingable={};d.viewingable.uid='film:51196';d.viewingable.type='film';})({});</script>
    </head><body>
    <script>(function(){var u='/cdn-cgi/challenge-platform/scripts/jsd/main.js?ray=abc';})();</script>
    </body></html>`;

  const bridge = createLetterboxdBridge({
    doc: {
      readyState: 'complete',
      title: 'Dune (1984) • Letterboxd',
      scripts: [
        { textContent: 'person = { username: "shrish", loggedIn: true };' },
        {
          src: 'https://letterboxd.com/cdn-cgi/challenge-platform/scripts/jsd/main.js?ray=abc',
          textContent: "var u='/cdn-cgi/challenge-platform/scripts/jsd/main.js?ray=abc';",
        },
      ],
      querySelector: () => null,
      querySelectorAll: () => [],
    },
    extensionId: EXT_ID,
    fetchFn: async (path, opts) => {
      if (path === '/ajax/letterboxd-metadata/') {
        return makeResponse({
          watchlisted: inWatchlist ? ['film:51196'] : [],
          watched: [],
          csrf: 'csrfMeta84',
        });
      }
      if (path === '/api/v0/me/watchlist/29tY') {
        assert.equal(opts.method, 'PATCH');
        assert.equal(opts.headers['X-CSRF-TOKEN'], 'csrfMeta84');
        assert.equal(opts.body, JSON.stringify({ inWatchlist: true }));
        inWatchlist = true;
        return makeResponse({ inWatchlist: true });
      }
      throw new Error(`Unexpected bridge path: ${path}`);
    },
  });

  const bridgeClient = createLetterboxdBridgeClient({
    tabsApi: {
      query: async () => openTabs,
      sendMessage: async (_tabId, msg) => bridge.handleMessage(msg, { id: EXT_ID }),
    },
  });

  const lbClient = createLetterboxdClient({
    bridgeClient,
    sessionStorage: null,
    fetchFn: async (url) => {
      if (url === 'https://letterboxd.com/imdb/tt0087182/' || url === 'https://letterboxd.com/film/dune/') {
        return makeResponse(duneHtmlWithPassiveJsd);
      }
      throw new Error(`Unexpected service worker fetch: ${url}`);
    },
  });

  const controller = createContentController({
    doc,
    win: {
      MutationObserver: null,
      addEventListener() {},
      removeEventListener() {},
      getComputedStyle: () => ({ backgroundColor: 'rgb(255, 255, 255)' }),
    },
    sendMessage: async (msg) => {
      if (msg.type === MSG.CHECK_MOVIE) {
        return lbClient.checkMovieStatus(msg.payload.query);
      }
      if (msg.type === MSG.ADD_TO_WATCHLIST) {
        return lbClient.addFilmToWatchlist(msg.payload);
      }
      if (msg.type === MSG.OPEN_URL) {
        openTabs.push({
          id: 42,
          url: msg.payload.url,
          status: 'complete',
          active: true,
        });
        return { ok: true };
      }
      return { ok: false };
    },
  });

  // 1. Initial check with no Letterboxd tab open -> Verify on Letterboxd
  await controller.evaluatePage();
  const shadow = controller.getSnapshot().ui.shadowRoot;
  assert.equal(controller.getSnapshot().view.state, STATUS.CHALLENGE_REQUIRED);
  assert.ok(shadow.querySelector('.lbqa-btn').textContent.includes('Verify on Letterboxd'));

  // 2. Click Verify -> opens exact film page tab (with passive jsd/main.js telemetry)
  shadow.querySelector('.lbqa-btn').click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(openTabs.length, 1);
  assert.equal(openTabs[0].url, `${URLS.FILM_BASE}dune/`);

  // 3. Return to Google Search tab -> visibility/focus triggers recheck -> updates to Add to Watchlist
  controller.onVisibilityOrFocus();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(controller.getSnapshot().view.state, STATUS.READY);
  assert.ok(shadow.querySelector('.lbqa-btn').textContent.includes('Add to Watchlist'));

  // 4. Click Add to Watchlist -> adds via PATCH + verifies -> transitions to In Watchlist
  shadow.querySelector('.lbqa-btn').click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(controller.getSnapshot().view.state, STATUS.ADDED);
  assert.ok(shadow.querySelector('.lbqa-btn').textContent.includes('In Watchlist'));
  assert.equal(inWatchlist, true);

  controller.stop();
});

test('regression: UI transitions to Retry (never In Watchlist) when post-add verification fails to confirm persistence', async () => {
  const doc = makeMovieKnowledgePanelDoc({
    title: 'Dune',
    subtitle: '1984 ‧ Sci-fi/Adventure ‧ 2h 17m',
    imdbHref: 'https://www.imdb.com/title/tt0087182/',
  });

  const controller = createContentController({
    doc,
    win: {
      MutationObserver: null,
      addEventListener() {},
      removeEventListener() {},
      getComputedStyle: () => ({ backgroundColor: 'rgb(255, 255, 255)' }),
    },
    sendMessage: async (msg) => {
      if (msg.type === MSG.CHECK_MOVIE) {
        return {
          ok: true,
          status: STATUS.READY,
          film: {
            title: 'Dune',
            year: 1984,
            slug: 'dune',
            productionUid: 'film:51196',
            lid: '29tY',
            url: 'https://letterboxd.com/film/dune/',
          },
        };
      }
      if (msg.type === MSG.ADD_TO_WATCHLIST) {
        return {
          ok: false,
          status: STATUS.ERROR,
          reason: 'not_persisted',
          verified: false,
          message: 'Letterboxd did not persist this film in your watchlist. Please try again.',
        };
      }
      return { ok: true };
    },
  });

  await controller.evaluatePage();
  const shadow = controller.getSnapshot().ui.shadowRoot;
  assert.ok(shadow.querySelector('.lbqa-btn').textContent.includes('Add to Watchlist'));

  shadow.querySelector('.lbqa-btn').click();
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(controller.getSnapshot().view.state, STATUS.ERROR);
  assert.ok(shadow.querySelector('.lbqa-btn').textContent.includes('Retry'));
  assert.ok(!shadow.querySelector('.lbqa-btn').textContent.includes('In Watchlist'));
  assert.ok(shadow.querySelector('.lbqa-toast').textContent.includes('did not persist'));

  controller.stop();
});

test('regression: card injects below Ratings and above Release date / Director inside #rhs (never beside title)', () => {
  // Layout with separate top header title + #rhs Knowledge Panel containing About, Ratings, Release date, Director
  const doc = new MockDocument();
  const topHeader = buildEl(doc, 'div', { class: 'kp-header', 'data-attrid': 'kc:/film/film' }, '', [
    buildEl(doc, 'div', { 'data-attrid': 'title' }, 'Dune'),
    buildEl(doc, 'div', { 'data-attrid': 'subtitle' }, '1984 ‧ Sci-fi/Adventure ‧ 2h 17m'),
  ]);
  doc.body.appendChild(topHeader);

  const aboutSection = buildEl(doc, 'div', { 'data-attrid': 'description' }, 'Paul Atreides leads nomadic tribes...');
  const ratingsSection = buildEl(doc, 'div', { 'data-attrid': 'kc:/film/film:reviews' }, '', [
    buildEl(doc, 'a', { href: 'https://www.imdb.com/title/tt0087182/' }, '6.3/10 IMDb'),
    buildEl(doc, 'a', { href: 'https://www.rottentomatoes.com/m/dune' }, '37% Rotten Tomatoes'),
  ]);
  const releaseSection = buildEl(doc, 'div', { 'data-attrid': 'kc:/film/film:release_date' }, 'Release date: December 14, 1984');
  const directorSection = buildEl(doc, 'div', { 'data-attrid': 'kc:/film/film:director' }, '', [
    buildEl(doc, 'a', { href: '#' }, 'David Lynch'),
  ]);

  const kpWhole = buildEl(doc, 'div', { class: 'kp-wholepage' }, '', [
    aboutSection,
    ratingsSection,
    releaseSection,
    directorSection,
  ]);
  const rhs = buildEl(doc, 'div', { id: 'rhs' }, '', [kpWhole]);
  doc.body.appendChild(rhs);

  const detected = detector.detectMovieFromDocument(doc);
  assert.ok(detected);
  assert.equal(detected.insertion.placement, 'below_ratings');

  const ctrl = ui.createUiController({ doc });
  ctrl.mountOrUpdate(detected, {
    state: STATUS.READY,
    film: { title: 'Dune', year: 1984, slug: 'dune', url: 'https://letterboxd.com/film/dune/' },
    query: detected.query,
  });

  // Verify host lives inside #rhs kpWhole directly between ratingsSection and releaseSection
  const children = kpWhole.children;
  assert.equal(children[1], ratingsSection);
  assert.equal(children[2].getAttribute('data-lbqa-host'), 'true');
  assert.equal(children[3], releaseSection);
  assert.equal(topHeader.querySelector('[data-lbqa-host="true"]'), null);

  // Fallback check: when Ratings section is removed, places directly above Release date / Director
  ctrl.unmount();
  ratingsSection.remove();
  const detectedNoRatings = detector.detectMovieFromDocument(doc);
  assert.equal(detectedNoRatings.insertion.placement, 'above_info_cards');
  ctrl.mountOrUpdate(detectedNoRatings, {
    state: STATUS.READY,
    film: { title: 'Dune', year: 1984, slug: 'dune', url: 'https://letterboxd.com/film/dune/' },
    query: detectedNoRatings.query,
  });
  const noRatingsChildren = kpWhole.children;
  assert.equal(noRatingsChildren[0], aboutSection);
  assert.equal(noRatingsChildren[1].getAttribute('data-lbqa-host'), 'true');
  assert.equal(noRatingsChildren[2], releaseSection);

  ctrl.unmount();
});

test('phase 2 micro-UX: button element persists across state changes, manages aria-busy, reduced-motion, and toast lifecycle', async () => {
  const doc = makeMovieKnowledgePanelDoc();
  const detected = detector.detectMovieFromDocument(doc);
  const ctrl = ui.createUiController({ doc });

  // 1. Checking -> spinner + aria-busy + disabled
  ctrl.mountOrUpdate(detected, { state: STATUS.CHECKING, query: detected.query });
  const shadow = ctrl.getStateSnapshot().shadowRoot;
  const styleText = shadow.querySelector('style').textContent;
  assert.ok(styleText.includes('prefers-reduced-motion: reduce'));
  assert.ok(styleText.includes(':focus-visible'));

  const btn = shadow.querySelector('.lbqa-btn');
  assert.equal(btn.disabled, true);
  assert.equal(btn.getAttribute('aria-busy'), 'true');
  assert.ok(shadow.querySelector('.lbqa-spinner'));

  // 2. Ready -> same button instance reused, aria-busy removed, SVG icon shown
  ctrl.mountOrUpdate(detected, {
    state: STATUS.READY,
    film: { title: 'Inception', year: 2010, slug: 'inception', url: 'https://letterboxd.com/film/inception/' },
    query: detected.query,
  });
  assert.equal(shadow.querySelector('.lbqa-btn'), btn);
  assert.equal(btn.disabled, false);
  assert.equal(btn.getAttribute('aria-busy'), null);
  assert.equal(shadow.querySelector('.lbqa-spinner'), null);
  assert.ok(shadow.querySelector('.lbqa-icon'));

  // 3. Added with short auto-dismiss toast -> renders status toast then auto-dismisses
  ctrl.mountOrUpdate(detected, {
    state: STATUS.ADDED,
    film: { title: 'Inception', year: 2010, slug: 'inception', url: 'https://letterboxd.com/film/inception/' },
    query: detected.query,
    toast: {
      kind: 'success',
      text: 'Added Inception (2010) to your watchlist.',
      linkUrl: 'https://letterboxd.com/film/inception/',
      linkLabel: 'Open',
      autoDismissMs: 25,
    },
  });
  assert.equal(shadow.querySelector('.lbqa-toast').getAttribute('aria-live'), 'polite');
  await new Promise((r) => setTimeout(r, 45));
  assert.equal(shadow.querySelector('.lbqa-toast'), null);

  // 4. Manual toast close button dismisses immediately
  ctrl.mountOrUpdate(detected, {
    state: STATUS.ERROR,
    query: detected.query,
    message: 'Temporary error',
  });
  assert.ok(shadow.querySelector('.lbqa-toast'));
  shadow.querySelector('.lbqa-toast-close').click();
  assert.equal(shadow.querySelector('.lbqa-toast'), null);

  ctrl.unmount();
});

test('phase 2 micro-UX: rapid double-click while Adding cannot trigger duplicate watchlist additions', async () => {
  const doc = makeMovieKnowledgePanelDoc();
  let addCalls = 0;
  let resolveAdd;

  const controller = createContentController({
    doc,
    win: {
      MutationObserver: null,
      addEventListener() {},
      removeEventListener() {},
      getComputedStyle: () => ({ backgroundColor: 'rgb(32, 33, 36)' }),
    },
    sendMessage: async (msg) => {
      if (msg.type === MSG.CHECK_MOVIE) {
        return {
          ok: true,
          status: STATUS.READY,
          film: {
            title: 'Inception',
            year: 2010,
            slug: 'inception',
            productionUid: 'film:34722',
            lid: '1skk',
            url: 'https://letterboxd.com/film/inception/',
          },
        };
      }
      if (msg.type === MSG.ADD_TO_WATCHLIST) {
        addCalls++;
        return new Promise((r) => {
          resolveAdd = r;
        });
      }
      return { ok: true };
    },
  });

  await controller.evaluatePage();
  const shadow = controller.getSnapshot().ui.shadowRoot;
  const btn = shadow.querySelector('.lbqa-btn');

  // Click once -> transitions immediately to ADDING (disabled)
  btn.click();
  assert.equal(controller.getSnapshot().view.state, STATUS.ADDING);
  assert.equal(btn.disabled, true);

  // Second click and programmatic handler call while ADDING must be ignored
  btn.click();
  await controller.handleUiAction({
    type: 'primary_click',
    state: STATUS.READY,
    film: controller.getSnapshot().view.film,
  });
  assert.equal(addCalls, 1);

  resolveAdd({
    ok: true,
    status: STATUS.ADDED,
    verified: true,
    film: controller.getSnapshot().view.film,
    message: 'Added Inception (2010) to your Letterboxd watchlist.',
  });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(controller.getSnapshot().view.state, STATUS.ADDED);

  controller.stop();
});
