/* ============================================================
   app.js — Bootstrap + all view renderers
   ES module: imports all dependencies
   ============================================================ */
import { Storage }      from './storage.js';
import { Scoring }      from './scoring.js';
import { Participants } from './participants.js';
import { Data, sameData } from './data.js';
import { Router }       from './router.js';
import { UI }           from './ui.js';
import { renderSeasonRace, shortEventName, SERIES_COLORS } from './chart.js';
import { Picks }        from './picks.js';
import { Pins, Me }     from './pins.js';
import { Deadlines }    from './deadlines.js';
import { SEASONS, SEASON_YEARS, CURRENT_SEASON, selectedSeason, setSelectedSeason, dataPath } from './seasons.js';

// Expose Scoring to UI helpers
window._Scoring = Scoring;

function setView(html) {
  UI.stopCountdown();
  stopLiveRefresh();
  const y = selectedSeason();
  const archive = y !== CURRENT_SEASON
    ? `<div class="archive-bar">You're looking at the ${y} season. <button type="button" class="linklike" data-season="${CURRENT_SEASON}">Back to ${CURRENT_SEASON} →</button></div>`
    : '';
  document.getElementById('app').innerHTML = archive + html;
}

function switchSeason(year) {
  setSelectedSeason(year);
  const sel = document.getElementById('seasonSelect');
  if (sel) sel.value = String(selectedSeason());
  // A per-event picks page belongs to one season; go to the participant's hub.
  const m = /^#\/picks\/([^/]+)\//.exec(location.hash);
  if (m) Router.navigate('/predictions/' + m[1]); else refreshView();
}

const isPerEvent = data => data.season.format === 'per-event';
const picksOfFor = data => Picks.resolver(data);
const hasPicksFor = data => pid => Picks.hasAny(data, pid);
const evTitle = ev => ev.type === 'season' ? 'Season picks — final world rankings' : ev.name;

/** "Tue 24 Mar, 14:00" in the visitor's own time zone. */
function fmtClose(ms) {
  return new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

const LOADER = `<div class="loader" role="status" aria-label="Loading"><div class="loader__spinner"></div></div>`;

// Bumped on every navigation, so a late network response never paints over another page.
let _route = 0;

/**
 * Stale-while-revalidate rendering: paint the saved snapshot immediately (if any),
 * then repaint once fresh data arrives — only if something actually changed.
 * opts.fresh: wait for live data first (pages where stale data would mislead,
 * e.g. the picks editor right after a save).
 */
function showData(render, opts = {}) {
  const my = _route;
  const year = selectedSeason();
  const cached = opts.fresh ? null : Data.peek(year);
  if (cached) render(cached); else setView(LOADER);
  Data.load(year).then(fresh => {
    if (my !== _route) return;
    if (cached && sameData(cached, fresh)) return;
    render(fresh);
  }).catch(err => {
    if (my !== _route) return;
    console.error(err);
    if (cached) { UI.toast('Offline — showing saved data'); return; }
    setView(`<div class="empty-state">
      <div class="empty-state__icon">📡</div>
      <div class="empty-state__title">Couldn't load the league</div>
      <div class="empty-state__desc">Check your connection and try again.</div>
      <button class="btn btn-primary" onclick="location.reload()">Retry</button>
    </div>`);
  });
}

/** Re-run the current page (after a write, or when the tab comes back). */
function refreshView() { Router._resolve(); }

/* ============================================================
   Shared data
   ============================================================ */
function sortByJoin(list) {
  return list.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
}

/** Stable colour per participant: join order, so it never follows rank. */
function colorMap(participants) {
  const m = new Map();
  sortByJoin([...participants]).forEach((p, i) => m.set(p.id, SERIES_COLORS[i % SERIES_COLORS.length]));
  return id => m.get(id) || SERIES_COLORS[0];
}

/** Competitions that count towards "x of y" — canceled ones and the bonus don't. */
function competitionCounts(events) {
  const comps = events.filter(e => e.type !== 'season' && e.status !== 'canceled');
  return { done: comps.filter(e => e.completed).length, total: comps.length };
}

function surferLine(s) {
  return `<div class="mini-rank">${UI.rankBadge(s.rank)}<span class="surfer">${UI.flag(s.country)}${UI.esc(s.name)}</span></div>`;
}

/* ============================================================
   Picks open — per-event seasons
   ============================================================ */
function pickedCount(data, ev) {
  const mine = data.picks[ev.id] || {};
  return data.participants.filter(p => mine[p.id]).length;
}

function picksOpenCard(data) {
  if (!isPerEvent(data)) return '';
  const open = Picks.openEvents(data.events).slice(0, 2);
  if (open.length === 0) return '';
  const now = Date.now();
  const items = open.map(ev => {
    const close = Picks.closesAt(ev, data.events);
    const mine = data.picks[ev.id] || {};
    const chips = data.participants.map(p => {
      const has = !!mine[p.id];
      return `<a class="chip${has ? ' chip--done' : ''}" href="#/picks/${UI.esc(p.id)}/${UI.esc(ev.id)}">${has ? '✓ ' : ''}${UI.esc(p.name)}</a>`;
    }).join('');
    return `
      <div class="open-ev">
        <div class="open-ev__head">
          <span class="open-ev__name">${ev.type === 'season' ? '🏆 ' : ''}${UI.esc(evTitle(ev))}</span>
          <span class="open-ev__close">${close ? `Closes ${fmtClose(close)} · <strong>${UI.fmtDuration(close - now)}</strong> left` : 'Closing time TBA'}</span>
        </div>
        <div class="chips">${chips || '<span class="text-dim small">No participants yet</span>'}</div>
        <div class="open-ev__count">${pickedCount(data, ev)} of ${data.participants.length} picked · tap a name to make or change picks</div>
        <div class="open-ev__tools">
          ${close ? `<a class="btn btn-secondary btn-sm" href="${UI.esc(googleCalendarUrl(ev, close))}" target="_blank" rel="noopener">📅 Add to Google Calendar</a>` : ''}
        </div>
      </div>`;
  }).join('');
  return `
    <div class="card section-gap picks-open">
      <div class="card-head"><h2>Picks are open</h2><a href="#/rules" class="text-dim small">How it works →</a></div>
      <div class="open-ev-list">${items}</div>
    </div>`;
}

const siteUrl = () => location.origin + location.pathname;

/** A Google Calendar "new event" link for a picks deadline: the hour before it closes. */
function googleCalendarUrl(ev, close) {
  const z = ms => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: `🏄 Picks close: ${evTitle(ev)}`,
    dates: `${z(close - 60 * 60 * 1000)}/${z(close)}`,
    details: `Make or change your Fantasy Surf League picks before ${fmtClose(close)}:\n${siteUrl()}`
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}

/* ---------- Install as an app (PWA) ---------- */
let _installPrompt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); _installPrompt = e; if (location.hash === '' || location.hash === '#/') refreshView(); });
window.addEventListener('appinstalled', () => { _installPrompt = null; UI.toast('📲 Installed — find Surf League on your home screen'); });

const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installDismissed = () => { try { return !!localStorage.getItem('sfl:install-dismissed'); } catch { return true; } };

/** On a phone, outside the installed app: how to put it on the home screen. */
function installCard() {
  if (isStandalone() || installDismissed()) return '';
  const how = _installPrompt
    ? `<button type="button" class="btn btn-primary btn-sm" data-install>📲 Install</button>`
    : isIOS() ? `<span class="install-card__how">Tap <strong>Share</strong>, then <strong>Add to Home Screen</strong></span>` : '';
  if (!how) return '';
  return `
    <div class="install-card section-gap">
      <img src="icons/icon-192.png" alt="" class="install-card__icon" width="44" height="44" />
      <div class="install-card__text">
        <strong>Get the app</strong>
        <span class="text-dim small">Surf League on your home screen, full screen, one tap away.</span>
        ${how}
      </div>
      <button type="button" class="install-card__close" data-install-dismiss aria-label="Dismiss">×</button>
    </div>`;
}

/** "Hi Roei": this device's participant and their open picks, one tap away. */
function meCard(data) {
  if (!isPerEvent(data) || data.year !== CURRENT_SEASON) return '';
  const me = data.participants.find(p => p.id === Me.id());
  if (!me) return '';
  const now = Date.now();
  const rows = Picks.openEvents(data.events, now).slice(0, 2).map(ev => {
    const has = !!data.picks[ev.id]?.[me.id];
    const close = Picks.closesAt(ev, data.events);
    return `
      <a class="me-row" href="#/picks/${UI.esc(me.id)}/${UI.esc(ev.id)}">
        <span class="me-row__main">
          <span class="me-row__name">${ev.type === 'season' ? '🏆 ' : ''}${UI.esc(evTitle(ev))}</span>
          ${close ? `<span class="me-row__when">closes in ${UI.fmtDuration(close - now)}</span>` : ''}
        </span>
        <span class="pill ${has ? 'pill--green' : 'pill--yellow'}">${has ? '✓ Picked · change' : 'Pick now →'}</span>
      </a>`;
  }).join('');
  return `
    <div class="card section-gap me-card">
      <div class="card-head">
        <h2>👋 Hi ${UI.esc(me.name)}</h2>
        <button type="button" class="linklike small" data-not-me>Not ${UI.esc(me.name)}?</button>
      </div>
      ${rows || '<p class="text-dim small">No picks are open right now.</p>'}
      <a href="#/predictions/${UI.esc(me.id)}" class="card-link">All my picks →</a>
    </div>`;
}

/** Once an event's picks close: a way in to see everyone's (while it runs: the live board). */
function revealCard(data) {
  if (!isPerEvent(data)) return '';
  const ev = Picks.competitions(data.events).find(e => !e.completed && !Picks.isOpen(e, data.events));
  if (!ev) return '';
  if (Scoring.isLive(ev)) return liveCard(data, ev);
  const live = ev.status === 'live' || ev.status === 'on';
  return `
    <a class="card section-gap reveal-cta" href="#/reveal/${UI.esc(ev.id)}">
      <span class="reveal-cta__icon" aria-hidden="true">👀</span>
      <span class="reveal-cta__text"><strong>${live ? `${UI.esc(ev.name)} is on` : `Picks for ${UI.esc(ev.name)} are in`}</strong>
        <span class="text-dim small">See everyone's picks side by side${live ? ', with where each surfer stands' : ''}</span></span>
      <span class="leaderboard-row__chevron" aria-hidden="true">›</span>
    </a>`;
}

/** Before a season's first result: last season's champion, one tap from its final. */
function hallOfFame(data) {
  if (data.events.some(e => e.completed)) return '';
  const prev = SEASONS[data.year - 1];
  if (!prev?.champion) return '';
  return `
    <div class="hof section-gap">
      <span class="hof__cup" aria-hidden="true">🏆</span>
      <div class="hof__text">
        <div class="hof__label">${prev.year} champion</div>
        <div class="hof__name">${UI.esc(prev.champion.name)} <span class="hof__pts">${prev.champion.points} pts</span></div>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" data-season="${prev.year}">See the ${prev.year} final</button>
    </div>`;
}

/** "90d 3h" with the units set small, for the dashboard band. */
function heroDuration(ms) {
  const unit = u => `<span class="hero-next__unit">${u}</span>`;
  return UI.fmtDuration(ms).replace(/\s+/g, '').replace(/(\d+)([dhms])/g, (_, n, u) => `${n}${unit(u)}`);
}

function leaderRow(row) {
  return `
    <div class="dash-leader-row">
      ${UI.rankBadge(row.displayRank)}
      <span class="dash-leader-row__name">${UI.esc(row.participant.name)}</span>
      ${row.hasPredictions
        ? `<span class="dash-leader-row__score">${row.total} pts</span>`
        : `<span class="pill pill--gray">No picks</span>`}
    </div>`;
}

/* ============================================================
   VIEW: DASHBOARD
   ============================================================ */
function viewDashboard() {
  showData(data => {
    const { men, women } = data.rankings;
    const { events, participants, year } = data;
    const seasonDone = Scoring.isSeasonComplete(events);
    const counts = competitionCounts(events);
    const hasEvents = events.some(e => e.completed);
    const leaderboard = hasEvents
      ? Scoring.buildCumulativeLeaderboard(participants, picksOfFor(data), events, hasPicksFor(data))
      : [];
    const summary = seasonDone ? Scoring.buildSeasonSummary(leaderboard, events) : null;

    const wslCard = (list, label) => `
      <div class="card">
        <h3 class="card-label">${seasonDone ? 'Final WSL ranking' : 'WSL ranking'} — ${label}</h3>
        ${list.slice(0, 3).map(surferLine).join('') || `<span class="text-dim">${hasEvents ? 'No data' : 'Starts after the first event'}</span>`}
        <a href="#/standings" class="card-link">Full standings →</a>
      </div>`;
    const wslCards = `<div class="grid-2">${wslCard(men.data, 'Men')}${wslCard(women.data, 'Women')}</div>`;

    if (summary) {
      setView(renderSeasonFinale(summary, leaderboard, counts, year) + wslCards);
      return;
    }

    let picksStat;
    if (isPerEvent(data)) {
      const next = Picks.openEvents(events)[0];
      picksStat = next
        ? { value: `${pickedCount(data, next)}<span class="stat-card__of">/${participants.length}</span>`, label: `Picked · ${next.type === 'season' ? 'Season' : UI.esc(shortEventName(next))}` }
        : { value: '—', label: 'Picks closed' };
    } else {
      picksStat = { value: participants.filter(p => data.predictions[p.id]).length, label: 'Picks submitted' };
    }

    const first = Picks.competitions(events)[0];
    const notStarted = `
      <div class="empty-state empty-state--compact">
        <div class="empty-state__icon">🌊</div>
        <div class="empty-state__title">Season hasn't started yet</div>
        <div class="empty-state__desc">${first ? `Scores appear after ${UI.esc(first.name)}${first.date ? ` (starts ${UI.fmtDate(first.date)})` : ''}.` : 'Scores appear once the first event is completed.'}</div>
      </div>`;

    // The next picks deadline, as big as the title: what everyone comes here for.
    const nextOpen = isPerEvent(data) && year === CURRENT_SEASON ? Picks.openEvents(events)[0] : null;
    const nextClose = nextOpen && Picks.closesAt(nextOpen, events);
    const hero = nextClose ? `
        <div class="hero-next">
          <span class="hero-next__label">Picks close for <strong>${nextOpen.type === 'season' ? 'the season' : UI.esc(shortEventName(nextOpen))}</strong> in</span>
          <span class="hero-next__time">${heroDuration(nextClose - Date.now())}</span>
        </div>` : '';

    // While an event runs, its live board is what everyone opens the app for.
    const liveFirst = isPerEvent(data) && Picks.competitions(events).some(e => Scoring.isLive(e) && !Picks.isOpen(e, events));
    setView(`
      <div class="page-header${hero ? ' page-header--hero' : ''}">
        <div>
          <h1>Fantasy Surf League ${year}</h1>
          <p>The WSL Championship Tour, called by friends. ${isPerEvent(data) ? 'Season picks for the world titles, plus fresh picks before every event.' : 'One set of picks for the whole season.'}</p>
        </div>${hero}
      </div>
      ${installCard()}
      ${hallOfFame(data)}
      ${liveFirst ? revealCard(data) : ''}
      ${meCard(data)}
      ${liveFirst ? '' : revealCard(data)}
      ${picksOpenCard(data)}
      <div class="card-grid">
        <div class="stat-card"><div class="stat-card__value">${participants.length}</div><div class="stat-card__label">Participants</div></div>
        <div class="stat-card"><div class="stat-card__value">${picksStat.value}</div><div class="stat-card__label">${picksStat.label}</div></div>
        <div class="stat-card"><div class="stat-card__value">${counts.done}<span class="stat-card__of">/${counts.total}</span></div><div class="stat-card__label">Events scored</div></div>
        <div class="stat-card"><div class="stat-card__value">${leaderboard[0]?.hasPredictions ? leaderboard[0].total : '—'}</div><div class="stat-card__label">Leading score</div></div>
      </div>
      <div class="card section-gap">
        <div class="card-head">
          <h2>Fantasy Leaderboard</h2>
          <a href="#/leaderboard" class="btn btn-secondary btn-sm">View all</a>
        </div>
        ${participants.length === 0
          ? `<div class="empty-state empty-state--compact">
              <div class="empty-state__icon">🏆</div>
              <div class="empty-state__title">No participants yet</div>
              <div class="empty-state__desc">Add participants and submit picks to see rankings.</div>
              <a href="#/participants" class="btn btn-primary">Add Participants</a>
             </div>`
          : hasEvents ? leaderboard.slice(0, 5).map(leaderRow).join('') : notStarted}
      </div>
      ${wslCards}
    `);
  });
}

function renderSeasonFinale(s, leaderboard, counts, year) {
  const champ = s.champion;
  const podiumOrder = [s.podium[1], s.podium[0], s.podium[2]].filter(Boolean);
  const podium = podiumOrder.map(row => {
    const place = row.displayRank;
    return `
      <div class="podium__step podium__step--${Math.min(place, 3)}">
        <div class="podium__name">${UI.esc(row.participant.name)}</div>
        <div class="podium__pts">${row.total} pts</div>
        <div class="podium__block"><span>${UI.ordinal(place)}</span></div>
      </div>`;
  }).join('');

  const names = list => list.map(p => UI.esc(p.name)).join(' & ');
  const wc = s.worldChamps || {};

  const facts = [
    s.bestEvent && {
      label: 'Best single event',
      value: `${s.bestEvent.points} pts`,
      detail: `${UI.esc(s.bestEvent.participant.name)} · ${UI.esc(s.bestEvent.event.name)}`
    },
    s.mostWins.count > 0 && {
      label: 'Most event wins',
      value: `${s.mostWins.count} of ${s.mostWins.of}`,
      detail: names(s.mostWins.participants)
    },
    s.bonusWinner && {
      label: 'Season bonus — top score',
      value: `${s.bonusWinner.points} pts`,
      detail: UI.esc(s.bonusWinner.participant.name)
    },
    (wc.men || wc.women) && {
      label: 'WSL world champions',
      value: '',
      detail: [wc.men, wc.women].filter(Boolean).map(x => `<span class="surfer">${UI.flag(x.country)}${UI.esc(x.name)}</span>`).join('')
    }
  ].filter(Boolean);

  const rest = leaderboard.slice(3).map(leaderRow).join('');

  return `
    <section class="finale">
      <div class="finale__eyebrow">Season complete · ${counts.done} events + World Rankings bonus</div>
      <h1 class="finale__title">🏆 ${UI.esc(champ.participant.name)}</h1>
      <p class="finale__sub">${year} Fantasy Surf League champion · <strong>${champ.total} pts</strong>${s.margin !== null ? ` · won by ${s.margin}` : ''}</p>
      <div class="podium">${podium}</div>
    </section>

    ${rest ? `<div class="card section-gap">
      <div class="card-head"><h2>Rest of the field</h2><a href="#/leaderboard" class="btn btn-secondary btn-sm">Full leaderboard</a></div>
      ${rest}
    </div>` : ''}

    <div class="section-title">Season in numbers</div>
    <div class="facts section-gap">
      ${facts.map(f => `
        <div class="fact">
          <div class="fact__label">${f.label}</div>
          ${f.value ? `<div class="fact__value">${f.value}</div>` : ''}
          <div class="fact__detail">${f.detail}</div>
        </div>`).join('')}
    </div>`;
}

/* ============================================================
   VIEW: PARTICIPANTS
   ============================================================ */
function viewParticipants() {
  showData(data => {
    const list = data.participants;
    const perEvent = isPerEvent(data);
    const next = perEvent ? Picks.openEvents(data.events)[0] : null;
    const nextLabel = next ? (next.type === 'season' ? 'Season picks' : shortEventName(next)) : '';

    const rows = list.map(p => {
      let statusPill, action;
      if (perEvent) {
        const has = next && data.picks[next.id]?.[p.id];
        statusPill = next
          ? has
            ? `<span class="pill pill--green">✓ ${UI.esc(nextLabel)}</span>`
            : `<span class="pill pill--yellow">Needs picks · ${UI.esc(nextLabel)}</span>`
          : '';
        action = '🎯 Picks';
      } else {
        const pred = data.predictions[p.id];
        const locked = Participants.isLocked(pred?.submittedAt);
        statusPill = !pred
          ? `<span class="pill pill--gray">No picks</span>`
          : locked ? `<span class="pill pill--green">Locked in</span>` : `<span class="pill pill--yellow">Editing</span>`;
        action = pred ? (locked ? '👁 View' : '✏️ Edit') : '+ Picks';
      }

      return `
        <div class="participant-row" id="prow-${UI.esc(p.id)}">
          <div class="participant-row__name">${UI.esc(p.name)}</div>
          <div class="participant-row__meta">${statusPill}${perEvent ? (p.hasPin
            ? ' <span class="pill pill--gray" title="This name is protected by a PIN">🔑</span>'
            : ' <span class="pill pill--yellow" title="Whoever sets a PIN first owns this name">No PIN yet</span>') : ''}</div>
          <div class="participant-row__actions">
            <a href="#/predictions/${UI.esc(p.id)}" class="btn btn-primary btn-sm">${action}</a>
          </div>
        </div>`;
    }).join('');

    setView(`
      <div class="page-header">
        <h1>Participants</h1>
        <p>${perEvent ? 'Everyone in the league and where their picks stand.' : 'Manage league members and their pick submissions.'}</p>
      </div>
      ${perEvent && list.some(p => !p.hasPin) ? `<p class="hint">🔑 Names marked <strong>No PIN yet</strong> aren't protected: open your name and tap <strong>Set my PIN</strong>, so nobody else can pick for you.</p>` : ''}
      ${list.length === 0
        ? `<div class="empty-state">
            <div class="empty-state__icon">👥</div>
            <div class="empty-state__title">No participants yet</div>
            <div class="empty-state__desc">The admin adds league members (Admin page).</div>
           </div>`
        : `<div id="participantList">${rows}</div>`}
    `);

  });
}

/* ============================================================
   PICKS — the shared top-5 / top-3 editor
   ============================================================ */
const _surferPools = new Map();
function loadSurferPool(year) {
  if (!_surferPools.has(year)) {
    const p = Promise.all([
      fetch(dataPath(year, 'surfers-men'), { cache: 'no-cache' }).then(r => r.json()),
      fetch(dataPath(year, 'surfers-women'), { cache: 'no-cache' }).then(r => r.json())
    ]).catch(e => { console.warn('Could not load surfer pool', e); _surferPools.delete(year); return [[], []]; });
    _surferPools.set(year, p);
  }
  return _surferPools.get(year);
}

/**
 * Renders a picks editor (or, when locked, a read-only view) into #app.
 * opts: { heading, back, banner(), hint, men, women, pools:[men, women], locked,
 *         chip(prefix, name, index) → html, saveNote, onSave(men, women), countdown, actions }
 */
function mountPicker(opts) {
  const menPicks = [...opts.men];
  const womenPicks = [...opts.women];
  const { locked } = opts;

  function slotsFor(prefix, picks) {
    return picks.map((name, i) => `
      <div class="slot ${name ? 'slot--filled' : ''}" data-slot="${i}" data-prefix="${prefix}">
        <span class="slot__rank">${UI.ordinal(i + 1)}</span>
        ${name
          ? `<span class="slot__name">${UI.esc(name)}</span>${locked && opts.chip ? opts.chip(prefix, name, i) : ''}
             ${!locked ? `<button class="slot__clear" data-slot="${i}" data-prefix="${prefix}" title="Clear" aria-label="Clear ${UI.esc(name)}">×</button>` : ''}`
          : `<span class="slot__empty">— pick surfer —</span>`}
      </div>`).join('');
  }

  function picker(pool, picks, prefix) {
    const title = prefix === 'men' ? '🏄 Men — Top 5' : '🏄‍♀️ Women — Top 3';
    if (locked) {
      return `
        <div class="picker-slots picker-slots--locked">
          <h3>${title}</h3>
          <div id="${prefix}-slots">${slotsFor(prefix, picks)}</div>
        </div>`;
    }
    const used = new Set(picks.filter(Boolean).map(n => n.toLowerCase()));
    const poolItems = pool.map(s => `
      <button type="button" class="pool-item ${used.has(s.name.toLowerCase()) ? 'pool-item--used' : ''}" data-name="${UI.esc(s.name)}" data-prefix="${prefix}" ${used.has(s.name.toLowerCase()) ? 'disabled' : ''}>
        <span class="surfer">${UI.flag(s.country)}${UI.esc(s.name)}</span>
        <span class="text-dim small">${UI.esc(s.country)}</span>
      </button>`).join('');
    return `
      <div class="picker-layout">
        <div class="picker-slots">
          <h3>${title}</h3>
          <div id="${prefix}-slots">${slotsFor(prefix, picks)}</div>
        </div>
        <div class="picker-pool">
          <h3>Surfer pool</h3>
          <input type="search" class="pool-search" data-prefix="${prefix}" placeholder="Search…" aria-label="Search ${prefix === 'men' ? 'men' : 'women'}" />
          <div class="pool-list" id="${prefix}-pool">${poolItems || '<p class="text-dim small">No surfers loaded</p>'}</div>
        </div>
      </div>`;
  }

  function render() {
    // Keep what was typed in the search boxes across re-renders.
    const q = {};
    document.querySelectorAll('.pool-search').forEach(i => { q[i.dataset.prefix] = i.value; });
    setView(`
      <div class="picks-top">
        <a href="${opts.back}" class="btn btn-secondary btn-sm">← Back</a>
        <h1 class="picks-top__title">${opts.heading}</h1>
      </div>
      ${opts.banner()}
      ${opts.hint ? `<p class="hint">${opts.hint}</p>` : ''}
      ${!locked && opts.actions ? `<div class="picks-actions">${opts.actions}</div>` : ''}
      ${picker(opts.pools[0], menPicks, 'men')}
      <div class="divider"></div>
      ${picker(opts.pools[1], womenPicks, 'women')}
      ${locked ? '' : `
        <div class="picks-save">
          <button class="btn btn-primary" id="btnSave">💾 Save picks</button>
          ${opts.onClear ? '<button type="button" class="btn btn-secondary" id="btnClearPicks">🗑 Clear my picks</button>' : ''}
          <span class="text-dim small">${opts.saveNote}</span>
        </div>`}
    `);
    if (locked) return;
    document.querySelectorAll('.pool-search').forEach(i => {
      if (q[i.dataset.prefix]) { i.value = q[i.dataset.prefix]; filter(i); }
      i.addEventListener('input', () => filter(i));
    });
    attach();
    if (opts.countdown) UI.startCountdown('lockCountdown', opts.countdown.ms(), opts.countdown.onExpire);
  }

  function filter(input) {
    const term = input.value.trim().toLowerCase();
    document.querySelectorAll(`#${input.dataset.prefix}-pool .pool-item`).forEach(el => {
      el.hidden = !!term && !el.dataset.name.toLowerCase().includes(term);
    });
  }

  function attach() {
    document.querySelectorAll('.pool-item:not(.pool-item--used)').forEach(item => {
      item.addEventListener('click', () => {
        const picks = item.dataset.prefix === 'men' ? menPicks : womenPicks;
        const emptyIdx = picks.findIndex(p => !p);
        if (emptyIdx === -1) { UI.toast('All slots filled — clear one first'); return; }
        picks[emptyIdx] = item.dataset.name;
        render();
      });
    });
    document.querySelectorAll('.slot__clear').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        (btn.dataset.prefix === 'men' ? menPicks : womenPicks)[parseInt(btn.dataset.slot)] = '';
        render();
      });
    });
    document.querySelectorAll('[data-fill]').forEach(btn => {
      btn.addEventListener('click', () => {
        const src = opts.fills?.[btn.dataset.fill];
        if (!src) return;
        src.men.forEach((n, i) => { if (i < menPicks.length) menPicks[i] = n || ''; });
        src.women.forEach((n, i) => { if (i < womenPicks.length) womenPicks[i] = n || ''; });
        render();
        UI.toast('Copied — change anything, then save');
      });
    });
    document.getElementById('btnClearPicks')?.addEventListener('click', () => {
      UI.confirm('Clear your picks?', 'Your saved picks for this one are removed, as if you had not picked yet. You can pick again until the deadline.', async () => {
        try {
          await opts.onClear();
          UI.toast('🗑 Picks cleared');
        } catch (e) {
          UI.toast('❌ ' + e.message);
        }
        refreshView();
      }, { confirmLabel: 'Clear picks' });
    });
    document.getElementById('btnSave')?.addEventListener('click', async () => {
      if (menPicks.filter(Boolean).length < 5)  { UI.toast('Please fill all 5 men\'s picks');   return; }
      if (womenPicks.filter(Boolean).length < 3) { UI.toast('Please fill all 3 women\'s picks'); return; }
      const btn = document.getElementById('btnSave');
      btn.disabled = true;
      try {
        await opts.onSave([...menPicks], [...womenPicks]);
        UI.toast('✅ Picks saved!');
      } catch (e) {
        UI.toast('❌ ' + e.message);
      }
      refreshView();
    });
  }

  render();
}

const rankIn = (list, name) =>
  (list || []).find(s => s.name.trim().toLowerCase() === String(name || '').trim().toLowerCase())?.rank || null;

/** Chip for a locked pick: its points once scored, else where the surfer stands now. */
function pickChip(score, liveList, topN) {
  return (prefix, name, i) => {
    if (score) {
      const p = score[prefix][i];
      const cls = Scoring.classify(p.points, p.maxPoints);
      return `<span class="pill ${cls === 'full' ? 'pill--green' : cls === 'partial' ? 'pill--yellow' : 'pill--gray'}">${p.actualRank ? `#${p.actualRank} · ` : ''}${p.points} pts</span>`;
    }
    const rank = rankIn(liveList?.[prefix], name);
    if (!rank) return liveList ? `<span class="pill pill--gray">—</span>` : '';
    const n = topN[prefix];
    return `<span class="pill ${rank === i + 1 ? 'pill--green' : rank <= n ? 'pill--yellow' : 'pill--gray'}" title="Where they stand now">#${rank}</span>`;
  };
}

/* ============================================================
   VIEW: PICKS — a participant's page
   ============================================================ */
function viewPredictions(id) {
  const year = selectedSeason();
  const pool = SEASONS[year]?.format === 'per-event' ? null : loadSurferPool(year);   // in parallel with the league data
  const perEvent = SEASONS[year]?.format === 'per-event';
  showData(async data => {
    if (isPerEvent(data)) renderPicksHub(id, data);
    else renderClassicPicks(id, data, await pool);
  }, { fresh: !perEvent });
}

function notFound(msg, back = '#/participants') {
  setView(`<div class="empty-state"><div class="empty-state__title">${msg}</div><a href="${back}" class="btn btn-primary">Back</a></div>`);
}

/** 'classic' (2026): one set of picks for the season, editable for an hour after the first save. */
function renderClassicPicks(id, data, pools) {
  const participant = data.participants.find(p => p.id === id);
  if (!participant) { notFound('Participant not found'); return; }

  const existing = data.predictions[id] || null;
  const locked = Participants.isLocked(existing?.submittedAt);
  const ms = () => Participants.msUntilLock(existing?.submittedAt);
  const ranks = { men: data.rankings.men.data, women: data.rankings.women.data };

  mountPicker({
    heading: `${UI.esc(participant.name)}'s picks`,
    back: '#/participants',
    banner: () => !existing
      ? `<div class="lock-banner lock-banner--open"><span>🟢 Submit your picks. You'll have 1 hour to make changes.</span></div>`
      : locked
        ? `<div class="lock-banner lock-banner--locked"><span>🔒 Picks are locked. No more edits allowed.</span></div>`
        : `<div class="lock-banner lock-banner--editing"><span>⏳ Picks editable for <strong id="lockCountdown">…</strong> more</span></div>`,
    hint: locked ? 'Next to each pick: its place in the WSL ranking. Green = exactly where you put it · amber = inside the top 5 (men) / top 3 (women) · grey = outside.' : '',
    men: existing ? existing.men : ['', '', '', '', ''],
    women: existing ? existing.women : ['', '', ''],
    pools,
    locked,
    chip: pickChip(null, ranks, { men: 5, women: 3 }),
    saveNote: existing ? 'Updates lock after the 1-hour window.' : 'Saving starts your 1-hour edit window.',
    onSave: (men, women) => Participants.savePredictions(id, men, women),
    countdown: existing && ms() > 0 ? { ms, onExpire: () => { UI.toast('Picks are now locked!'); refreshView(); } } : null
  });
}

/** 'per-event': every event of the season with this participant's state in it. */
function renderPicksHub(id, data) {
  const participant = data.participants.find(p => p.id === id);
  if (!participant) { notFound('Participant not found'); return; }
  const { events } = data;
  const picksOf = picksOfFor(data);
  const bonus = events.find(e => e.type === 'season');
  const list = [bonus, ...events.filter(e => e.type !== 'season')].filter(Boolean);
  const now = Date.now();
  const soonest = new Set(Picks.openEvents(events, now).slice(0, 2).map(e => e.id));

  const rows = list.map(ev => {
    const doc = data.picks[ev.id]?.[id];
    const open = Picks.isOpen(ev, events);
    const close = Picks.closesAt(ev, events);
    let state;
    if (ev.status === 'canceled') {
      state = `<span class="pill pill--gray">Canceled</span>`;
    } else if (ev.completed) {
      const used = picksOf(id, ev);
      const sc = Scoring.scoreParticipantForEvent(used, ev);
      state = used
        ? `<strong class="hub-row__pts">${sc.total} pts</strong>${used.carriedFrom ? `<span class="text-dim small">carried from ${UI.esc(shortEventName(used.carriedFrom))}</span>` : ''}`
        : `<span class="pill pill--gray">No picks</span>`;
    } else if (open) {
      state = `${doc ? `<span class="pill pill--green">✓ Picked</span>` : `<span class="pill ${soonest.has(ev.id) ? 'pill--yellow' : 'pill--gray'}">Not picked</span>`}
               ${close ? `<span class="text-dim small">closes in ${UI.fmtDuration(close - now)}</span>` : ''}`;
    } else {
      const used = picksOf(id, ev);
      state = used
        ? used.carriedFrom
          ? `<span class="pill pill--gray">Carried from ${UI.esc(shortEventName(used.carriedFrom))}</span>`
          : `<span class="pill pill--blue">🔒 Locked in</span>`
        : `<span class="pill pill--gray">Missed</span>`;
    }
    const when = ev.type === 'season' ? 'Scored when the season ends' : UI.fmtDate(ev.date);
    return `
      <a class="hub-row${ev.status === 'canceled' ? ' hub-row--canceled' : ''}${ev.type === 'season' ? ' hub-row--bonus' : ''}" href="#/picks/${UI.esc(id)}/${UI.esc(ev.id)}">
        <span class="hub-row__main">
          <span class="hub-row__name">${ev.type === 'season' ? '🏆 ' : ''}${UI.esc(evTitle(ev))}</span>
          <span class="hub-row__date">${when}</span>
        </span>
        <span class="hub-row__state">${state}</span>
        <span class="leaderboard-row__chevron" aria-hidden="true">›</span>
      </a>`;
  }).join('');

  setView(`
    <div class="picks-top">
      <a href="#/participants" class="btn btn-secondary btn-sm">← Back</a>
      <h1 class="picks-top__title">${UI.esc(participant.name)}'s picks · ${data.year}</h1>
    </div>
    <p class="hint">Season picks are scored once, against the final world rankings. Every event gets its own picks, which close 12 hours before the event window opens and stay hidden from the others until then.${data.season.carryOver ? ' Miss one and your previous picks count.' : ''}</p>
    ${isPerEvent(data) && data.year === CURRENT_SEASON ? '<div class="hub-pin" id="hubPin"></div>' : ''}
    <div class="hub">${rows}</div>
  `);
  if (isPerEvent(data) && data.year === CURRENT_SEASON) mountHubPin(participant);
}

/** Under a participant's picks: their PIN — set it, enter it, change it. */
async function mountHubPin(participant) {
  const my = _route;
  const host = () => document.getElementById('hubPin');
  const name = UI.esc(participant.name);
  const unlock = async () => {
    try { if (await Pins.unlock(participant)) { Data.invalidate(); refreshView(); } } catch (e) { UI.toast('❌ ' + e.message); }
  };
  if (!participant.hasPin) {
    host().innerHTML = `
      <div class="hub-pin__text"><strong>🔓 ${name} has no PIN yet.</strong> Until one is set, anyone can pick under this name.</div>
      <button type="button" class="btn btn-primary btn-sm" id="pinAct">🔑 Set my PIN</button>`;
    document.getElementById('pinAct').addEventListener('click', unlock);
    return;
  }
  const showSignedIn = () => {
    host().innerHTML = `
      <div class="hub-pin__text"><strong>🔑 You're signed in as ${name} on this device.</strong> Your picks are visible to you; to everyone else only after they close.</div>
      <span class="hub-pin__actions">
        <button type="button" class="btn btn-secondary btn-sm" id="pinChange">Change PIN</button>
        <button type="button" class="btn btn-secondary btn-sm" id="pinOut">Sign out</button>
      </span>`;
    document.getElementById('pinChange').addEventListener('click', () => Pins.change(participant).catch(e => UI.toast('❌ ' + e.message)));
    document.getElementById('pinOut').addEventListener('click', async () => { await Me.clear(); UI.toast('Signed out'); refreshView(); });
  };
  const showOther = () => {
    host().innerHTML = `
      <div class="hub-pin__text"><strong>🔑 ${name}'s picks are protected by a PIN.</strong></div>
      <button type="button" class="btn btn-secondary btn-sm" id="pinAct">It's me — enter PIN</button>`;
    document.getElementById('pinAct').addEventListener('click', unlock);
  };
  // Only this device's own participant is worth asking Firebase about (a big
  // download): show the likely state at once, then confirm in the background.
  if (Me.id() !== participant.id) { showOther(); return; }
  showSignedIn();
  let mine = true;
  try { mine = await Pins.isSignedInAs(participant); } catch { /* offline: keep the hint */ }
  if (my !== _route || !host()) return;
  if (!mine) showOther();
}

function viewEventPicks(id, eid) {
  const year = selectedSeason();
  const pool = loadSurferPool(year);
  showData(async data => renderEventPicks(id, eid, data, await pool), { fresh: true });
}

async function renderEventPicks(id, eid, data, pools) {
  if (!isPerEvent(data)) { Router.navigate('/predictions/' + id); return; }
  const participant = data.participants.find(p => p.id === id);
  const ev = data.events.find(e => e.id === eid);
  if (!participant || !ev) { notFound('Not found', `#/predictions/${UI.esc(id)}`); return; }

  const { events } = data;
  let doc = data.picks[eid]?.[id] || null;
  const open = Picks.isOpen(ev, events);
  const close = Picks.closesAt(ev, events);
  const used = open ? null : Picks.resolver(data)(id, ev);
  const isSeason = ev.type === 'season';

  // Quick fills: this participant's latest earlier picks, and their season picks.
  const fills = {};
  const actions = [];
  if (!isSeason) {
    const earlier = Picks.competitions(events).filter(e => (e.order || 0) < (ev.order || 0)).reverse();
    const last = earlier.map(e => ({ e, d: data.picks[e.id]?.[id] })).find(x => x.d);
    if (last && Array.isArray(last.d.men)) { fills.last = last.d; actions.push(`<button type="button" class="btn btn-secondary btn-sm" data-fill="last">↺ Copy my ${UI.esc(shortEventName(last.e))} picks</button>`); }
    const s = events.find(e => e.type === 'season');
    const sd = s && data.picks[s.id]?.[id];
    if (sd && Array.isArray(sd.men)) { fills.season = sd; actions.push(`<button type="button" class="btn btn-secondary btn-sm" data-fill="season">↺ Copy my season picks</button>`); }
  }

  // While picks are open they're private: the database shows them only to
  // their owner, signed in with the PIN on this device.
  if (open && Me.id() === id) {
    const my = _route;
    let mine = false;
    try {
      if (await Pins.isSignedInAs(participant)) {
        mine = true;
        doc = await Participants.ownEventPicks(data.year, eid, id);
      }
    } catch (e) { console.warn('Own picks:', e); }
    if (my !== _route) return;
    if (mine) doc = doc && Array.isArray(doc.men) ? doc : null;
  }
  if (open && doc && !Array.isArray(doc.men)) {
    setView(`
      <div class="picks-top">
        <a href="#/predictions/${UI.esc(id)}" class="btn btn-secondary btn-sm">← Back</a>
        <h1 class="picks-top__title">${UI.esc(participant.name)} · ${isSeason ? '🏆 Season picks' : UI.esc(ev.name)}</h1>
      </div>
      <div class="lock-banner lock-banner--editing"><span>✓ ${UI.esc(participant.name)} has picked. Everyone's picks stay hidden until ${close ? `<strong>${fmtClose(close)}</strong>` : 'the event starts'}.</span></div>
      <div class="hidden-picks">
        <div class="hidden-picks__icon" aria-hidden="true">🙈</div>
        <button type="button" class="btn btn-primary" id="btnItsMe">🔑 It's me — show and change</button>
      </div>`);
    document.getElementById('btnItsMe')?.addEventListener('click', async () => {
      try { if (await Pins.unlock(participant)) refreshView(); } catch (e) { UI.toast('❌ ' + e.message); }
    });
    return;
  }

  if (open) (window.requestIdleCallback || setTimeout)(() => { import('./firebase.js').catch(() => {}); });

  const shown = open ? doc : used;
  const score = ev.completed && used ? Scoring.scoreParticipantForEvent(used, ev) : null;
  // While an event runs, its partial placings; for the season, the live ranking.
  const live = isSeason
    ? { men: data.rankings.men.data, women: data.rankings.women.data }
    : (ev.men?.length || ev.women?.length) ? { men: ev.men, women: ev.women } : null;

  const what = isSeason ? 'the final world ranking' : `the results of ${UI.esc(ev.name)}`;
  const banner = () => {
    if (open) {
      const when = close ? ` until <strong>${fmtClose(close)}</strong> (<span id="lockCountdown">…</span> left)` : '';
      return doc
        ? `<div class="lock-banner lock-banner--editing"><span>✏️ Saved. You can still change these${when}.</span></div>`
        : `<div class="lock-banner lock-banner--open"><span>🟢 Predict ${what}: men's top 5 and women's top 3. Open${when}.</span></div>`;
    }
    if (!used) return `<div class="lock-banner lock-banner--locked"><span>🔒 Picks are closed — none were made for this one.</span></div>`;
    if (used.carriedFrom) return `<div class="lock-banner lock-banner--locked"><span>🔒 Picks are closed. None were made for this event, so the ${UI.esc(evTitle(used.carriedFrom))} picks count.</span></div>`;
    return `<div class="lock-banner lock-banner--locked"><span>🔒 Picks are locked in.</span></div>`;
  };

  mountPicker({
    heading: `${UI.esc(participant.name)} · ${isSeason ? '🏆 Season picks' : UI.esc(ev.name)}`,
    back: `#/predictions/${UI.esc(id)}`,
    banner,
    hint: !open && (score || live)
      ? score ? 'Next to each pick: where the surfer finished and the points it earned.' : 'Next to each pick: where the surfer stands right now.'
      : isSeason && open ? 'Scored once, after the last event, against the final WSL world rankings — exact spots are worth up to 40 points.' : '',
    men: shown ? shown.men : ['', '', '', '', ''],
    women: shown ? shown.women : ['', '', ''],
    pools,
    locked: !open,
    chip: pickChip(score, live, { men: isSeason ? 5 : 8, women: isSeason ? 3 : 4 }),
    actions: actions.join(''),
    fills,
    saveNote: (close ? `You can change your picks until ${fmtClose(close)}.` : 'You can change your picks until the event starts.') + ' 🔑 Saving asks for your PIN.',
    onSave: async (men, women) => {
      if (!(await Pins.unlock(participant))) throw new Error('Not saved — your PIN is needed');
      // Check the deadline against fresh data, not the page as it was drawn.
      const fresh = await Data.load(data.year, { force: true });
      const now = fresh.events.find(e => e.id === eid);
      if (!now || !Picks.isOpen(now, fresh.events)) throw new Error('Picks for this event have closed');
      await Participants.saveEventPicks(data.year, eid, id, men, women);
    },
    onClear: open && doc ? async () => {
      if (!(await Pins.unlock(participant))) throw new Error('Not cleared — your PIN is needed');
      await Participants.clearEventPicks(data.year, eid, id);
    } : null,
    countdown: open && close ? { ms: () => close - Date.now(), onExpire: () => { UI.toast('Picks are now closed'); refreshView(); } } : null
  });
}

/* ============================================================
   VIEW: REVEAL — everyone's picks for one event, once they close
   ============================================================ */
function viewReveal(eid) { showData(data => renderReveal(eid, data)); }

function renderReveal(eid, data) {
  const ev = data.events.find(e => e.id === eid);
  if (!ev || !isPerEvent(data)) { notFound('Not found', '#/events'); return; }
  const isSeason = ev.type === 'season';
  const close = Picks.closesAt(ev, data.events);
  const head = `
    <div class="picks-top">
      <a href="#/events" class="btn btn-secondary btn-sm">← Events</a>
      <h1 class="picks-top__title">👀 ${UI.esc(evTitle(ev))}</h1>
    </div>`;

  if (Picks.isOpen(ev, data.events)) {
    setView(head + `
      <div class="lock-banner lock-banner--open"><span>🙈 Everyone's picks stay hidden until ${close ? `<strong>${fmtClose(close)}</strong>` : 'the event starts'}. ${pickedCount(data, ev)} of ${data.participants.length} have picked so far.</span></div>`);
    return;
  }

  if (Scoring.isLive(ev)) {
    renderLive(ev, data, head.replace('👀 ', '<span class="pill pill--live">Live</span> '));
    return;
  }

  const resolve = Picks.resolver(data);
  const live = isSeason
    ? { men: data.rankings.men.data, women: data.rankings.women.data }
    : (ev.men?.length || ev.women?.length) ? { men: ev.men, women: ev.women } : null;
  const rows = data.participants.map(p => {
    const used = resolve(p.id, ev);
    return { p, used, score: ev.completed && used ? Scoring.scoreParticipantForEvent(used, ev) : null };
  });
  // Scored: best first. Before that: whoever has picks first, in join order.
  if (ev.completed) rows.sort((a, b) => (b.score?.total ?? -1) - (a.score?.total ?? -1) || a.p.name.localeCompare(b.p.name));
  else rows.sort((a, b) => !!b.used - !!a.used);

  const list = (row, prefix) => {
    const chip = pickChip(row.score, live, { men: isSeason ? 5 : 8, women: isSeason ? 3 : 4 });
    return `<ol class="reveal-list">${row.used[prefix].map((name, i) => `
      <li><span class="reveal-list__rank">${UI.ordinal(i + 1)}</span><span class="reveal-list__name">${UI.esc(name || '—')}</span>${name ? chip(prefix, name, i) : ''}</li>`).join('')}</ol>`;
  };
  const cards = rows.map(row => `
    <div class="card reveal-card">
      <div class="reveal-card__head">
        <a class="reveal-card__name" href="#/picks/${UI.esc(row.p.id)}/${UI.esc(ev.id)}">${UI.esc(row.p.name)}</a>
        ${row.score ? `<strong class="reveal-card__pts">${row.score.total} pts</strong>` : ''}
      </div>
      ${!row.used
        ? '<p class="text-dim small">No picks</p>'
        : `${row.used.carriedFrom ? `<div class="ev-section__carried">↺ carried from ${UI.esc(shortEventName(row.used.carriedFrom))}</div>` : ''}
           <div class="reveal-card__label">🏄 Men</div>${list(row, 'men')}
           <div class="reveal-card__label">🏄‍♀️ Women</div>${list(row, 'women')}`}
    </div>`).join('');

  const hint = ev.completed
    ? 'Next to each pick: where the surfer finished and the points it earned.'
    : live ? `Next to each pick: where the surfer stands ${isSeason ? 'in the world ranking' : 'in the event'} right now.` : 'Points appear once the results are in.';
  const wpw = isSeason ? '' : whoPickedWho(ev, rows.filter(r => r.used), data.participants);
  setView(head + `<p class="hint">${hint}</p><div class="reveal-grid">${cards}</div>${wpw ? `<div class="section-gap"></div>${wpw}` : ''}`);
}

/* ============================================================
   LIVE — an event that is running
   ============================================================ */

/** Everyone with picks for `ev`: what's certain, what's still possible, and the season with it. */
function liveRows(data, ev) {
  const resolve = Picks.resolver(data);
  const season = Scoring.buildCumulativeLeaderboard(data.participants, resolve, data.events, hasPicksFor(data));
  const seasonOf = new Map(season.map(r => [r.participant.id, r.total]));
  const rows = data.participants
    .map(p => {
      const used = resolve(p.id, ev);
      return { p, used, live: used ? Scoring.liveEventScore(used, ev) : null, season: seasonOf.get(p.id) || 0 };
    })
    .filter(r => r.live);
  rows.sort((a, b) => b.live.min - a.live.min || b.live.max - a.live.max || a.p.name.localeCompare(b.p.name));
  rows.forEach((r, i) => { r.rank = i > 0 && r.live.min === rows[i - 1].live.min ? rows[i - 1].rank : i + 1; });
  return rows;
}

/** One dot per pick: men first, then women. Filled = still in. */
function liveDots(live) {
  return `<span class="live-dots" aria-hidden="true">${[...live.men, ...live.women]
    .map((p, i) => `${i === live.men.length ? '<span class="live-dots__gap"></span>' : ''}<span class="live-dot live-dot--${p.state}"></span>`).join('')}</span>`;
}

function liveRow(row, ev) {
  const mine = row.p.id === Me.id();
  const { min, max, alive, total } = row.live;
  return `
    <a class="live-row${mine ? ' live-row--me' : ''}" href="#/picks/${UI.esc(row.p.id)}/${UI.esc(ev.id)}">
      ${UI.rankBadge(row.rank)}
      <span class="live-row__who">
        <span class="live-row__name">${UI.esc(row.p.name)}${mine ? ' <span class="live-row__you">you</span>' : ''}</span>
        <span class="live-row__sub">${liveDots(row.live)}<span>${alive ? `${alive} of ${total} still in` : 'All out'}</span></span>
      </span>
      <span class="live-row__pts">
        <strong>${min}<small>pts</small></strong>
        <span>${max > min ? `up to ${max}` : 'final'}</span>
      </span>
    </a>`;
}

function liveCard(data, ev) {
  const rows = liveRows(data, ev);
  return `
    <section class="card section-gap live-card">
      <div class="live-card__head">
        <span class="pill pill--live">Live</span>
        <h2>${UI.esc(ev.name)}</h2>
      </div>
      ${rows.length ? rows.map(r => liveRow(r, ev)).join('') : '<p class="text-dim small">No one has picks for this event.</p>'}
      <a href="#/live/${UI.esc(ev.id)}" class="card-link">Follow it live: every pick, who's still in →</a>
    </section>`;
}

/**
 * Who picked who: every surfer someone picked, with the players who did
 * (and in which slot). Most-picked first; a surfer only one player has is
 * marked, since that pick alone can swing the event.
 */
function whoPickedWho(ev, entries, participants) {
  const colorOf = colorMap(participants);
  const key = n => String(n || '').trim().toLowerCase();
  const block = (prefix, label) => {
    const by = new Map();
    for (const { p, used } of entries) {
      (used?.[prefix] || []).forEach((name, i) => {
        if (!key(name)) return;
        if (!by.has(key(name))) by.set(key(name), { name, who: [] });
        const s = by.get(key(name));
        if (!s.who.some(w => w.p.id === p.id)) s.who.push({ p, slot: i + 1 });
      });
    }
    const results = ev[prefix] || [];
    const list = [...by.values()].sort((a, b) => b.who.length - a.who.length || a.name.localeCompare(b.name));
    const rows = list.map(s => {
      const rank = rankIn(results, s.name);
      const state = ev.completed
        ? (rank ? `<span class="pill pill--gray">${UI.ordinal(rank)}</span>` : '')
        : Scoring.isLive(ev)
          ? (rank ? `<span class="pill pill--gray">Out · ${UI.ordinal(rank)}</span>` : '<span class="pill pill--green">In</span>')
          : '';
      const solo = s.who.length === 1 && entries.length > 1;
      return `
        <li class="wpw-row${!ev.completed && rank ? ' wpw-row--out' : ''}">
          <div class="wpw-row__top">
            <span class="wpw-row__name">${UI.esc(s.name)}</span>
            ${solo ? `<span class="wpw-row__solo">Only ${UI.esc(s.who[0].p.name)}</span>` : `<span class="wpw-row__count">${s.who.length} of ${entries.length}</span>`}
            ${state}
          </div>
          <div class="wpw-row__who">${s.who.map(w => `<span class="wpw-chip"><i style="background:${colorOf(w.p.id)}"></i>${UI.esc(w.p.name)}<small>${UI.ordinal(w.slot)}</small></span>`).join('')}</div>
        </li>`;
    }).join('');
    return `<div class="card wpw-col"><h3 class="card-label">${label}</h3><ol class="wpw-list">${rows || '<li class="text-dim small">No picks</li>'}</ol></div>`;
  };
  if (!entries.length) return '';
  return `
    <h2 class="live-heading">Who picked who</h2>
    <div class="grid-2 wpw">${block('men', '🏄 Men')}${block('women', '🏄‍♀️ Women')}</div>`;
}

/** Chip for a pick in a running event. */
function liveChip(pick) {
  if (pick.state === 'out') {
    return `<span class="pill ${pick.points ? 'pill--yellow' : 'pill--gray'} live-chip--out">Out · ${UI.ordinal(pick.actualRank)}${pick.points ? ` · ${pick.points} pts` : ''}</span>`;
  }
  if (pick.state === 'in') return `<span class="pill pill--green live-chip--in">In · up to ${pick.best}</span>`;
  return '';
}

// While a live page is open: fetch WSL's latest every couple of minutes.
const LIVE_REFRESH_MS = 2 * 60 * 1000;
let _liveTimer = null;
function stopLiveRefresh() { clearInterval(_liveTimer); _liveTimer = null; }
function startLiveRefresh() {
  stopLiveRefresh();
  const my = _route;
  _liveTimer = setInterval(() => {
    if (my !== _route) { stopLiveRefresh(); return; }
    if (document.visibilityState !== 'visible') return;
    const before = Data.peek(selectedSeason());
    Data.load(selectedSeason(), { force: true })
      .then(fresh => { if (my === _route && !sameData(before, fresh)) refreshView(); })
      .catch(() => {});
  }, LIVE_REFRESH_MS);
}

function renderLive(ev, data, head) {
  const rows = liveRows(data, ev);
  const board = rows.length
    ? rows.map(r => liveRow(r, ev)).join('')
    : '<p class="text-dim small">No one has picks for this event.</p>';

  const seasonRows = [...rows].sort((a, b) => (b.season + b.live.min) - (a.season + a.live.min) || a.p.name.localeCompare(b.p.name));
  const seasonList = seasonRows.map((r, i) => `
    <li><span class="live-season__rank">${i + 1}</span><span class="live-season__name">${UI.esc(r.p.name)}</span>
      <span class="live-season__pts">${r.season + r.live.min}${r.live.max > r.live.min ? `<small> / ${r.season + r.live.max}</small>` : ''}</span></li>`).join('');

  const pickList = (row, prefix) => `<ol class="reveal-list">${row.live[prefix].map((pick, i) => `
      <li class="live-pick live-pick--${pick.state}"><span class="reveal-list__rank">${UI.ordinal(i + 1)}</span><span class="reveal-list__name">${UI.esc(pick.name || '—')}</span>${liveChip(pick)}</li>`).join('')}</ol>`;
  const cards = rows.map(row => `
    <div class="card reveal-card">
      <div class="reveal-card__head">
        <a class="reveal-card__name" href="#/picks/${UI.esc(row.p.id)}/${UI.esc(ev.id)}">${UI.esc(row.p.name)}</a>
        <strong class="reveal-card__pts">${row.live.min}${row.live.max > row.live.min ? `<small class="text-dim"> / ${row.live.max}</small>` : ''}</strong>
      </div>
      ${row.used.carriedFrom ? `<div class="ev-section__carried">↺ carried from ${UI.esc(shortEventName(row.used.carriedFrom))}</div>` : ''}
      <div class="reveal-card__label">🏄 Men</div>${pickList(row, 'men')}
      <div class="reveal-card__label">🏄‍♀️ Women</div>${pickList(row, 'women')}
    </div>`).join('');

  const placed = (ev.men?.length || 0) + (ev.women?.length || 0);
  setView(head + `
    <div class="live-layout">
      <section class="card live-board">
        <div class="card-head card-head--pad"><h2>Event points</h2><span class="pill pill--live">Live</span></div>
        <div class="live-board__rows">${board}</div>
        <p class="live-note">${placed ? 'The big number is what each player is sure of already; "up to" is the most they can still reach.' : `Nobody has lost a heat yet${ev.status === 'standby' ? ' (it\'s a lay day)' : ''}, so every pick is still in.`}</p>
      </section>
      <section class="card live-season">
        <div class="card-head card-head--pad"><h2>Season, if it ends like this</h2></div>
        <ol class="live-season__list">${seasonList}</ol>
        <p class="live-note">Season points so far, plus what's certain from ${UI.esc(shortEventName(ev))}.</p>
      </section>
    </div>
    ${whoPickedWho(ev, rows, data.participants)}
    <h2 class="live-heading">Every pick</h2>
    <div class="reveal-grid">${cards}</div>
    <p class="hint">Results come from the WSL site every 30 minutes; this page refreshes itself.</p>`);
  startLiveRefresh();
}

/* ============================================================
   VIEW: STANDINGS
   ============================================================ */
function viewStandings() { showData(renderStandings); }

function renderStandings(data) {
  const { men, women } = data.rankings;
  const seasonDone = Scoring.isSeasonComplete(data.events);

  setView(`
    <div class="page-header">
      <h1>WSL Rankings ${data.year}</h1>
      <p>${seasonDone ? 'Final' : 'Current'} Championship Tour standings — these decide the Season Bonus${seasonDone ? '' : ' at the end of the year'}.</p>
    </div>
    ${men.source === 'override' || women.source === 'override'
      ? `<div class="notice">${UI.sourceBadge('override')} An admin override is active — these rankings were entered by hand.</div>` : ''}
    <div class="grid-2">
      <div>
        <div class="section-title">🏄 Men's CT</div>
        <div class="card card--flush">${UI.rankingsTable(men.data, 5)}</div>
      </div>
      <div>
        <div class="section-title">🏄‍♀️ Women's CT</div>
        <div class="card card--flush">${UI.rankingsTable(women.data, 3)}</div>
      </div>
    </div>
    <p class="hint">Highlighted rows are the places the Season Bonus scores against (men top 5, women top 3). Updated automatically from worldsurfleague.com.</p>
  `);
}

/* ============================================================
   VIEW: EVENTS
   ============================================================ */
function viewEvents() { showData(renderEvents); }

function renderEvents(data) {
  const { events, participants } = data;
  const picksOf = picksOfFor(data);
  const perEvent = isPerEvent(data);

  if (events.length === 0) {
    setView(`
      <div class="page-header"><h1>Events</h1><p>Season competition results</p></div>
      <div class="empty-state">
        <div class="empty-state__icon">🏆</div>
        <div class="empty-state__title">No events yet</div>
        <div class="empty-state__desc">The calendar appears here once WSL publishes it.</div>
      </div>`);
    return;
  }

  const counts = competitionCounts(events);
  const now = Date.now();

  const eventCards = events.map(event => {
    const typeBadge = UI.typeBadge(event);
    const statusBadge = UI.eventStatusBadge(event);
    // The bonus has no real date of its own — it's scored when the season ends.
    const dateStr = event.type === 'season' ? '' : UI.fmtDate(event.date);
    const live = event.status === 'live' || event.status === 'on';

    if (!event.completed) {
      let picksLine = '';
      if (perEvent && event.status !== 'canceled') {
        const close = Picks.closesAt(event, events);
        picksLine = Picks.isOpen(event, events, now)
          ? `<div class="event-card__picks">🎯 Picks close ${close ? `${fmtClose(close)} · ${UI.fmtDuration(close - now)} left` : 'when the event starts'} · <strong>${pickedCount(data, event)}/${participants.length}</strong> picked</div>`
          : Scoring.isLive(event)
            ? `<div class="event-card__picks"><a class="btn btn-primary btn-sm" href="#/live/${UI.esc(event.id)}">● Follow live</a> who's still in, points so far</div>`
            : `<div class="event-card__picks">🔒 Picks closed · <a href="#/reveal/${UI.esc(event.id)}">👀 See everyone's picks</a></div>`;
      }
      return `
        <div class="event-card event-card--pending${event.status === 'canceled' ? ' event-card--canceled' : ''}${live ? ' event-card--live' : ''}">
          <div class="event-card__head">
            <span class="event-card__name">${UI.esc(event.name)}</span>
            ${typeBadge} ${statusBadge}
            ${dateStr ? `<span class="event-card__date">${dateStr}</span>` : ''}
          </div>
          ${picksLine}
        </div>`;
    }

    const eventRows = participants.map(p => {
      const pred  = picksOf(p.id, event);
      const score = Scoring.scoreParticipantForEvent(pred, event);
      return { participant: p, score, hasPredictions: !!pred, carried: pred?.carriedFrom || null };
    });
    eventRows.sort((a, b) => b.score.total - a.score.total || a.participant.name.localeCompare(b.participant.name));

    let displayRank = 1;
    eventRows.forEach((row, i) => {
      if (i > 0 && eventRows[i].score.total < eventRows[i - 1].score.total) displayRank = i + 1;
      row.displayRank = displayRank;
    });

    const sum = list => list.reduce((s, p) => s + p.points, 0);
    const scoreRows = eventRows.map(row => `
      <button type="button" class="leaderboard-row leaderboard-row--flat" data-eid="${UI.esc(event.id)}" data-pid="${UI.esc(row.participant.id)}" aria-expanded="false" ${row.hasPredictions ? '' : 'disabled'}>
        <span class="leaderboard-row__rank">${UI.rankBadge(row.displayRank)}</span>
        <span class="leaderboard-row__name">${UI.esc(row.participant.name)}</span>
        ${row.hasPredictions
          ? `<span class="split">Men ${sum(row.score.men)} · Women ${sum(row.score.women)}${row.carried ? ` · <span title="No picks for this event — ${UI.esc(evTitle(row.carried))} picks counted">carried</span>` : ''}</span>`
          : `<span class="pill pill--gray">No picks</span>`}
        <span class="leaderboard-row__score">${row.hasPredictions ? row.score.total : '—'}</span>
        <span class="leaderboard-row__pts-label">pts</span>
        ${row.hasPredictions ? `<span class="leaderboard-row__chevron" aria-hidden="true">›</span>` : ''}
      </button>
      <div id="ebd-${UI.esc(event.id)}-${UI.esc(row.participant.id)}" hidden></div>
    `).join('');

    // WSL awards tied placings (1, 2, 3, 3, 5, 5, 5, 5, 9, …), so these cut-offs
    // are the scoring tiers rather than a fixed head count — men can show eight
    // names and women four. Scoring.js collapses the same tiers.
    const topMen = (event.men || []).filter(s => s.rank <= 5).sort((a, b) => a.rank - b.rank);
    const topWomen = (event.women || []).filter(s => s.rank <= 3).sort((a, b) => a.rank - b.rank);

    const podiumCol = (surfers, label) => surfers.length === 0 ? '' : `
      <div class="podium-col">
        <div class="card-label">${label}</div>
        ${surfers.map(surferLine).join('')}
      </div>`;

    const hasPodium = topMen.length || topWomen.length;
    const bodyId = `body-${UI.esc(event.id)}`;
    const top = eventRows.find(r => r.hasPredictions);
    return `
      <div class="event-card${event.type === 'season' ? ' event-card--bonus' : ''}">
        <button type="button" class="event-card__head event-card__head--toggle" data-body-toggle="${bodyId}" aria-expanded="false">
          <span class="event-card__name">${UI.esc(event.name)}</span>
          ${typeBadge} ${statusBadge}
          ${dateStr ? `<span class="event-card__date">${dateStr}</span>` : ''}
          ${top ? `<span class="event-card__top">Top: <strong>${UI.esc(eventRows.filter(r => r.hasPredictions && r.score.total === top.score.total).map(r => r.participant.name).join(' & '))}</strong> · ${top.score.total} pts</span>` : ''}
          <span class="chev" aria-hidden="true">⌄</span>
        </button>
        <div id="${bodyId}" hidden>
          ${perEvent ? `<a class="event-card__reveal" href="#/reveal/${UI.esc(event.id)}">👀 Everyone's picks side by side →</a>` : ''}
          ${hasPodium ? `
          <div class="podium-cols">
            ${podiumCol(topMen, event.type === 'season' ? '🏄 Men — Final top 5' : '🏄 Men — Top finishes')}
            ${podiumCol(topWomen, event.type === 'season' ? '🏄‍♀️ Women — Final top 3' : '🏄‍♀️ Women — Top finishes')}
          </div>` : ''}
          <div>${scoreRows}</div>
        </div>
      </div>`;
  }).join('');

  setView(`
    <div class="page-header">
      <h1>Events ${data.year}</h1>
      <p>${counts.done} of ${counts.total} competitions scored${Scoring.isSeasonComplete(events) ? ' · Season Bonus scored' : ''}. Open an event to see who scored what.</p>
    </div>
    <div class="events-list">${eventCards}</div>
  `);

  UI.bindToggles(document.getElementById('app'));

  document.querySelectorAll('[data-eid][data-pid]').forEach(rowEl => {
    rowEl.addEventListener('click', () => {
      const eid = rowEl.dataset.eid;
      const pid = rowEl.dataset.pid;
      const bdEl = document.getElementById(`ebd-${eid}-${pid}`);
      if (!bdEl) return;
      const isOpen = rowEl.classList.contains('open');
      rowEl.closest('.event-card').querySelectorAll('.leaderboard-row.open').forEach(r => {
        r.classList.remove('open');
        r.setAttribute('aria-expanded', 'false');
        const el = document.getElementById(`ebd-${r.dataset.eid}-${r.dataset.pid}`);
        if (el) el.hidden = true;
      });
      if (!isOpen) {
        rowEl.classList.add('open');
        rowEl.setAttribute('aria-expanded', 'true');
        bdEl.hidden = false;
        const event = events.find(e => e.id === eid);
        bdEl.innerHTML = UI.breakdownTable(Scoring.scoreParticipantForEvent(picksOf(pid, event), event));
      }
    });
  });
}

/* ============================================================
   VIEW: LEADERBOARD
   ============================================================ */
function viewLeaderboard() {
  showData(data => {
    const { events, participants } = data;
    const completedEvents = events.filter(e => e.completed);
    const seasonDone = Scoring.isSeasonComplete(events);

    if (completedEvents.length === 0) {
      setView(`
        <div class="page-header"><h1>Fantasy Leaderboard ${data.year}</h1></div>
        <div class="empty-state">
          <div class="empty-state__icon">🌊</div>
          <div class="empty-state__title">Season hasn't started yet</div>
          <div class="empty-state__desc">Scores appear once the first event is completed.</div>
          <a href="#/events" class="btn btn-primary">View Events</a>
        </div>`);
      return;
    }

    const leaderboard = Scoring.buildCumulativeLeaderboard(participants, picksOfFor(data), events, hasPicksFor(data));

    if (leaderboard.length === 0) {
      setView(`
        <div class="page-header"><h1>Fantasy Leaderboard ${data.year}</h1></div>
        <div class="empty-state">
          <div class="empty-state__icon">🏆</div>
          <div class="empty-state__title">No participants yet</div>
          <div class="empty-state__desc">Add participants and submit picks to see scores.</div>
          <a href="#/participants" class="btn btn-primary">Add Participants</a>
        </div>`);
      return;
    }

    const race = Scoring.buildSeasonRace(leaderboard);
    const colorOf = colorMap(participants);
    const n = race.events.length;

    // Rank movement over the last scored event (only meaningful mid-season).
    const moveOf = pid => {
      const s = race.series.find(x => x.participant.id === pid);
      if (!s || n < 2) return '';
      const d = s.ranks[n - 2] - s.ranks[n - 1];
      if (d > 0) return `<span class="move move--up" title="Up ${d} since ${UI.esc(race.events[n - 2].name)}">▲${d}</span>`;
      if (d < 0) return `<span class="move move--down" title="Down ${-d} since ${UI.esc(race.events[n - 2].name)}">▼${-d}</span>`;
      return '';
    };

    const rows = leaderboard.map(row => {
      const p = row.participant;
      return `
        <button type="button" class="leaderboard-row" data-id="${UI.esc(p.id)}" aria-expanded="false" ${row.hasPredictions ? '' : 'disabled'}>
          <span class="leaderboard-row__rank">${UI.rankBadge(row.displayRank)}</span>
          <span class="leaderboard-row__name">
            <span class="race__key" style="background:${colorOf(p.id)}"></span>${UI.esc(p.name)}
            ${row.displayRank === 1 && row.hasPredictions ? (seasonDone ? '<span class="pill pill--bonus">Champion</span>' : '👑') : ''}
            ${moveOf(p.id)}
          </span>
          ${row.hasPredictions ? '' : `<span class="pill pill--gray">No picks</span>`}
          <span class="leaderboard-row__score">${row.hasPredictions ? row.total : '—'}</span>
          <span class="leaderboard-row__pts-label">pts</span>
          ${row.hasPredictions ? `<span class="leaderboard-row__chevron" aria-hidden="true">›</span>` : ''}
        </button>
        <div id="breakdown-${UI.esc(p.id)}" hidden></div>`;
    }).join('');

    // Points by event — also the chart's table view.
    const best = race.events.map((_, i) => Math.max(...race.series.map(s => s.points[i])));
    const matrix = race.series.length === 0 ? '' : `
      <div class="card card--flush section-gap">
        <div class="card-head card-head--pad"><h2>Points by event</h2><span class="text-dim small">★ = top score of the event</span></div>
        <div class="table-wrap">
          <table class="matrix">
            <thead><tr>
              <th class="matrix__name">Participant</th>
              ${race.events.map(ev => `<th class="num" title="${UI.esc(ev.name)}">${UI.esc(shortEventName(ev))}</th>`).join('')}
              <th class="num matrix__total">Total</th>
            </tr></thead>
            <tbody>
              ${race.series.map(s => `
                <tr>
                  <th class="matrix__name" scope="row"><span class="race__key" style="background:${colorOf(s.participant.id)}"></span>${UI.esc(s.participant.name)}</th>
                  ${s.points.map((pt, i) => `<td class="num ${pt === best[i] && pt > 0 ? 'cell-best' : ''}">${pt}${pt === best[i] && pt > 0 ? '<span class="star">★</span>' : ''}</td>`).join('')}
                  <td class="num matrix__total">${s.cumulative[n - 1]}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>`;

    setView(`
      <div class="page-header">
        <h1>${seasonDone ? `Final Standings ${data.year}` : `Fantasy Leaderboard ${data.year}`}</h1>
        <p>${seasonDone ? 'Season complete — ' : ''}Cumulative score across ${completedEvents.length} scored event${completedEvents.length !== 1 ? 's' : ''}${seasonDone ? ' (including the World Rankings bonus)' : ''}</p>
      </div>
      <div class="lb-list section-gap">${rows}</div>
      <p class="hint">Tap a participant to see their points event by event.</p>
      ${n >= 2 ? `
        <div class="card section-gap">
          <div class="card-head"><h2>Season race</h2><span class="text-dim small">Cumulative points after each event</span></div>
          <div id="raceChart"></div>
        </div>` : ''}
      ${matrix}`);

    const chartHost = document.getElementById('raceChart');
    if (chartHost) renderSeasonRace(chartHost, race, colorOf);

    document.querySelectorAll('.leaderboard-row').forEach(rowEl => {
      rowEl.addEventListener('click', () => {
        const pid       = rowEl.dataset.id;
        const breakdown = document.getElementById('breakdown-' + pid);
        if (!breakdown) return;
        const isOpen = rowEl.classList.contains('open');
        document.querySelectorAll('.leaderboard-row.open').forEach(r => {
          r.classList.remove('open');
          r.setAttribute('aria-expanded', 'false');
          const bd = document.getElementById('breakdown-' + r.dataset.id);
          if (bd) bd.hidden = true;
        });
        if (isOpen) return;
        const lbRow = leaderboard.find(r => r.participant.id === pid);
        if (!lbRow?.hasPredictions) return;
        rowEl.classList.add('open');
        rowEl.setAttribute('aria-expanded', 'true');
        breakdown.hidden = false;
        breakdown.innerHTML = `<div class="breakdown">${UI.eventBreakdownSections(lbRow.eventScores)}</div>`;
        UI.bindToggles(breakdown);
      });
    });
  });
}

/* ============================================================
   VIEW: RULES — tables come straight from scoring.js, so they can't drift
   ============================================================ */
function scoreTable(matrix, rows) {
  const cols = matrix[0].length;
  const head = Array.from({ length: cols }, (_, i) =>
    i === 0 ? 'Exact' : `Off by ${i}${i === cols - 1 ? '+' : ''}`);
  return `
    <div class="table-wrap rules-table"><table class="score-table">
      <thead><tr><th>Predicted</th>${head.map(h => `<th class="num">${h}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(([label, idx]) => `
        <tr><td>${label}</td>${matrix[idx].map((v, i) => `<td class="num${i === 0 ? ' score-table__exact' : ''}${v === 0 ? ' score-table__zero' : ''}">${v}</td>`).join('')}</tr>`).join('')}
      </tbody>
    </table></div>`;
}

function tierTable(label, rows) {
  return `
    <div class="table-wrap rules-table"><table class="score-table">
      <thead><tr><th>${label}</th><th class="num">Scoring tier</th></tr></thead>
      <tbody>${rows.map(([a, b]) => `<tr><td>${a}</td><td class="num${b === 'outside' ? ' score-table__zero' : ' score-table__exact'}">${b}</td></tr>`).join('')}</tbody>
    </table></div>`;
}

function viewRules() {
  const year = selectedSeason();
  const cfg = SEASONS[year];
  const perEvent = cfg.format === 'per-event';
  const eventMen = [['🎯 1st', 0], ['2nd', 1], ['3rd & 4th', 2], ['5th', 4]];
  const eventWomen = [['🎯 1st', 0], ['2nd', 1], ['3rd', 2]];
  const seasonMen = [['🎯 1st', 0], ['2nd', 1], ['3rd', 2], ['4th', 3], ['5th', 4]];
  const seasonWomen = [['🎯 1st', 0], ['2nd', 1], ['3rd', 2]];

  const how = perEvent ? `
      <h2>How it works</h2>
      <ol class="rules-steps">
        <li><strong>Before the season — season picks.</strong> Predict the final world ranking: men's top 5 and women's top 3. They're scored once, when the season ends (the Season Bonus — the big points).</li>
        <li><strong>Before every event — event picks.</strong> Predict that event's top 5 men and top 3 women. Change them as often as you like until picks close.</li>
        <li><strong>Picks close 12 hours before the event window opens</strong> (each event shows the exact time in your time zone). Season picks close with the first event's.</li>
        ${cfg.carryOver ? `<li><strong>Forgot to pick?</strong> Your previous event's picks count automatically (for the first event: your season picks).</li>` : ''}
        <li>Others can see that you've picked, but your picks are yours until they close. Saves use the server's clock — anything saved after the deadline doesn't count.</li>
      </ol>` : `
      <h2>How it works</h2>
      <p>Your <strong>5 men's picks + 3 women's picks</strong> are measured against each event's results — the same picks, all season long — and once more against the final world rankings.</p>`;

  setView(`
    <div class="page-header">
      <h1>Rules</h1>
      <p>Fantasy Surf League ${year} — scoring explained</p>
    </div>

    <div class="rules-grid">
      <div class="rules-col">
        <div class="card rules">
          ${how}
          <p class="text-muted small">Scoring has two factors: <strong>how important the predicted position was</strong> (higher picks are worth more) and <strong>how close the prediction was</strong> (partial points for near misses).</p>
        </div>
        <div class="card rules">
          <h2>🏆 Season Bonus — the final world rankings</h2>
          <p class="text-muted small">${perEvent ? 'Your season picks' : 'Your picks'} against the final WSL world ranking, after the last event. Same position-weighted logic, much higher stakes. No tiers here — world rankings are unique.</p>
          <div class="rules-pair">
            <div><h3 class="rules-h3">🏄 Men — final ranking</h3>${scoreTable(Scoring.SEASON_MEN_SCORES, seasonMen)}</div>
            <div><h3 class="rules-h3">🏄‍♀️ Women — final ranking</h3>${scoreTable(Scoring.SEASON_WOMEN_SCORES, seasonWomen)}</div>
          </div>
        </div>
      </div>
      <div class="rules-col">
        <div class="card rules">
          <h2>🎯 Points per event</h2>
          <div class="rules-pair">
            <div><h3 class="rules-h3">🏄 Men — per event</h3>${scoreTable(Scoring.EVENT_MEN_SCORES, eventMen)}</div>
            <div><h3 class="rules-h3">🏄‍♀️ Women — per event</h3>${scoreTable(Scoring.EVENT_WOMEN_SCORES, eventWomen)}</div>
          </div>
          <div class="rules-box rules-box--warn">
            <div class="rules-box__title">⚠️ WSL scoring tiers (per event only)</div>
            <p>WSL doesn't use unique placings — surfers share them. Before measuring how close a pick was, <strong>both</strong> your predicted position <strong>and</strong> the actual result become their <strong>WSL tier</strong>. #3 and #4 share the semifinal tier, so predicting a surfer <strong>4th scores exactly like 3rd</strong>.</p>
            <div class="tier-tables">
              ${tierTable('🏄 Men — actual result', [['#1', 1], ['#2', 2], ['#3 or #4 (semifinal losers)', 3], ['#5–#8 (quarterfinal losers)', 5], ['#9+', 'outside']])}
              ${tierTable('🏄‍♀️ Women — actual result', [['#1', 1], ['#2', 2], ['#3 or #4 (semifinal losers)', 3], ['#5+', 'outside']])}
            </div>
            <p>Example: predicted <strong>5th</strong>, surfer finishes <strong>#6</strong> → tier 5 vs tier 5 → <strong>exact</strong> → 5 pts. Predicted <strong>4th</strong>, finishes <strong>#2</strong> → tier 3 vs tier 2 → off by 1 → 4 pts.</p>
          </div>
        </div>
      </div>
    </div>
  `);
}

/* ============================================================
   VIEW: ADMIN
   ============================================================ */
async function viewAdmin() {
  // The flag only shapes the UI; the database checks the admin's sign-in.
  if (Storage.isAdmin() && !(await Pins.adminSignedIn().catch(() => false))) Storage.clearAdmin();
  if (Storage.isAdmin()) Storage.setAdminDevice(true);
  if (!Storage.isAdmin()) {
    setView(`
      <div class="pin-box">
        <div class="card">
          <div class="pin-box__lock">🔒</div>
          <h2>Admin Access</h2>
          <div class="form-group">
            <input type="password" id="pinInput" placeholder="Admin password" class="pin-box__input" maxlength="64" aria-label="Admin password" autocomplete="current-password" />
          </div>
          <button class="btn btn-primary btn-block" id="pinSubmit">Enter</button>
          <div id="pinError" class="pin-box__error" role="alert"></div>
        </div>
      </div>`);

    const submit = async () => {
      const val = document.getElementById('pinInput')?.value;
      if (!val) return;
      const err = await Pins.adminSignIn(val);
      if (!err) {
        Storage.setAdmin();
        Storage.setAdminDevice(true);
        viewAdmin();
      } else {
        document.getElementById('pinError').textContent = err;
        document.getElementById('pinInput').value = '';
        document.getElementById('pinInput').focus();
      }
    };
    document.getElementById('pinSubmit')?.addEventListener('click', submit);
    document.getElementById('pinInput')?.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
    document.getElementById('pinInput')?.focus();
    return;
  }

  // Admin is always about the season being played.
  const year = CURRENT_SEASON;
  if (selectedSeason() !== year) { setSelectedSeason(year); const sel = document.getElementById('seasonSelect'); if (sel) sel.value = String(year); }
  setView(LOADER);
  const my = _route;
  let data;
  try { data = await Data.load(year, { force: true }); }
  catch (e) { setView(`<div class="notice text-warn">Couldn't load the league: ${UI.esc(e.message)}</div>`); return; }
  if (my !== _route) return;
  const { events } = data;
  const list = data.participants;
  const perEvent = isPerEvent(data);

  const deadlineNote = perEvent ? '<div class="notice" id="deadlineNote">🔒 Publishing the picks deadlines…</div>' : '';

  const rows = list.map(p => `
    <div class="participant-row" id="prow-${UI.esc(p.id)}">
      <div class="participant-row__name">${UI.esc(p.name)}</div>
      <div class="participant-row__meta">${p.hasPin
        ? '<span class="pill pill--green">🔑 PIN set</span>'
        : '<span class="pill pill--yellow">No PIN yet</span>'}</div>
      <div class="participant-row__actions">
        <button class="btn btn-secondary btn-sm btn-pin-set" data-id="${UI.esc(p.id)}" data-name="${UI.esc(p.name)}">🔑 ${p.hasPin ? 'New PIN' : 'Set PIN'}</button>
        ${p.hasPin ? `<button class="btn btn-secondary btn-sm btn-pin-reset" data-id="${UI.esc(p.id)}" data-name="${UI.esc(p.name)}">Reset PIN</button>` : ''}
        <button class="btn btn-secondary btn-sm btn-rename" data-id="${UI.esc(p.id)}" data-name="${UI.esc(p.name)}">Rename</button>
        <button class="btn btn-danger btn-sm btn-delete" data-id="${UI.esc(p.id)}" data-name="${UI.esc(p.name)}" aria-label="Delete ${UI.esc(p.name)}">✕</button>
      </div>
    </div>`).join('');

  const deadlineRows = perEvent ? Picks.openEvents(events).concat(events.filter(e => !Picks.isOpen(e, events) && e.status !== 'canceled'))
    .map(ev => {
      const close = Picks.closesAt(ev, events);
      return `<tr class="${Picks.isOpen(ev, events) ? '' : 'is-closed'}"><td>${ev.type === 'season' ? '🏆 ' : ''}${UI.esc(evTitle(ev))}</td><td>${close ? fmtClose(close) : 'TBA'}${Picks.isOpen(ev, events) ? '' : ' · closed'}</td></tr>`;
    }).join('') : '';

  setView(`
    <div class="page-header admin-head">
      <div><h1>Admin · ${year}</h1><p>People, their PINs, and the picks deadlines. Everything else (events, results, rankings) updates by itself from worldsurfleague.com.</p></div>
      <button class="btn btn-secondary btn-sm" id="btnLogout">Log out</button>
    </div>
    ${deadlineNote}

    <div class="card section-gap">
      <h2 class="admin-h2">Participants & PINs</h2>
      <p class="text-muted small">Set a PIN for someone and tell them privately, or let them set their own from their picks page. Until a name has a PIN, whoever sets one first owns it.</p>
      <div class="form-row section-gap">
        <div class="form-group">
          <input type="text" id="newName" placeholder="Add a participant…" maxlength="40" aria-label="New participant name" />
        </div>
        <button class="btn btn-primary" id="btnAdd">Add</button>
      </div>
      <div id="participantList">${rows || '<p class="text-dim small">No participants yet.</p>'}</div>
    </div>

    ${perEvent ? `
    <div class="card card--flush section-gap">
      <div class="card-head card-head--pad"><h2>Picks deadlines</h2><span class="text-dim small">12 hours before each event's first day</span></div>
      <table class="admin-deadlines"><thead><tr><th>Picks for</th><th>Close (your time)</th></tr></thead><tbody>${deadlineRows}</tbody></table>
    </div>` : ''}
  `);

    const doAdd = async () => {
      const input = document.getElementById('newName');
      const name  = input?.value.trim();
      if (!name) { UI.toast('Please enter a name'); return; }
      if (list.some(p => p.name.trim().toLowerCase() === name.toLowerCase())) { UI.toast(`"${name}" is already in the league`); return; }
      input.value = '';
      try { await Participants.add(name); } catch (e) { UI.toast('❌ ' + e.message); return; }
      UI.toast(`"${name}" added!`);
      viewAdmin();
    };
    document.getElementById('btnAdd')?.addEventListener('click', doAdd);
    document.getElementById('newName')?.addEventListener('keydown', e => { if (e.key === 'Enter') doAdd(); });

    document.querySelectorAll('.btn-rename').forEach(btn => {
      btn.addEventListener('click', () => {
        const id   = btn.dataset.id;
        const name = btn.dataset.name;
        const row  = document.getElementById('prow-' + id);
        if (!row) return;
        row.querySelector('.participant-row__name').innerHTML = `
          <div class="inline-edit-form">
            <input type="text" id="rename-${UI.esc(id)}" value="${UI.esc(name)}" maxlength="40" aria-label="New name" />
            <button class="btn btn-success btn-sm" id="saveRename-${UI.esc(id)}">Save</button>
            <button class="btn btn-secondary btn-sm" id="cancelRename-${UI.esc(id)}">Cancel</button>
          </div>`;
        document.getElementById(`rename-${id}`)?.focus();
        document.getElementById(`saveRename-${id}`)?.addEventListener('click', async () => {
          const val = document.getElementById(`rename-${id}`)?.value.trim();
          if (!val) return;
          await Participants.update(id, val);
          UI.toast(`Renamed to "${val}"`);
          viewAdmin();
        });
        document.getElementById(`cancelRename-${id}`)?.addEventListener('click', () => {
          row.querySelector('.participant-row__name').textContent = name;
        });
        document.getElementById(`rename-${id}`)?.addEventListener('keydown', e => {
          if (e.key === 'Enter') document.getElementById(`saveRename-${id}`)?.click();
        });
      });
    });

    document.querySelectorAll('.btn-pin-set').forEach(btn => {
      btn.addEventListener('click', async () => {
        const p = list.find(x => x.id === btn.dataset.id);
        const pin = await UI.pinDialog({
          title: `Set ${p.name}'s PIN`,
          message: `Choose a 4-digit PIN for ${p.name}, then tell them privately.${p.hasPin ? ' Their current PIN stops working.' : ''}`,
          confirm: true,
          check: async (a, b) => {
            if (a !== b) return "The two PINs don't match";
            try { await Pins.setFor(p, a); return null; } catch (e) { return e.message; }
          }
        });
        if (pin === null) return;
        Data.invalidate();
        UI.toast(`🔑 ${p.name}'s PIN is set`);
        viewAdmin();
      });
    });

    document.querySelectorAll('.btn-pin-reset').forEach(btn => {
      btn.addEventListener('click', () => {
        UI.confirm('Reset PIN', `${btn.dataset.name}'s PIN stops working. They (or you, with Set PIN) choose a new one.`, async () => {
          try { await Pins.reset(list.find(p => p.id === btn.dataset.id)); } catch (e) { UI.toast('❌ ' + e.message); return; }
          Data.invalidate();
          UI.toast(`${btn.dataset.name}'s PIN was reset`);
          viewAdmin();
        }, { confirmLabel: 'Reset' });
      });
    });

    document.querySelectorAll('.btn-delete').forEach(btn => {
      btn.addEventListener('click', () => {
        UI.confirm('Delete participant', `Remove "${btn.dataset.name}" and every pick they made, in every season?`, async () => {
          await Participants.delete(btn.dataset.id);
          UI.toast(`"${btn.dataset.name}" removed`);
          viewAdmin();
        }, { confirmLabel: 'Delete', typeToConfirm: btn.dataset.name });
      });
    });

  // The database only enforces deadlines it has been told about: publish them
  // (in the background, so the page shows at once).
  if (perEvent) {
    Deadlines.sync(year, events).then(n => {
      const el = document.getElementById('deadlineNote');
      if (el) el.innerHTML = `🔒 Picks deadlines are published to the database${n ? ` (${n} updated just now)` : ', all up to date'}. Saving picks is refused after them, and nobody can read others' picks before them. This updates by itself whenever you open this page.`;
    }).catch(e => {
      const el = document.getElementById('deadlineNote');
      if (el) { el.classList.add('text-warn'); el.textContent = `⚠ Couldn't publish the picks deadlines: ${e.message}`; }
    });
  }

  document.getElementById('btnLogout')?.addEventListener('click', async () => {
    await Pins.adminSignOut().catch(() => {});
    Storage.clearAdmin();
    Storage.setAdminDevice(false);
    UI.toast('Logged out of admin');
    Router.navigate('/');
  });
}

/* ============================================================
   BOOTSTRAP
   ============================================================ */
UI.initNavBurger();

// Season switcher in the top bar.
(function initSeasonSelect() {
  const sel = document.getElementById('seasonSelect');
  if (!sel) return;
  sel.innerHTML = SEASON_YEARS.map(y => `<option value="${y}">${y}</option>`).join('');
  sel.value = String(selectedSeason());
  sel.addEventListener('change', () => switchSeason(Number(sel.value)));
})();
document.addEventListener('click', e => {
  const b = e.target.closest('[data-season]');
  if (b) { e.preventDefault(); switchSeason(Number(b.dataset.season)); window.scrollTo(0, 0); return; }
  if (e.target.closest('[data-not-me]')) { Me.clear().catch(() => {}).finally(refreshView); return; }
  if (e.target.closest('[data-install]') && _installPrompt) {
    _installPrompt.prompt();
    _installPrompt.userChoice.finally(() => { _installPrompt = null; refreshView(); });
    return;
  }
  if (e.target.closest('[data-install-dismiss]')) {
    try { localStorage.setItem('sfl:install-dismissed', '1'); } catch { /* private mode */ }
    e.target.closest('.install-card')?.remove();
  }
});

const go = fn => params => { _route++; window.scrollTo(0, 0); fn(params); };

// Coming back to the tab after a while: quietly fetch fresh data.
document.addEventListener('visibilitychange', () => {
  const snap = Data.peek(selectedSeason());
  if (document.visibilityState === 'visible' && snap && Date.now() - snap.fetchedAt > 60 * 1000 && !location.hash.startsWith('#/admin')) {
    Data.invalidate();
    refreshView();
  }
});

Router
  .on('/',                    go(() => viewDashboard()))
  .on('/standings',           go(() => viewStandings()))
  .on('/events',              go(() => viewEvents()))
  .on('/leaderboard',         go(() => viewLeaderboard()))
  .on('/rules',               go(() => viewRules()))
  .on('/participants',        go(() => viewParticipants()))
  .on('/predictions/:id',     go(params => viewPredictions(params.id)))
  .on('/picks/:id/:eid',      go(params => viewEventPicks(params.id, params.eid)))
  .on('/reveal/:eid',         go(params => viewReveal(params.eid)))
  .on('/live/:eid',           go(params => viewReveal(params.eid)))
  .on('/admin',               go(() => viewAdmin()));

Router.start();

// On the admin's device, any visit (not only the Admin page) republishes the
// picks deadlines when the schedule moved, at most once an hour, in the
// background — so the database never enforces an old date for long.
async function syncDeadlinesQuietly() {
  if (!Storage.isAdminDevice()) return;
  const KEY = 'sfl:deadlines-synced';
  try { if (Date.now() - Number(localStorage.getItem(KEY) || 0) < 60 * 60 * 1000) return; } catch { return; }
  try {
    if (!(await Pins.adminSignedIn())) { Storage.setAdminDevice(false); return; }
    const data = await Data.load(CURRENT_SEASON);
    if (!isPerEvent(data)) return;
    const n = await Deadlines.sync(CURRENT_SEASON, data.events);
    localStorage.setItem(KEY, String(Date.now()));
    if (n) console.info(`[Deadlines] ${n} updated`);
  } catch (e) { console.warn('[Deadlines] sync:', e); }
}
window.addEventListener('load', () => setTimeout(() => (window.requestIdleCallback || setTimeout)(syncDeadlinesQuietly), 4000));

if ('serviceWorker' in navigator) {
  // A new deploy installs a new worker; when it takes over, reload once so the
  // new version shows now, not on the next visit. (Not on the first install:
  // there was no old version on screen.)
  const hadWorker = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadWorker || reloaded) return;
    reloaded = true;
    location.reload();
  });
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(err => console.warn('Service worker:', err)));
}
