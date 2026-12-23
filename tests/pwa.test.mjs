import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const sw = readFileSync(new URL('sw.js', root), 'utf8');
const shell = JSON.parse(sw.match(/const SHELL = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"'));

test('the service worker caches every script, so the app opens offline', () => {
  for (const f of readdirSync(new URL('js/', root)).filter(f => f.endsWith('.js'))) {
    if (f === 'firebase.js') continue;   // writes only; needs the network anyway
    assert.ok(shell.includes(`js/${f}`), `js/${f} missing from SHELL in sw.js`);
  }
});

test('every file the service worker caches exists', () => {
  for (const f of shell.filter(f => f !== './')) assert.ok(existsSync(new URL(f, root)), f);
});

test('the manifest is valid JSON and its icons exist', () => {
  const m = JSON.parse(readFileSync(new URL('manifest.webmanifest', root), 'utf8'));
  assert.equal(m.display, 'standalone');
  for (const i of m.icons) assert.ok(existsSync(new URL(i.src, root)), i.src);
});

test('the cache name matches the code (run node scripts/stamp-sw.js)', async () => {
  const { createRequire } = await import('node:module');
  const { cacheName } = createRequire(import.meta.url)('../scripts/stamp-sw.js');
  const current = sw.match(/const CACHE = '([^']*)';/)[1];
  assert.equal(current, cacheName(sw));
});
