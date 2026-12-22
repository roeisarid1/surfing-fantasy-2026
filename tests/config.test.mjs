// Season config stays consistent across the files that need it — run with `node --test`.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CURRENT_SEASON, SEASONS } from '../js/seasons.js';

test('index.html prefetches the same current season as js/seasons.js', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const m = /var CURRENT = (\d{4})/.exec(html);
  assert.ok(m, 'CURRENT not found in index.html');
  assert.equal(Number(m[1]), CURRENT_SEASON);
});

test('every season has its data folder', () => {
  for (const year of Object.keys(SEASONS)) {
    for (const f of ['season', 'rankings-men', 'rankings-women', 'surfers-men', 'surfers-women']) {
      const p = new URL(`../data/${year}/${f}.json`, import.meta.url);
      assert.ok(fs.existsSync(p), `missing data/${year}/${f}.json`);
      JSON.parse(fs.readFileSync(p, 'utf8'));
    }
  }
});
