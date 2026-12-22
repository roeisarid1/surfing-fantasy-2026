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

import { seasonConfig, dataPath } from './seasons.js';

const PROJECT = 'surfing-fantasy';
const API_KEY = 'AIzaSyDr6zMHMmV6eCooEuUIeyfWNxCvemKAzzU';
const DOCS = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/`;
const STORE_KEY = year => `sfl:snapshot:v2:${year}`;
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

// Requests index.html already started (first load only), keyed by collection
// name or by data path without "data/" and ".json" (e.g. "2027/season").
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

/* ---- Snapshot assembly ---- */

// Firestore docs written before seasons existed (2026) carry no "season" field.
const LEGACY_YEAR = 2026;
const inSeason = (doc, year) => (doc.season != null ? Number(doc.season) === year : year === LEGACY_YEAR);

/** Admin rankings overrides: doc "men"/"women" for 2026, "<year>-men" after. */
export function overrideId(year, gender) {
  return year === LEGACY_YEAR ? gender : `${year}-${gender}`;
}

function mergeEvents(base, overrides) {
  const fsMap = Object.fromEntries(overrides.map(e => [e.id, e]));
  const baseIds = new Set(base.map(e => e.id));
  const merged = base.map(ev => fsMap[ev.id] || ev);
  overrides.forEach(ev => { if (!baseIds.has(ev.id)) merged.push(ev); });
  merged.sort((a, b) => (a.order || 0) - (b.order || 0) || String(a.date || '').localeCompare(String(b.date || '')));
  return merged;
}

function pickRankings(gender, local, overrides, year = LEGACY_YEAR) {
  const o = overrides.find(x => x.id === overrideId(year, gender));
  if (o && Array.isArray(o.data) && o.data.length > 0) return { data: o.data, source: 'override' };
  return { data: local || [], source: local ? 'local' : 'empty' };
}

const byJoin = (a, b) => new Date(a.createdAt) - new Date(b.createdAt);

/** Split the predictions collection into 2026-style picks and per-event picks of `year`. */
function splitPredictions(docs, year) {
  const legacy = {};
  const picks = {};
  for (const d of docs) {
    if (d.season == null) {
      if (year === LEGACY_YEAR) { const { id, ...rest } = d; legacy[id] = rest; }
      continue;
    }
    if (Number(d.season) !== year || !d.eventId || !d.participantId) continue;
    (picks[d.eventId] ||= {})[d.participantId] = d;
  }
  return { legacy, picks };
}

async function fetchSnapshot(year) {
  // Each source fails independently: a Firestore hiccup still shows WSL data.
  const soft = (p, fallback, label) => p.catch(e => { console.warn(`[Data] ${label}:`, e.message); return fallback; });
  const [participants, predictions, eventOverrides, rankOverrides, season, men, women] = await Promise.all([
    listCollection('participants'),
    listCollection('predictions'),
    soft(listCollection('events'), [], 'events'),
    soft(listCollection('overrides'), [], 'overrides'),
    soft(json(dataPath(year, 'season')), [], 'season json'),
    soft(json(dataPath(year, 'rankings-men')), null, 'men json'),
    soft(json(dataPath(year, 'rankings-women')), null, 'women json')
  ]);

  const { legacy, picks } = splitPredictions(predictions, year);

  return {
    year,
    season: seasonConfig(year),
    participants: participants.sort(byJoin),
    predictions: legacy,
    picks,
    events: mergeEvents(season, eventOverrides.filter(e => inSeason(e, year))),
    rankings: {
      men: pickRankings('men', men, rankOverrides, year),
      women: pickRankings('women', women, rankOverrides, year)
    },
    fetchedAt: Date.now()
  };
}

/* ---- Public API ---- */
const memory = new Map();     // year → last snapshot
const inflight = new Map();   // year → pending load (de-duplicates concurrent loads)

function readStore(year) {
  try {
    const snap = JSON.parse(localStorage.getItem(STORE_KEY(year)));
    // Re-attach the config: the stored copy may predate a config change.
    return snap ? { ...snap, season: seasonConfig(year) } : null;
  } catch { return null; }
}
function writeStore(snap) {
  try { localStorage.setItem(STORE_KEY(snap.year), JSON.stringify(snap)); } catch { /* quota / private mode */ }
}
try { localStorage.removeItem('sfl:snapshot:v1'); } catch { /* not in a browser */ }

export const Data = {
  /** Whatever we already have (memory, then localStorage) — possibly stale, possibly null. */
  peek(year) {
    if (!memory.has(year)) { const s = readStore(year); if (s) memory.set(year, s); }
    return memory.get(year) || null;
  },

  /** Fresh data from the network (shared between simultaneous callers). */
  load(year, { force = false } = {}) {
    const m = memory.get(year);
    if (!force && m && m.live && Date.now() - m.fetchedAt < FRESH_MS) return Promise.resolve(m);
    if (inflight.has(year)) return inflight.get(year);
    const p = fetchSnapshot(year)
      .then(snap => { snap.live = true; memory.set(year, snap); writeStore({ ...snap, live: false }); return snap; })
      .finally(() => inflight.delete(year));
    inflight.set(year, p);
    return p;
  },

  /** After a write: the next load must hit the network. */
  invalidate() {
    for (const m of memory.values()) m.live = false;
  }
};

// Exposed for tests.
export const _internal = { decodeFields, mergeEvents, pickRankings, splitPredictions, inSeason };

/** Same content? (ignores timestamps) — used to skip a needless re-render. */
export function sameData(a, b) {
  if (!a || !b || a.year !== b.year) return false;
  const strip = s => JSON.stringify([s.participants, s.predictions, s.picks, s.events, s.rankings]);
  return strip(a) === strip(b);
}
