/* ============================================================
   sw.js — Makes the site installable and lets it open offline.

   Same-origin files (the page, scripts, styles, icons, data/*.json):
   network first, so a new deploy shows up right away; if the network
   is slow (over 3 s) or gone, the last copy from the cache is used.
   Everything else (Firestore, Google Fonts, the Firebase SDK) goes
   straight to the network: data.js keeps its own saved snapshot.
   ============================================================ */
const CACHE = 'sfl-v3';
const SHELL = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'js/app.js', 'js/data.js', 'js/scoring.js', 'js/pins.js', 'js/ui.js', 'js/chart.js',
  'js/router.js', 'js/participants.js', 'js/rankings.js', 'js/events.js', 'js/storage.js',
  'js/seasons.js', 'js/picks.js', 'js/deadlines.js', 'icons/icon-192.png', 'icons/icon.svg'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(networkFirst(req, e));
});

async function networkFirst(req, e) {
  const cache = await caches.open(CACHE);
  // no-cache: always ask the server (a cheap 304 when nothing changed), never a stale HTTP-cache copy.
  const network = fetch(req, { cache: 'no-cache' }).then(res => {
    if (res.ok) cache.put(req, res.clone());
    return res;
  });
  e.waitUntil(network.then(() => {}, () => {}));
  const cached = () => cache.match(req, { ignoreSearch: true })
    .then(hit => hit || (req.mode === 'navigate' ? cache.match('index.html') : undefined));
  const slow = new Promise(resolve => setTimeout(resolve, 3000)).then(cached);
  try {
    // Whichever comes first: the network, or (after 3 s) a cached copy.
    const res = await Promise.race([network, slow.then(hit => hit || network)]);
    return res;
  } catch {
    return (await cached()) || Response.error();
  }
}
