import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');

test('manifest.json is valid MV3 with minimal permissions and existing files', () => {
  const manifestPath = path.join(projectRoot, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, 'Letterboxd QuickAdd');
  assert.deepEqual(manifest.permissions, ['storage']);
  assert.deepEqual(manifest.host_permissions, ['https://letterboxd.com/*']);

  // Ensure legacy declarativeNetRequest permission and module remain removed
  assert.equal(manifest.permissions.some((p) => p.startsWith('declarativeNetRequest')), false);
  assert.equal(fs.existsSync(path.join(projectRoot, 'background/net-rules.js')), false);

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

  // Verify service worker, popup, and icons exist
  assert.ok(fs.existsSync(path.join(projectRoot, manifest.background.service_worker)));
  assert.ok(fs.existsSync(path.join(projectRoot, manifest.action.default_popup)));
  for (const iconPath of Object.values(manifest.icons)) {
    assert.ok(fs.existsSync(path.join(projectRoot, iconPath)), `Missing icon: ${iconPath}`);
  }
});
