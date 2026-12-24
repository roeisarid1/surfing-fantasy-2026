/* ============================================================
   scrape-wsl.js — Pull everything the app needs from
   worldsurfleague.com and write it into data/.

     data/<year>/rankings-men.json     season standings (men)
     data/<year>/rankings-women.json   season standings (women)
     data/<year>/season.json           per-event results + schedule
     data/<year>/surfers-*.json        the pick pool (only ever grows)

   Run:  node scripts/scrape-wsl.js
   Scrapes the current season from js/seasons.js. YEAR=<year> in the
   environment scrapes that season too (the workflow's manual input).

   Nothing is written unless the parse looks sane, so a markup change
   on WSL's side surfaces as a non-zero exit rather than empty results.
   ============================================================ */

const fs = require('fs');
const path = require('path');
const { fetchRankings, fetchSchedule, unmappedCountries } = require('./lib/wsl');

const DATA_DIR = path.join(__dirname, '..', 'data');
const yearDir = (year) => path.join(DATA_DIR, String(year));

const MIN_MEN = 20;
const MIN_WOMEN = 15;
const MIN_EVENTS = 8;

/* Event ids are what picks and admin edits are keyed by, so they must
   never change mid-season. 2026's were hand-named before the scraper
   existed — those are pinned here. Later seasons get ids from
   eventId() below and then keep them (matched by name, else by slot). */
const EVENT_ID_ALIASES_2026 = {
  'rip-curl-pro-bells-beach': 'bells-beach-2026',
  'western-australia-margaret-river-pro': 'margaret-river-2026',
  'bonsoy-gold-coast-pro': 'gold-coast-2026',
  'corona-cero-new-zealand-pro': 'new-zealand-2026',
  'surf-city-el-salvador-pro': 'el-salvador-2026',
  'vivo-rio-pro': 'rio-pro-2026',
  'outerknown-tahiti-pro': 'tahiti-pro-2026',
  'fiji-pro': 'fiji-pro-2026',
  'lexus-trestles-pro': 'trestles-pro-2026',
  'meo-rip-curl-pro-portugal': 'portugal-pro-2026',
  'surf-abu-dhabi': 'surf-abu-dhabi-2026',
  'lexus-pipe-masters': 'pipe-masters-2026'
};

const SEASON_BONUS_ID = 'world-rankings-bonus';  // same as js/seasons.js

const warnings = [];
const warn = (msg) => {
  warnings.push(msg);
  console.warn(`  ! ${msg}`);
};

/* ------------------------------------------------------------
   Serialising
   ------------------------------------------------------------ */

/** One surfer per line, so a live event produces a readable git diff. */
function surferLine(s, indent) {
  return (
    `${indent}{ "rank": ${s.rank}, "name": ${JSON.stringify(s.name)}, ` +
    `"country": ${JSON.stringify(s.country)} }`
  );
}

function serializeRankings(rows) {
  const lines = rows.map(
    (r) =>
      `  { "rank": ${r.rank}, "name": ${JSON.stringify(r.name)}, ` +
      `"country": ${JSON.stringify(r.country)}, "points": ${r.points} }`
  );
  return `[\n${lines.join(',\n')}\n]\n`;
}

function serializeSeason(events) {
  const blocks = events.map((ev) => {
    const field = (k) => `    ${JSON.stringify(k)}: ${JSON.stringify(ev[k])}`;
    const list = (k) =>
      ev[k].length === 0
        ? `    ${JSON.stringify(k)}: []`
        : `    ${JSON.stringify(k)}: [\n` +
          ev[k].map((s) => surferLine(s, '      ')).join(',\n') +
          `\n    ]`;

    return (
      '  {\n' +
      [
        field('id'),
        field('name'),
        field('date'),
        field('order'),
        field('type'),
        field('status'),
        field('completed'),
        list('men'),
        list('women')
      ].join(',\n') +
      '\n  }'
    );
  });
  return `[\n${blocks.join(',\n')}\n]\n`;
}

function writeIfChanged(file, next, label) {
  const prev = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (next === prev) {
    console.log(`${label}: unchanged`);
    return false;
  }
  fs.writeFileSync(file, next);
  console.log(`${label}: updated`);
  return true;
}

/* ------------------------------------------------------------
   Season file
   ------------------------------------------------------------ */

function eventId(ev, existing, year, taken) {
  if (String(year) === '2026' && ev.slug && EVENT_ID_ALIASES_2026[ev.slug]) {
    return EVENT_ID_ALIASES_2026[ev.slug];
  }
  const free = (e) => e.id !== SEASON_BONUS_ID && !taken.has(e.id);

  // WSL publishes some events before their page exists, so an event gains a
  // slug mid-season, and sponsors rename events. Reusing the id we already
  // stored — by name, else by the same calendar slot and date — keeps picks
  // attached to the event.
  const known =
    existing.find((e) => free(e) && e.name === ev.name) ||
    existing.find((e) => free(e) && e.order === ev.number && e.date === ev.date) ||
    // A placeholder (no WSL page yet) keeps its id when the real event shows
    // up in its slot, even if the name and the date change together.
    existing.find((e) => free(e) && e.order === ev.number && /^ct-event-\d+-/.test(e.id));
  if (known) return known.id;

  if (!ev.slug) return `ct-event-${String(ev.number).padStart(2, '0')}-${year}`;
  return `${ev.slug}-${year}`;
}

/**
 * WSL serves the latest finished season for a year that hasn't started
 * (the 2027 page shows 2026's standings in December). Rankings only count
 * when the season has begun and no event has more results than ran.
 */
function rankingsBelongToSeason(schedule, athletes) {
  const ran = schedule.filter((e) => e.status !== 'upcoming' && e.status !== 'canceled').length;
  const withResults = athletes.placesByEvent.filter((list) => list && list.length > 0).length;
  return ran > 0 && withResults <= ran;
}

/** Pick pool: everyone already in it, plus anyone new in the standings. Never shrinks. */
function mergeRoster(roster, standings) {
  const out = roster.map(({ name, country }) => ({ name, country }));
  const have = new Set(out.map((s) => s.name.toLowerCase()));
  for (const s of standings) {
    if (have.has(s.name.toLowerCase())) continue;
    have.add(s.name.toLowerCase());
    out.push({ name: s.name, country: s.country });
  }
  return out;
}

function serializeRoster(rows) {
  const lines = rows.map((r) => `  { "name": ${JSON.stringify(r.name)}, "country": ${JSON.stringify(r.country)} }`);
  return `[\n${lines.join(',\n')}\n]\n`;
}

function buildSeason(schedule, men, women, existing, year = 2026) {
  const taken = new Set();
  const events = schedule.map((ev) => {
    const idx = ev.number - 1;
    const menResults = men.placesByEvent[idx] || [];
    const womenResults = women.placesByEvent[idx] || [];

    // WSL flips the schedule badge to "Completed" before we can be sure the
    // rankings table caught up. Scoring an event with no results would hand
    // every participant a zero, so require at least one result to agree.
    let completed = ev.completed;
    if (completed && menResults.length === 0 && womenResults.length === 0) {
      warn(
        `event ${ev.number} (${ev.name}) is marked Completed on WSL but has no ` +
          'results in the rankings table yet — leaving it uncompleted for now'
      );
      completed = false;
    }

    const id = eventId(ev, existing, year, taken);
    taken.add(id);
    return {
      id,
      name: ev.name,
      date: ev.date,
      order: ev.number,
      type: 'competition',
      status: ev.status,
      completed,
      men: menResults,
      women: womenResults
    };
  });

  // Anything the app knows about that WSL no longer lists — keep it rather
  // than silently dropping results someone may already have been scored on.
  const producedIds = new Set([...events.map((e) => e.id), SEASON_BONUS_ID]);
  for (const old of existing) {
    if (producedIds.has(old.id)) continue;
    const hasResults = (old.men || []).length > 0 || (old.women || []).length > 0;
    if (!old.completed && !hasResults) {
      // Dropped from the calendar before it ran (e.g. Surf Abu Dhabi 2026):
      // WSL called it off. Left "upcoming", it would block the season bonus.
      warn(`event "${old.id}" is no longer on WSL's calendar and never ran — marked canceled`);
      events.push({ ...old, status: 'canceled', completed: false });
      continue;
    }
    warn(`event "${old.id}" is no longer on WSL's calendar — kept as-is`);
    events.push({ status: 'unknown', ...old });
  }

  events.sort((a, b) => (a.order || 0) - (b.order || 0));

  const prevBonus = existing.find((e) => e.id === SEASON_BONUS_ID);
  const seasonOver =
    events.length > 0 &&
    events.every((e) => e.completed || e.status === 'canceled');

  events.push({
    id: SEASON_BONUS_ID,
    name: prevBonus?.name || 'Season Bonus — WSL World Rankings',
    date: prevBonus?.date || `${year}-12-31`,
    order: events.length + 1,
    type: 'season',
    status: seasonOver ? 'over' : 'upcoming',
    completed: seasonOver,
    // Final standings decide the bonus; keeping them live lets the app
    // preview where the bonus stands mid-season.
    men: men.standings.map(({ rank, name, country }) => ({ rank, name, country })),
    women: women.standings.map(({ rank, name, country }) => ({ rank, name, country }))
  });

  return events;
}

/* ------------------------------------------------------------ */

async function scrapeSeason(year, isCurrent) {
  const [rawMen, rawWomen, schedule] = await Promise.all([
    fetchRankings('mct', year),
    fetchRankings('wct', year),
    fetchSchedule(year)
  ]);

  if (schedule.length < MIN_EVENTS) {
    throw new Error(
      `${year} schedule: ${schedule.length} events (expected ≥ ${MIN_EVENTS}) — ` +
        'the page markup probably changed'
    );
  }

  // Before the first event WSL's rankings page for this year is last season's.
  const started = rankingsBelongToSeason(schedule, rawMen);
  const empty = { standings: [], placesByEvent: [] };
  const men = started ? rawMen : empty;
  const women = started ? rawWomen : empty;
  if (!started) {
    console.log(`${year}: season not started — rankings left empty`);
  } else {
    if (men.standings.length < MIN_MEN) {
      throw new Error(
        `${year} men's rankings: ${men.standings.length} rows (expected ≥ ${MIN_MEN}) — ` +
          'the page markup probably changed'
      );
    }
    if (women.standings.length < MIN_WOMEN) {
      throw new Error(
        `${year} women's rankings: ${women.standings.length} rows (expected ≥ ${MIN_WOMEN}) — ` +
          'the page markup probably changed'
      );
    }
  }

  console.log(
    `Fetched ${year}: ${men.standings.length} men, ${women.standings.length} women, ` +
      `${schedule.length} events`
  );

  const dir = yearDir(year);
  fs.mkdirSync(dir, { recursive: true });

  writeIfChanged(
    path.join(dir, 'rankings-men.json'),
    serializeRankings(men.standings),
    `${year} rankings/men   (leader ${men.standings[0]?.name || '—'})`
  );
  writeIfChanged(
    path.join(dir, 'rankings-women.json'),
    serializeRankings(women.standings),
    `${year} rankings/women (leader ${women.standings[0]?.name || '—'})`
  );

  // Past seasons are an archive: their pick pool stays as it was.
  for (const [g, athletes] of isCurrent ? [['men', men], ['women', women]] : []) {
    const file = path.join(dir, `surfers-${g}.json`);
    const roster = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
    writeIfChanged(file, serializeRoster(mergeRoster(roster, athletes.standings)), `${year} surfers/${g}`);
  }

  const seasonFile = path.join(dir, 'season.json');
  const existing = fs.existsSync(seasonFile) ? JSON.parse(fs.readFileSync(seasonFile, 'utf8')) : [];
  const season = buildSeason(schedule, men, women, existing, year);
  writeIfChanged(seasonFile, serializeSeason(season), `${year} season`);

  for (const ev of season) {
    if (ev.type === 'season') continue;
    const state = ev.completed ? 'done' : ev.status;
    console.log(
      `  ${String(ev.order).padStart(2)}. ${ev.name} — ${ev.date} — ${state} ` +
        `(${ev.men.length}m / ${ev.women.length}w)`
    );
  }
}

/**
 * The workflow wakes every 30 minutes. Outside an event's days that's far
 * more than needed, so a scheduled run only scrapes on the 3-hour mark —
 * unless an event is on, or starts within a day (then: every run, so the
 * live board stays close to WSL's).
 */
function eventWindowOpen(events, now = new Date()) {
  const DAY = 86400000;
  return events.some((e) => {
    if (e.type === 'season' || e.completed || e.status === 'canceled') return false;
    if (['live', 'on', 'standby'].includes(e.status)) return true;
    const start = Date.parse(e.date);
    return Number.isFinite(start) && start - now.getTime() < DAY && now.getTime() - start < 21 * DAY;
  });
}

function shouldSkipScheduledRun(year, now = new Date()) {
  if (process.env.GITHUB_EVENT_NAME !== 'schedule') return false;
  if (now.getUTCHours() % 3 === 0 && now.getUTCMinutes() < 30) return false;
  const file = path.join(yearDir(year), 'season.json');
  const events = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  return !eventWindowOpen(events, now);
}

async function main() {
  const { CURRENT_SEASON } = await import('../js/seasons.js');
  if (shouldSkipScheduledRun(CURRENT_SEASON)) {
    console.log('No event on or about to start — skipping (the next 3-hour run scrapes).');
    return;
  }
  // The workflow still passes YEAR (its manual-run input); scrape that too.
  // The workflow passes YEAR=2026 by default; only a manual run asks for another season.
  const extra = process.env.GITHUB_EVENT_NAME === 'schedule' ? null : Number(process.env.YEAR) || null;
  const years = [...new Set([CURRENT_SEASON, extra].filter(Boolean))];
  for (const year of years) await scrapeSeason(year, year === CURRENT_SEASON);

  for (const c of unmappedCountries()) {
    warn(`no country code mapped for "${c}" — wrote the full name`);
  }

  if (warnings.length) console.log(`\n${warnings.length} warning(s).`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`FAILED — ${err.message}`);
    process.exit(1);
  });
}

module.exports = { buildSeason, rankingsBelongToSeason, mergeRoster, eventWindowOpen, SEASON_BONUS_ID };
