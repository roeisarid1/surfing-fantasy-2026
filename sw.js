/* ============================================================
   sw.js — Makes the site installable, fast on repeat visits, and
   able to open offline.

   Code (scripts, styles, icons): served from the phone at once, all
   from one deploy. CACHE is named after the code (scripts/stamp-sw.js),
   so a deploy changes this file; the browser then installs the new
   worker, which fetches the whole new set — it shows on the next visit.
   The page itself and data/*.json (rankings, results): network first,
   so they're current; after 3 s without an answer, or offline, the
   last copy. Everything else (Firestore, Google Fonts, the Firebase
   SDK) goes straight to the network: data.js keeps its own snapshot.
   ============================================================ */
const CACHE = 'sfl-7918be10e2';
const SHELL = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'js/app.js', 'js/data.js', 'js/scoring.js', 'js/pins.js', 'js/ui.js', 'js/chart.js',
  'js/router.js', 'js/participants.js', 'js/rankings.js', 'js/events.js', 'js/storage.js',
  'js/seasons.js', 'js/picks.js', 'js/deadlines.js', 'icons/icon-192.png', 'icons/icon.svg'
];

self.addEventListener('install', e => {
  // 'reload': straight from the server. The browser's own cache may still hold
  // the previous deploy's files for a while (GitHub Pages: max-age=600), and
  // whatever lands here is served until the next deploy.
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  const fresh = req.mode === 'navigate' || url.pathname.includes('/data/');
  e.respondWith(fresh ? networkFirst(req, e) : cacheFirst(req));
});

/** From the network (asking the server, never a stale HTTP-cache copy) and into the cache. */
function fromNetwork(req, cache) {
  return fetch(req, { cache: 'no-cache' }).then(res => {
    if (res.ok) cache.put(req, res.clone());
    return res;
  });
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  return hit || fromNetwork(req, cache);
}

async function networkFirst(req, e) {
  const cache = await caches.open(CACHE);
  const network = fromNetwork(req, cache);
  e.waitUntil(network.then(() => {}, () => {}));
  const cached = () => cache.match(req, { ignoreSearch: true })
    .then(hit => hit || (req.mode === 'navigate' ? cache.match('index.html') : undefined));
  const slow = new Promise(resolve => setTimeout(resolve, 3000)).then(cached);
  try {
    // Whichever comes first: the network, or (after 3 s) a cached copy.
    return await Promise.race([network, slow.then(hit => hit || network)]);
  } catch {
    return (await cached()) || Response.error();
  }
}
