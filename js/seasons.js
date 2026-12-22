/* ============================================================
   seasons.js — Which seasons exist and how each one is played.
   The single source of truth for the app AND the scraper
   (scripts/scrape-wsl.js imports this file).

   Starting a new season = add an entry here, bump CURRENT_SEASON,
   and update the same number in index.html's prefetch script
   (a test checks the two agree).

   format:
     'classic'   — one set of picks for the whole season, scored at
                   every event and again against the final rankings.
     'per-event' — season picks (scored only against the final world
                   rankings = the Season Bonus) made before the first
                   event, plus fresh picks before every event.
   carryOver (per-event only): no picks for an event → your previous
     event's picks count (for the first event: your season picks).
   ============================================================ */

export const SEASON_BONUS_ID = 'world-rankings-bonus';

export const SEASONS = {
  2026: { year: 2026, format: 'classic', champion: { name: 'Micky', points: 286 } },
  2027: { year: 2027, format: 'per-event', carryOver: true }
};

export const CURRENT_SEASON = 2027;

/** Newest first. */
export const SEASON_YEARS = Object.keys(SEASONS).map(Number).sort((a, b) => b - a);

const KEY = 'sfl:season';
const store = () => (typeof localStorage !== 'undefined' ? localStorage : null);

/** The season the visitor is looking at (an archive, or the current one). */
export function selectedSeason() {
  const y = Number(store()?.getItem(KEY));
  return SEASONS[y] ? y : CURRENT_SEASON;
}

export function setSelectedSeason(year) {
  const s = store();
  if (!s) return;
  if (Number(year) === CURRENT_SEASON) s.removeItem(KEY);
  else s.setItem(KEY, String(year));
}

export function seasonConfig(year) {
  return SEASONS[year] || SEASONS[CURRENT_SEASON];
}

/** data/<year>/<file>.json — season, rankings-men, rankings-women, surfers-men, surfers-women */
export function dataPath(year, file) {
  return `data/${year}/${file}.json`;
}
