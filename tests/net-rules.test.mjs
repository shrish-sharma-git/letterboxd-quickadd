import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildScopedSessionRules, DNR_RULE_IDS } from '../background/net-rules.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');

test('manifest.json is valid MV3 with minimal permissions and existing files', () => {
  const manifestPath = path.join(projectRoot, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, 'Letterboxd QuickAdd');
  assert.deepEqual(manifest.permissions, ['declarativeNetRequestWithHostAccess', 'storage']);
  assert.deepEqual(manifest.host_permissions, ['https://letterboxd.com/*']);

  // Verify no broad wildcard TLD or <all_urls> across all content script entries
  assert.equal(manifest.content_scripts.length, 2);
  for (const entry of manifest.content_scripts) {
    for (const pattern of entry.matches) {
      assert.ok(!pattern.includes('<all_urls>'));
      assert.ok(!pattern.includes('google.*'));
    }
    for (const scriptPath of entry.js) {
      assert.ok(fs.existsSync(path.join(projectRoot, scriptPath)), `Missing content script: ${scriptPath}`);
    }
  }
  assert.deepEqual(manifest.content_scripts[1].matches, ['https://letterboxd.com/*']);

  // Verify service worker and icons exist
  assert.ok(fs.existsSync(path.join(projectRoot, manifest.background.service_worker)));
  for (const iconPath of Object.values(manifest.icons)) {
    assert.ok(fs.existsSync(path.join(projectRoot, iconPath)), `Missing icon: ${iconPath}`);
  }
});

test('buildScopedSessionRules strictly scopes Origin/Referer modification to extension POST endpoints', () => {
  const fakeExtId = 'abcdefghijklmnopqrstuvwxyzabcdef';
  const rules = buildScopedSessionRules(fakeExtId);

  assert.equal(rules.length, 2);
  assert.deepEqual(
    rules.map((r) => r.id),
    [DNR_RULE_IDS.METADATA_POST, DNR_RULE_IDS.WATCHLIST_ADD_POST]
  );

  for (const rule of rules) {
    assert.equal(rule.action.type, 'modifyHeaders');
    assert.equal(rule.action.responseHeaders, undefined);
    assert.deepEqual(rule.condition.initiatorDomains, [fakeExtId]);
    assert.deepEqual(rule.condition.requestDomains, ['letterboxd.com']);
    assert.deepEqual(rule.condition.requestMethods, ['post']);
    assert.deepEqual(rule.condition.resourceTypes, ['xmlhttprequest']);
    assert.ok(
      rule.condition.urlFilter === '|https://letterboxd.com/ajax/letterboxd-metadata/' ||
        rule.condition.urlFilter === '|https://letterboxd.com/watchlist/add-films/'
    );

    const headerNames = rule.action.requestHeaders.map((h) => h.header);
    assert.deepEqual(headerNames, ['Origin', 'Referer']);
    for (const h of rule.action.requestHeaders) {
      assert.equal(h.operation, 'set');
      assert.ok(h.value.startsWith('https://letterboxd.com'));
    }
  }
});

test('buildScopedSessionRules rejects missing extensionId', () => {
  assert.throws(() => buildScopedSessionRules(''), /extensionId/);
  assert.throws(() => buildScopedSessionRules(null), /extensionId/);
});
