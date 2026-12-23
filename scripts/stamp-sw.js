/* ============================================================
   stamp-sw.js — Names the service worker's cache after the code.

   The phone serves the app's files from that cache. A new name makes
   it fetch every file again, all from the same deploy, so a visit never
   mixes old and new files. Run after changing any file the cache holds:
     node scripts/stamp-sw.js
   (tests/pwa.test.mjs fails when it's out of date.)
   ============================================================ */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const SW = path.join(ROOT, 'sw.js');

function cacheName(swText) {
  const shell = JSON.parse(swText.match(/const SHELL = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"'));
  const files = new Set(shell.filter(f => f !== './'));
  for (const f of fs.readdirSync(path.join(ROOT, 'js'))) if (f.endsWith('.js')) files.add(`js/${f}`);
  const hash = crypto.createHash('sha1');
  for (const f of [...files].sort()) {
    const buf = fs.readFileSync(path.join(ROOT, f));
    // Line endings differ between checkouts; the code doesn't.
    hash.update(f).update(/\.(png|ico)$/.test(f) ? buf : buf.toString('utf8').replace(/\r\n/g, '\n'));
  }
  return 'sfl-' + hash.digest('hex').slice(0, 10);
}

module.exports = { cacheName };

if (require.main === module) {
  const text = fs.readFileSync(SW, 'utf8');
  const name = cacheName(text);
  fs.writeFileSync(SW, text.replace(/const CACHE = '[^']*';/, `const CACHE = '${name}';`));
  console.log(`sw.js: CACHE = '${name}'`);
}
