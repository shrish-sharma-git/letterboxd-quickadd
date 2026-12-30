import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { MockDocument, buildEl } from './dom-mock.mjs';

import { createMessageRouter } from '../background/service-worker.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function loadScriptsInContext(relPaths, extraGlobals = {}) {
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    URL,
    URLSearchParams,
    encodeURIComponent,
    decodeURIComponent,
    ...extraGlobals,
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);

  for (const relPath of relPaths) {
    const code = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
    vm.runInContext(code, sandbox, { filename: relPath });
  }
  return sandbox;
}

function createPopupDocument() {
  const doc = new MockDocument();
  doc.readyState = 'complete';

  const makeEl = (tag, id, attrs = {}, text = '') => {
    const el = buildEl(doc, tag, { id, ...attrs }, text);
    return el;
  };

  const rootMain = buildEl(doc, 'main', { class: 'lbqa-popup' }, '', [
    makeEl('span', 'lbqa-enabled-pill', { class: 'lbqa-pill lbqa-pill--neutral' }, 'Checking...'),
    makeEl('div', 'lbqa-error-banner', { class: 'lbqa-banner', hidden: '' }),
    makeEl('button', 'lbqa-refresh-btn', { type: 'button' }),
    makeEl('span', 'lbqa-session-badge', { class: 'lbqa-pill' }, 'Unverified'),
    makeEl('span', 'lbqa-session-detail', {}, ''),
    makeEl('span', 'lbqa-google-badge', { class: 'lbqa-pill' }, 'Checking...'),
    makeEl('span', 'lbqa-google-detail', {}, ''),
    makeEl('span', 'lbqa-ext-badge', { class: 'lbqa-pill' }, 'Checking...'),
    makeEl('button', 'lbqa-toggle-btn', {
      type: 'button',
      role: 'switch',
      'aria-checked': 'true',
    }),
    makeEl('button', 'lbqa-link-letterboxd', {
      type: 'button',
      'data-url': 'https://letterboxd.com/',
    }),
    makeEl('button', 'lbqa-link-watchlist', {
      type: 'button',
      'data-url': 'https://letterboxd.com/watchlist/',
    }),
    buildEl(doc, 'button', { id: 'lbqa-link-profile', type: 'button', hidden: '' }, '', [
      makeEl('span', 'lbqa-link-profile-meta', {}),
    ]),
    makeEl('button', 'lbqa-link-support', {
      type: 'button',
      'data-url': 'https://buymeacoffee.com/shrish0608',
    }),
    makeEl('span', 'lbqa-version', {}, ''),
    makeEl('span', 'lbqa-description', {}, ''),
  ]);

  const profileBtn = rootMain.querySelector('#lbqa-link-profile');
  if (profileBtn) profileBtn.hidden = true;
  const errBanner = rootMain.querySelector('#lbqa-error-banner');
  if (errBanner) errBanner.hidden = true;

  doc.body.appendChild(rootMain);
  return doc;
}

function createFakeStorageSync(initial = {}) {
  const data = { ...initial };
  const listeners = new Set();

  return {
    data,
    sync: {
      get(keys, cb) {
        const result = {};
        if (typeof keys === 'string') {
          if (Object.prototype.hasOwnProperty.call(data, keys)) {
            result[keys] = data[keys];
          }
        } else if (Array.isArray(keys)) {
          for (const k of keys) {
            if (Object.prototype.hasOwnProperty.call(data, k)) {
              result[k] = data[k];
            }
          }
        } else {
          for (const [k, v] of Object.entries(keys || {})) {
            result[k] = Object.prototype.hasOwnProperty.call(data, k) ? data[k] : v;
          }
        }
        if (cb) cb(result);
        return Promise.resolve(result);
      },
      set(items, cb) {
        const changes = {};
        for (const [k, v] of Object.entries(items || {})) {
          const oldValue = data[k];
          data[k] = v;
          changes[k] = { oldValue, newValue: v };
        }
        for (const fn of listeners) {
          fn(changes, 'sync');
        }
        if (cb) cb();
        return Promise.resolve();
      },
    },
    onChanged: {
      addListener(fn) {
        listeners.add(fn);
      },
      removeListener(fn) {
        listeners.delete(fn);
      },
    },
  };
}

function buildMovieKnowledgePanelDoc(title = 'Past Lives', year = '2023') {
  const doc = new MockDocument();
  const rhs = buildEl(doc, 'div', { id: 'rhs' });
  const kp = buildEl(doc, 'div', { class: 'kp-wholepage' }, '', [
    buildEl(doc, 'h2', { 'data-attrid': 'title' }, title),
    buildEl(doc, 'div', { 'data-attrid': 'subtitle' }, `${year} ‧ Romance/Drama ‧ 1h 46m`),
    buildEl(doc, 'div', { 'data-attrid': 'kc:/film/film:reviews' }, 'Ratings 95%'),
    buildEl(doc, 'div', { 'data-attrid': 'kc:/film/film:release_date' }, 'Release date: June 2, 2023'),
    buildEl(doc, 'a', { href: 'https://www.imdb.com/title/tt13238346/' }, 'IMDb'),
  ]);
  rhs.appendChild(kp);
  doc.body.appendChild(rhs);
  return doc;
}

test('manifest configures MV3 popup action and existing popup assets without new permissions', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.action?.default_popup, 'popup/popup.html');
  assert.ok(fs.existsSync(path.join(rootDir, 'popup/popup.html')));
  assert.ok(fs.existsSync(path.join(rootDir, 'popup/popup.css')));
  assert.ok(fs.existsSync(path.join(rootDir, 'popup/popup.js')));
  assert.deepEqual(manifest.permissions, ['storage']);

  const html = fs.readFileSync(path.join(rootDir, 'popup/popup.html'), 'utf8');
  assert.match(html, /href="popup\.css"/);
  assert.match(html, /src="\.\.\/shared\/constants\.js"/);
  assert.match(html, /src="popup\.js"/);
});

test('popup renders initial manifest metadata, verified connected status, and quick-link URLs', async () => {
  const doc = createPopupDocument();
  const sandbox = loadScriptsInContext(['shared/constants.js', 'popup/popup.js']);
  const sent = [];

  const controller = sandbox.LBQA.createPopupController({
    doc,
    win: {},
    getManifest: () => ({ version: '1.2.3', description: 'QuickAdd test desc' }),
    sendMessage: async (msg) => {
      sent.push(msg);
      if (msg.type === sandbox.LBQA.MSG.GET_POPUP_STATUS) {
        return {
          ok: true,
          enabled: true,
          letterboxd: {
            state: 'connected',
            verified: true,
            username: 'cinephile',
            profileUrl: 'https://letterboxd.com/cinephile/',
            watchlistUrl: 'https://letterboxd.com/cinephile/watchlist/',
            message: 'Signed-in Letterboxd tab verified.',
          },
          googleIntegration: {
            state: 'active',
            message: 'Active on Google Search movie knowledge panels.',
          },
          manifest: {
            version: '1.2.3',
            description: 'QuickAdd test desc',
          },
        };
      }
      return { ok: true };
    },
  });

  await controller.init();

  assert.equal(sent[0].type, sandbox.LBQA.MSG.GET_POPUP_STATUS);
  assert.equal(doc.getElementById('lbqa-version').textContent, 'v1.2.3');
  assert.equal(doc.getElementById('lbqa-description').textContent, 'QuickAdd test desc');
  assert.equal(doc.getElementById('lbqa-enabled-pill').textContent, 'Enabled');
  assert.equal(doc.getElementById('lbqa-session-badge').textContent, 'Connected');
  assert.equal(doc.getElementById('lbqa-google-badge').textContent, 'Active');
  assert.equal(doc.getElementById('lbqa-ext-badge').textContent, 'Enabled');
  assert.equal(doc.getElementById('lbqa-toggle-btn').getAttribute('aria-checked'), 'true');

  assert.equal(
    doc.getElementById('lbqa-link-letterboxd').getAttribute('data-url'),
    'https://letterboxd.com/'
  );
  assert.equal(
    doc.getElementById('lbqa-link-watchlist').getAttribute('data-url'),
    'https://letterboxd.com/cinephile/watchlist/'
  );
  const profileBtn = doc.getElementById('lbqa-link-profile');
  assert.equal(profileBtn.hidden, false);
  assert.equal(profileBtn.getAttribute('data-url'), 'https://letterboxd.com/cinephile/');
  assert.equal(doc.getElementById('lbqa-link-profile-meta').textContent, '@cinephile');

  doc.getElementById('lbqa-link-watchlist').click();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(JSON.parse(JSON.stringify(sent[1])), {
    type: sandbox.LBQA.MSG.OPEN_URL,
    payload: { url: 'https://letterboxd.com/cinephile/watchlist/' },
  });
});

test('popup distinguishes missing tab, unverified connected claim, logged out, and challenge states', async () => {
  const doc = createPopupDocument();
  const sandbox = loadScriptsInContext(['shared/constants.js', 'popup/popup.js']);

  const controller = sandbox.LBQA.createPopupController({
    doc,
    win: {},
    sendMessage: async () => ({ ok: true, enabled: true, letterboxd: { state: 'no_tab', verified: false } }),
  });
  await controller.init();

  assert.equal(doc.getElementById('lbqa-session-badge').textContent, 'No open tab');
  assert.equal(
    doc.getElementById('lbqa-link-watchlist').getAttribute('data-url'),
    'https://letterboxd.com/watchlist/'
  );
  assert.equal(doc.getElementById('lbqa-link-profile').hidden, true);

  // Never show "Connected" when verified !== true
  controller.applyStatusResponse({
    enabled: true,
    letterboxd: {
      state: 'connected',
      verified: false,
      profileUrl: 'https://letterboxd.com/spoofed/',
      watchlistUrl: 'https://letterboxd.com/watchlist/',
    },
  });
  assert.equal(doc.getElementById('lbqa-session-badge').textContent, 'Unverified');
  assert.equal(doc.getElementById('lbqa-link-profile').hidden, true);

  controller.applyStatusResponse({
    enabled: true,
    letterboxd: { state: 'logged_out', verified: false, message: 'Please sign in.' },
  });
  assert.equal(doc.getElementById('lbqa-session-badge').textContent, 'Signed out');

  controller.applyStatusResponse({
    enabled: true,
    letterboxd: { state: 'challenge', verified: false, message: 'Security check needed.' },
  });
  assert.equal(doc.getElementById('lbqa-session-badge').textContent, 'Verify tab');
});

test('popup toggle persists enable/disable setting via background router', async () => {
  const fakeStorage = createFakeStorageSync({});
  const extId = 'test-ext-id';

  const router = createMessageRouter({
    extensionId: extId,
    storageSync: fakeStorage.sync,
    getManifestFn: () => ({ version: '1.0.0', description: 'Letterboxd QuickAdd' }),
    bridgeStatusFn: async () => ({
      state: 'no_tab',
      verified: false,
      username: null,
      message: 'No Letterboxd tab is currently open.',
    }),
  });

  const doc = createPopupDocument();
  const popupSandbox = loadScriptsInContext(['shared/constants.js', 'popup/popup.js']);
  const popupSender = { id: extId };
  const googleSender = {
    id: extId,
    tab: { id: 12 },
    url: 'https://www.google.com/search?q=dune',
  };

  const controller = popupSandbox.LBQA.createPopupController({
    doc,
    win: {},
    sendMessage: (msg) => router.handleMessage(msg, popupSender),
  });

  await controller.init();
  assert.equal(doc.getElementById('lbqa-toggle-btn').getAttribute('aria-checked'), 'true');
  assert.equal(doc.getElementById('lbqa-enabled-pill').textContent, 'Enabled');

  await controller.toggleEnabled();
  assert.equal(fakeStorage.data[popupSandbox.LBQA.STORAGE_KEYS.ENABLED], false);
  assert.equal(doc.getElementById('lbqa-toggle-btn').getAttribute('aria-checked'), 'false');
  assert.equal(doc.getElementById('lbqa-enabled-pill').textContent, 'Disabled');
  assert.equal(doc.getElementById('lbqa-google-badge').textContent, 'Paused');
  assert.equal(doc.getElementById('lbqa-ext-badge').textContent, 'Disabled');

  // Content scripts must be blocked from popup-only status/toggle actions and from movie checks when disabled
  const blockedStatus = await router.handleMessage(
    { type: popupSandbox.LBQA.MSG.GET_POPUP_STATUS },
    googleSender
  );
  assert.equal(blockedStatus.ok, false);

  const blockedToggle = await router.handleMessage(
    { type: popupSandbox.LBQA.MSG.SET_ENABLED, payload: { enabled: true } },
    googleSender
  );
  assert.equal(blockedToggle.ok, false);

  const checkWhenDisabled = await router.handleMessage(
    { type: popupSandbox.LBQA.MSG.CHECK_MOVIE, payload: { query: { title: 'Dune' } } },
    googleSender
  );
  assert.equal(checkWhenDisabled.ok, false);
  assert.equal(checkWhenDisabled.reason, 'extension_disabled');
});

test('content controller skips Google detection when disabled and resumes cleanly when re-enabled', async () => {
  const fakeStorage = createFakeStorageSync({ lbqa_enabled: false });
  const doc = buildMovieKnowledgePanelDoc('Dune', '1984');
  const messages = [];

  const sandbox = loadScriptsInContext([
    'shared/constants.js',
    'content/google-detector.js',
    'content/ui-injector.js',
    'content/content-main.js',
  ]);

  const controller = sandbox.LBQA.createContentController({
    doc,
    win: {},
    storageSync: fakeStorage.sync,
    storageOnChanged: fakeStorage.onChanged,
    sendMessage: async (msg) => {
      messages.push(msg);
      return {
        ok: true,
        status: sandbox.LBQA.STATUS.NOT_IN_WATCHLIST,
        film: {
          title: 'Dune',
          year: 1984,
          slug: 'dune',
          url: 'https://letterboxd.com/film/dune/',
          productionUid: 'film:1',
          confidence: 'high',
        },
      };
    },
  });

  controller.start();
  await new Promise((r) => setTimeout(r, 10));

  // Should not inspect Google or inject card while disabled
  assert.equal(messages.length, 0);
  assert.equal(controller.getSnapshot().enabled, false);
  assert.equal(controller.getSnapshot().ui.mounted, false);

  controller.onVisibilityOrFocus();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(messages.length, 0);

  // Re-enabling via popup storage update mounts and preserves full Google integration
  await fakeStorage.sync.set({ lbqa_enabled: true });
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(controller.getSnapshot().enabled, true);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].type, sandbox.LBQA.MSG.CHECK_MOVIE);
  assert.equal(controller.getSnapshot().ui.mounted, true);

  // Disabling again immediately unmounts the Google card
  await fakeStorage.sync.set({ lbqa_enabled: false });
  assert.equal(controller.getSnapshot().enabled, false);
  assert.equal(controller.getSnapshot().ui.mounted, false);

  controller.stop();
});

test('letterboxd-bridge exposes verified username only when includeProfile is requested', async () => {
  const doc = new MockDocument();
  doc.title = 'Dune (1984) • Letterboxd';
  doc.body.setAttribute('class', 'film-page logged-in');
  doc.body.appendChild(
    buildEl(doc, 'nav', { class: 'main-nav' }, '', [
      buildEl(doc, 'a', { href: '/films/' }, 'Films'),
      buildEl(doc, 'div', { class: 'nav-account js-nav-account' }, '', [
        buildEl(doc, 'a', { class: 'navlink has-icon', href: '/moviefan99/' }, 'moviefan99'),
      ]),
    ])
  );

  const extId = 'test-ext-id';
  const sandbox = loadScriptsInContext(['shared/constants.js', 'content/letterboxd-bridge.js']);
  const bridge = sandbox.LBQA.createLetterboxdBridge({
    extensionId: extId,
    doc,
    win: { location: { href: 'https://letterboxd.com/film/dune/' } },
    fetchFn: async () => ({ ok: true, status: 200, text: async () => '{}' }),
  });

  const standardPing = await bridge.handleMessage(
    { type: sandbox.LBQA.MSG.BRIDGE_PING },
    { id: extId }
  );
  assert.deepEqual(JSON.parse(JSON.stringify(standardPing)), {
    ok: true,
    ready: true,
    isChallenge: false,
    loggedIn: true,
  });

  const profilePing = await bridge.handleMessage(
    {
      type: sandbox.LBQA.MSG.BRIDGE_PING,
      payload: { includeProfile: true },
    },
    { id: extId }
  );
  assert.deepEqual(JSON.parse(JSON.stringify(profilePing)), {
    ok: true,
    ready: true,
    isChallenge: false,
    loggedIn: true,
    username: 'moviefan99',
  });
});

test('popup support link opens exact allowlisted Buy Me a Coffee URL without external embeds', async () => {
  const html = fs.readFileSync(path.join(rootDir, 'popup/popup.html'), 'utf8');
  assert.match(html, /id="lbqa-link-support"/);
  assert.match(html, /Enjoying QuickAdd\? Support independent development and help keep this extension free\./);
  assert.match(html, /https:\/\/buymeacoffee\.com\/shrish0608/);
  assert.equal(/<iframe|<img|src="https?:/i.test(html), false);

  const createdTabs = [];
  const extId = 'test-ext-id';
  const router = createMessageRouter({
    extensionId: extId,
    tabsApi: {
      create: async (opts) => {
        createdTabs.push(opts);
        return opts;
      },
    },
  });

  const doc = createPopupDocument();
  const popupSandbox = loadScriptsInContext(['shared/constants.js', 'popup/popup.js']);
  const controller = popupSandbox.LBQA.createPopupController({
    doc,
    win: {},
    sendMessage: (msg) => router.handleMessage(msg, { id: extId }),
  });

  await controller.init();
  const supportBtn = doc.getElementById('lbqa-link-support');
  assert.equal(supportBtn.getAttribute('data-url'), 'https://buymeacoffee.com/shrish0608');

  supportBtn.click();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(createdTabs, [{ url: 'https://buymeacoffee.com/shrish0608' }]);

  const blockedOtherCreator = await router.handleMessage(
    {
      type: popupSandbox.LBQA.MSG.OPEN_URL,
      payload: { url: 'https://buymeacoffee.com/someone-else' },
    },
    { id: extId }
  );
  assert.equal(blockedOtherCreator.ok, false);

  const blockedArbitrary = await router.handleMessage(
    {
      type: popupSandbox.LBQA.MSG.OPEN_URL,
      payload: { url: 'https://example.com/' },
    },
    { id: extId }
  );
  assert.equal(blockedArbitrary.ok, false);
});
