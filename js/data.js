/* ============================================================
   data.js — Fast, read-only access to everything the views show.

   Why not the Firebase SDK? It is ~140 KB of JavaScript that a phone
   must download and parse before the first byte of data is even
   requested, and then a WebChannel handshake follows. Reads here are
   plain fetches against Firestore's REST API, all in parallel with the
   static JSON files. The SDK is only loaded when something is written
   (see firebase.js / fb()).

   Stale-while-revalidate: the last snapshot is kept in localStorage, so
   a repeat visit renders instantly and then refreshes in the background.
   ============================================================ */

const PROJECT = 'surfing-fantasy';
const API_KEY = 'AIzaSyDr6zMHMmV6eCooEuUIeyfWNxCvemKAzzU';
const DOCS = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/`;
const STORE_KEY = 'sfl:snapshot:v1';
const FRESH_MS = 30 * 1000;           // in-memory data younger than this is reused as-is

/* ---- Firestore REST value decoding ---- */
function decode(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v)    return v.stringValue;
  if ('integerValue' in v)   return Number(v.integerValue);
  if ('doubleValue' in v)    return v.doubleValue;
  if ('booleanValue' in v)   return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v)      return null;
  if ('arrayValue' in v)     return (v.arrayValue.values || []).map(decode);
  if ('mapValue' in v)       return decodeFields(v.mapValue.fields);
  return null;
}
function decodeFields(fields = {}) {
  const out = {};
  for (const [k, v] of Object.entries(fields)) out[k] = decode(v);
  return out;
}

// Requests index.html already started (first load only).
function takePrefetch(key) {
  const p = window.__sflPrefetch?.[key];
  if (p) delete window.__sflPrefetch[key];
  return p || null;
}

async function listCollection(name) {
  const docs = [];
  let pageToken = '';
  let first = takePrefetch(name);
  do {
    // A failed prefetch just falls back to a normal request.
    let body = first ? await first.catch(() => null) : null;
    first = null;
    if (!body) {
      const url = `${DOCS}${name}?pageSize=300&key=${API_KEY}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`Firestore ${name}: HTTP ${res.status}`);
      body = await res.json();
    }
    for (const d of body.documents || []) {
      docs.push({ id: d.name.split('/').pop(), ...decodeFields(d.fields) });
    }
    pageToken = body.nextPageToken || '';
  } while (pageToken);
  return docs;
}

// GitHub Pages sends ETags: `no-cache` revalidates (a cheap 304) instead of
// re-downloading, unlike the old `?v=Date.now()` cache-buster.
async function json(path) {
  const pre = takePrefetch(path.replace(/^data\//, '').replace(/\.json$/, ''));
  if (pre) {
    const v = await pre.catch(() => undefined);
    if (v !== undefined) return v;
  }
  const res = await fetch(path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

/* ---- Snapshot assembly (same rules the old per-module getters used) ---- */
function mergeEvents(base, overrides) {
  const fsMap = Object.fromEntries(overrides.map(e => [e.id, e]));
  const baseIds = new Set(base.map(e => e.id));
  const merged = base.map(ev => fsMap[ev.id] || ev);
  overrides.forEach(ev => { if (!baseIds.has(ev.id)) merged.push(ev); });
  merged.sort((a, b) => (a.order || 0) - (b.order || 0) || String(a.date || '').localeCompare(String(b.date || '')));
  return merged;
}

function pickRankings(gender, local, overrides) {
  const o = overrides.find(x => x.id === gender);
  if (o && Array.isArray(o.data) && o.data.length > 0) return { data: o.data, source: 'override' };
  return { data: local || [], source: local ? 'local' : 'empty' };
}

const byJoin = (a, b) => new Date(a.createdAt) - new Date(b.createdAt);

async function fetchSnapshot() {
  // Each source fails independently: a Firestore hiccup still shows WSL data.
  const soft = (p, fallback, label) => p.catch(e => { console.warn(`[Data] ${label}:`, e.message); return fallback; });
  const [participants, predictions, eventOverrides, rankOverrides, season, men, women] = await Promise.all([
    listCollection('participants'),
    listCollection('predictions'),
    soft(listCollection('events'), [], 'events'),
    soft(listCollection('overrides'), [], 'overrides'),
    soft(json('data/season-2026.json'), [], 'season json'),
    soft(json('data/current-rankings-men.json'), null, 'men json'),
    soft(json('data/current-rankings-women.json'), null, 'women json')
  ]);

  const predictionsMap = {};
  for (const p of predictions) { const { id, ...rest } = p; predictionsMap[id] = rest; }

  return {
    participants: participants.sort(byJoin),
    predictions: predictionsMap,
    events: mergeEvents(season, eventOverrides),
    rankings: {
      men: pickRankings('men', men, rankOverrides),
      women: pickRankings('women', women, rankOverrides)
    },
    fetchedAt: Date.now()
  };
}

/* ---- Public API ---- */
let memory = null;     // last snapshot
let inflight = null;   // de-duplicates concurrent loads

function readStore() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY)); } catch { return null; }
}
function writeStore(snap) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(snap)); } catch { /* quota / private mode */ }
}

export const Data = {
  /** Whatever we already have (memory, then localStorage) — possibly stale, possibly null. */
  peek() {
    if (!memory) memory = readStore();
    return memory;
  },

  /** Fresh data from the network (shared between simultaneous callers). */
  load({ force = false } = {}) {
    if (!force && memory && Date.now() - memory.fetchedAt < FRESH_MS && memory.live) return Promise.resolve(memory);
    if (inflight) return inflight;
    inflight = fetchSnapshot()
      .then(snap => { snap.live = true; memory = snap; writeStore({ ...snap, live: false }); return snap; })
      .finally(() => { inflight = null; });
    return inflight;
  },

  /** After a write: the next load must hit the network. */
  invalidate() {
    if (memory) memory.live = false;
  }
};

// Exposed for tests.
export const _internal = { decodeFields, mergeEvents, pickRankings };

/** Same content? (ignores timestamps) — used to skip a needless re-render. */
export function sameData(a, b) {
  if (!a || !b) return false;
  const strip = s => JSON.stringify([s.participants, s.predictions, s.events, s.rankings]);
  return strip(a) === strip(b);
}
