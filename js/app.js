/* ============================================================
   app.js — Bootstrap + all view renderers
   ES module: imports all dependencies
   ============================================================ */
import { Storage }      from './storage.js';
import { Scoring }      from './scoring.js';
import { Participants } from './participants.js';
import { Rankings }     from './rankings.js';
import { Events }       from './events.js';
import { Data, sameData } from './data.js';
import { Router }       from './router.js';
import { UI }           from './ui.js';
import { renderSeasonRace, shortEventName, SERIES_COLORS } from './chart.js';

// Expose Scoring to UI helpers
window._Scoring = Scoring;

function setView(html) {
  UI.stopCountdown();
  document.getElementById('app').innerHTML = html;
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
  const cached = opts.fresh ? null : Data.peek();
  if (cached) render(cached); else setView(LOADER);
  Data.load().then(fresh => {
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
   VIEW: DASHBOARD
   ============================================================ */
function viewDashboard() {
  showData(data => {
    const { men, women } = data.rankings;
    const events = data.events;
    const completedEvents = events.filter(e => e.completed);
    const seasonDone = Scoring.isSeasonComplete(events);
    const counts = competitionCounts(events);
    const participants = data.participants;
    const predictionsMap = data.predictions;

    const hasEvents   = completedEvents.length > 0;
    const leaderboard = hasEvents
      ? Scoring.buildCumulativeLeaderboard(participants, predictionsMap, events)
      : [];
    const submitted = participants.filter(p => predictionsMap[p.id]).length;
    const summary = seasonDone ? Scoring.buildSeasonSummary(leaderboard, events) : null;

    const wslCards = `
      <div class="grid-2">
        <div class="card">
          <h3 class="card-label">${seasonDone ? 'Final WSL ranking' : 'WSL ranking'} — Men</h3>
          ${men.data.slice(0, 3).map(surferLine).join('') || '<span class="text-dim">No data</span>'}
          <a href="#/standings" class="card-link">Full standings →</a>
        </div>
        <div class="card">
          <h3 class="card-label">${seasonDone ? 'Final WSL ranking' : 'WSL ranking'} — Women</h3>
          ${women.data.slice(0, 3).map(surferLine).join('') || '<span class="text-dim">No data</span>'}
          <a href="#/standings" class="card-link">Full standings →</a>
        </div>
      </div>`;

    if (summary) {
      setView(renderSeasonFinale(summary, leaderboard, counts) + wslCards);
      return;
    }

    const topRows = hasEvents
      ? leaderboard.slice(0, 5).map(row => `
          <div class="dash-leader-row">
            ${UI.rankBadge(row.displayRank)}
            <span class="dash-leader-row__name">${UI.esc(row.participant.name)}</span>
            ${row.hasPredictions
              ? `<span class="dash-leader-row__score">${row.total} pts</span>`
              : `<span class="pill pill--gray">No picks</span>`}
          </div>`).join('')
      : `<div class="empty-state empty-state--compact">
           <div class="empty-state__icon">🌊</div>
           <div class="empty-state__title">Season hasn't started yet</div>
           <div class="empty-state__desc">Scores appear once the first event is completed.</div>
         </div>`;

    document.getElementById('app').innerHTML = `
      <div class="page-header">
        <h1>Fantasy Surf League 2026</h1>
        <p>WSL Championship Tour · Season-long prediction league</p>
      </div>

      <div class="card-grid">
        <div class="stat-card"><div class="stat-card__value">${participants.length}</div><div class="stat-card__label">Participants</div></div>
        <div class="stat-card"><div class="stat-card__value">${submitted}</div><div class="stat-card__label">Picks submitted</div></div>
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
          : topRows}
      </div>
      ${wslCards}
    `;
  });
}

function renderSeasonFinale(s, leaderboard, counts) {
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

  const rest = leaderboard.slice(3).map(row => `
    <div class="dash-leader-row">
      ${UI.rankBadge(row.displayRank)}
      <span class="dash-leader-row__name">${UI.esc(row.participant.name)}</span>
      ${row.hasPredictions ? `<span class="dash-leader-row__score">${row.total} pts</span>` : `<span class="pill pill--gray">No picks</span>`}
    </div>`).join('');

  return `
    <section class="finale">
      <div class="finale__eyebrow">Season complete · ${counts.done} events + World Rankings bonus</div>
      <h1 class="finale__title">🏆 ${UI.esc(champ.participant.name)}</h1>
      <p class="finale__sub">2026 Fantasy Surf League champion · <strong>${champ.total} pts</strong>${s.margin !== null ? ` · won by ${s.margin}` : ''}</p>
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
    const isAdmin = Storage.isAdmin();
    const list = data.participants;
    const predsMap = data.predictions;

    const rows = list.map(p => {
      const pred     = predsMap[p.id];
      const locked   = Participants.isLocked(pred?.submittedAt);
      const hasPicks = !!pred;
      const statusPill = !hasPicks
        ? `<span class="pill pill--gray">No picks</span>`
        : locked
          ? `<span class="pill pill--green">Locked in</span>`
          : `<span class="pill pill--yellow">Editing</span>`;

      return `
        <div class="participant-row" id="prow-${UI.esc(p.id)}">
          <div class="participant-row__name">${UI.esc(p.name)}</div>
          <div class="participant-row__meta">${statusPill}</div>
          <div class="participant-row__actions">
            <a href="#/predictions/${UI.esc(p.id)}" class="btn btn-primary btn-sm">
              ${hasPicks ? (locked ? '👁 View' : '✏️ Edit') : '+ Picks'}
            </a>
            ${isAdmin ? `<button class="btn btn-secondary btn-sm btn-rename" data-id="${UI.esc(p.id)}" data-name="${UI.esc(p.name)}">Rename</button>` : ''}
            ${isAdmin ? `<button class="btn btn-danger btn-sm btn-delete" data-id="${UI.esc(p.id)}" data-name="${UI.esc(p.name)}">✕</button>` : ''}
          </div>
        </div>`;
    }).join('');

    document.getElementById('app').innerHTML = `
      <div class="page-header">
        <h1>Participants</h1>
        <p>Manage league members and their pick submissions.</p>
      </div>
      <div class="card" style="margin-bottom:24px">
        <h3 class="card-label">Add participant</h3>
        <div class="form-row">
          <div class="form-group">
            <input type="text" id="newName" placeholder="Enter name…" maxlength="40" />
          </div>
          <button class="btn btn-primary" id="btnAdd">Add</button>
        </div>
      </div>
      ${list.length === 0
        ? `<div class="empty-state">
            <div class="empty-state__icon">👥</div>
            <div class="empty-state__title">No participants yet</div>
            <div class="empty-state__desc">Add the first league member above.</div>
           </div>`
        : `<div id="participantList">${rows}</div>`}
    `;

    const doAdd = async () => {
      const input = document.getElementById('newName');
      const name  = input?.value.trim();
      if (!name) { UI.toast('Please enter a name'); return; }
      input.value = '';
      await Participants.add(name);
      UI.toast(`"${name}" added!`);
      refreshView();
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
            <input type="text" id="rename-${id}" value="${UI.esc(name)}" maxlength="40" />
            <button class="btn btn-success btn-sm" id="saveRename-${id}">Save</button>
            <button class="btn btn-secondary btn-sm" id="cancelRename-${id}">Cancel</button>
          </div>`;
        document.getElementById(`rename-${id}`)?.focus();
        document.getElementById(`saveRename-${id}`)?.addEventListener('click', async () => {
          const val = document.getElementById(`rename-${id}`)?.value.trim();
          if (!val) return;
          await Participants.update(id, val);
          UI.toast(`Renamed to "${val}"`);
          refreshView();
        });
        document.getElementById(`cancelRename-${id}`)?.addEventListener('click', () => {
          row.querySelector('.participant-row__name').textContent = name;
        });
        document.getElementById(`rename-${id}`)?.addEventListener('keydown', e => {
          if (e.key === 'Enter') document.getElementById(`saveRename-${id}`)?.click();
        });
      });
    });

    document.querySelectorAll('.btn-delete').forEach(btn => {
      btn.addEventListener('click', () => {
        UI.confirm('Delete participant', `Remove "${btn.dataset.name}" and all their picks?`, async () => {
          await Participants.delete(btn.dataset.id);
          UI.toast(`"${btn.dataset.name}" removed`);
          refreshView();
        });
      });
    });
  });
}

/* ============================================================
   VIEW: PREDICTION ENTRY
   ============================================================ */
let _surferPool = null;
function loadSurferPool() {
  if (!_surferPool) {
    _surferPool = Promise.all([
      fetch('data/surfers-men.json', { cache: 'no-cache' }).then(r => r.json()),
      fetch('data/surfers-women.json', { cache: 'no-cache' }).then(r => r.json())
    ]).catch(e => { console.warn('Could not load surfer pool', e); _surferPool = null; return [[], []]; });
  }
  return _surferPool;
}

function viewPredictions(id) {
  const pool = loadSurferPool();   // in parallel with the league data
  showData(async data => renderPredictions(id, data, await pool), { fresh: true });
}

function renderPredictions(id, data, [menPool, womenPool]) {
  const participant = data.participants.find(p => p.id === id);
  if (!participant) {
    setView(`<div class="empty-state"><div class="empty-state__title">Participant not found</div><a href="#/participants" class="btn btn-primary" style="margin-top:16px">Back</a></div>`);
    return;
  }

  const existing    = data.predictions[id] || null;
  const locked      = Participants.isLocked(existing?.submittedAt);
  const msRemaining = Participants.msUntilLock(existing?.submittedAt);

  // Once picks are locked, show where each pick stands in the WSL ranking instead of the pool.
  const standings = locked ? data.rankings : null;
  const rankOf = (prefix, name) => {
    const list = standings?.[prefix]?.data || [];
    return list.find(s => s.name.trim().toLowerCase() === (name || '').trim().toLowerCase())?.rank || null;
  };

  let menPicks   = existing ? [...existing.men]   : ['','','','',''];
  let womenPicks = existing ? [...existing.women] : ['','',''];

  function buildLockBanner() {
    if (!existing)  return `<div class="lock-banner lock-banner--open">🟢 Submit your picks. You'll have 1 hour to make changes.</div>`;
    if (locked)     return `<div class="lock-banner lock-banner--locked">🔒 Picks are locked. No more edits allowed.</div>`;
    return `<div class="lock-banner lock-banner--editing">⏳ Picks editable for <span id="lockCountdown" style="font-weight:800">…</span> more</div>`;
  }

  function buildPicker(pool, picks, prefix) {
    const usedSet = new Set(picks.filter(Boolean).map(n => n.toLowerCase()));
    const topN = prefix === 'men' ? 5 : 3;
    const slots = picks.map((name, i) => {
      const actual = locked && name ? rankOf(prefix, name) : null;
      const chip = !locked || !name ? '' : actual
        ? `<span class="pill ${actual === i + 1 ? 'pill--green' : actual <= topN ? 'pill--yellow' : 'pill--gray'}" title="WSL ranking">WSL #${actual}</span>`
        : `<span class="pill pill--gray">unranked</span>`;
      return `
      <div class="slot ${name ? 'slot--filled' : ''}" data-slot="${i}" data-prefix="${prefix}">
        <span class="slot__rank">${UI.ordinal(i+1)}</span>
        ${name
          ? `<span class="slot__name">${UI.esc(name)}</span>${chip}
             ${!locked ? `<button class="slot__clear" data-slot="${i}" data-prefix="${prefix}" title="Clear" aria-label="Clear ${UI.esc(name)}">×</button>` : ''}`
          : `<span class="slot__empty">— pick surfer —</span>`}
      </div>`;
    }).join('');

    if (locked) {
      return `
      <div class="picker-slots picker-slots--locked">
        <h3>${prefix === 'men' ? '🏄 Men — Top 5' : '🏄‍♀️ Women — Top 3'}</h3>
        <div id="${prefix}-slots">${slots}</div>
      </div>`;
    }

    const poolItems = pool.map(s => {
      const used = usedSet.has(s.name.toLowerCase());
      return `<div class="pool-item ${used ? 'pool-item--used' : ''}" data-name="${UI.esc(s.name)}" data-prefix="${prefix}">
        <span class="surfer">${UI.flag(s.country)}${UI.esc(s.name)}</span>
        <span class="text-dim small">${UI.esc(s.country)}</span>
      </div>`;
    }).join('');

    return `
      <div class="picker-layout">
        <div class="picker-slots">
          <h3>${prefix === 'men' ? '🏄 Men — Top 5' : '🏄‍♀️ Women — Top 3'}</h3>
          <div id="${prefix}-slots">${slots}</div>
        </div>
        <div class="picker-pool">
          <h3>Surfer Pool</h3>
          <div class="pool-list" id="${prefix}-pool">${poolItems}</div>
        </div>
      </div>`;
  }

  function render() {
    setView(`
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:20px;flex-wrap:wrap">
        <a href="#/participants" class="btn btn-secondary btn-sm">← Back</a>
        <h1 style="font-size:22px;font-weight:800">${UI.esc(participant.name)}'s Picks</h1>
      </div>
      ${buildLockBanner()}
      ${locked ? `<p class="hint">Next to each pick: its place in the WSL ranking. Green = exactly where you put it · amber = inside the top 5 (men) / top 3 (women) · grey = outside.</p>` : ''}
      ${buildPicker(menPool, menPicks, 'men')}
      <div class="divider"></div>
      ${buildPicker(womenPool, womenPicks, 'women')}
      ${locked ? '' : `
        <div style="margin-top:24px;display:flex;gap:12px;align-items:center;flex-wrap:wrap">
          <button class="btn btn-primary" id="btnSave">💾 Save Picks</button>
          <span style="font-size:13px;color:var(--text-dim)">
            ${existing ? 'Updates locked after 1-hour window.' : 'Saving starts your 1-hour edit window.'}
          </span>
        </div>`}
    `);

    if (!locked) attachPickerListeners();
    if (!locked && existing && msRemaining > 0) {
      UI.startCountdown('lockCountdown', msRemaining, () => {
        UI.toast('Picks are now locked!');
        refreshView();
      });
    }
  }

  function attachPickerListeners() {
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
        if (btn.dataset.prefix === 'men') menPicks[parseInt(btn.dataset.slot)] = '';
        else womenPicks[parseInt(btn.dataset.slot)] = '';
        render();
      });
    });

    document.getElementById('btnSave')?.addEventListener('click', async () => {
      if (menPicks.filter(Boolean).length < 5)   { UI.toast('Please fill all 5 men\'s picks');   return; }
      if (womenPicks.filter(Boolean).length < 3)  { UI.toast('Please fill all 3 women\'s picks'); return; }
      const btn = document.getElementById('btnSave');
      btn.disabled = true;
      try {
        await Participants.savePredictions(id, menPicks, womenPicks);
        UI.toast('✅ Picks saved!');
      } catch (e) {
        UI.toast('❌ ' + e.message);
      }
      refreshView();
    });
  }

  render();
}

/* ============================================================
   VIEW: STANDINGS
   ============================================================ */
function viewStandings() { showData(renderStandings); }

function renderStandings(data) {
  const { men, women } = data.rankings;
  const events = data.events;
  const seasonDone = Scoring.isSeasonComplete(events);

  setView(`
    <div class="page-header">
      <h1>WSL Rankings 2026</h1>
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
  const events = data.events;
  const participants = data.participants;
  const predictionsMap = data.predictions;

  if (events.length === 0) {
    setView(`
      <div class="page-header"><h1>Events</h1><p>Season competition results</p></div>
      <div class="empty-state">
        <div class="empty-state__icon">🏆</div>
        <div class="empty-state__title">No events yet</div>
        <div class="empty-state__desc">Add events via the Admin page once competitions are completed.</div>
        <a href="#/admin" class="btn btn-primary">Go to Admin</a>
      </div>`);
    return;
  }

  const counts = competitionCounts(events);

  const eventCards = events.map(event => {
    const typeBadge = UI.typeBadge(event);
    const statusBadge = UI.eventStatusBadge(event);
    // The bonus has no real date of its own — it's scored when the season ends.
    const dateStr = event.type === 'season' ? '' : UI.fmtDate(event.date);
    const live = event.status === 'live' || event.status === 'on';

    if (!event.completed) {
      return `
        <div class="event-card event-card--pending${event.status === 'canceled' ? ' event-card--canceled' : ''}${live ? ' event-card--live' : ''}">
          <div class="event-card__head">
            <span class="event-card__name">${UI.esc(event.name)}</span>
            ${typeBadge} ${statusBadge}
            ${dateStr ? `<span class="event-card__date">${dateStr}</span>` : ''}
          </div>
        </div>`;
    }

    // Build per-participant scores for this event
    const eventRows = participants.map(p => {
      const pred  = predictionsMap[p.id] || null;
      const score = Scoring.scoreParticipantForEvent(pred, event);
      return { participant: p, score, hasPredictions: !!pred };
    });
    eventRows.sort((a, b) => b.score.total - a.score.total);

    let displayRank = 1;
    eventRows.forEach((row, i) => {
      if (i > 0 && eventRows[i].score.total < eventRows[i - 1].score.total) displayRank = i + 1;
      row.displayRank = displayRank;
    });

    const scoreRows = eventRows.map(row => `
      <button type="button" class="leaderboard-row leaderboard-row--flat" data-eid="${UI.esc(event.id)}" data-pid="${UI.esc(row.participant.id)}" aria-expanded="false" ${row.hasPredictions ? '' : 'disabled'}>
        <span class="leaderboard-row__rank">${UI.rankBadge(row.displayRank)}</span>
        <span class="leaderboard-row__name">${UI.esc(row.participant.name)}</span>
        ${row.hasPredictions
          ? `<span class="split">Men ${row.score.men.reduce((s,p)=>s+p.points,0)} · Women ${row.score.women.reduce((s,p)=>s+p.points,0)}</span>`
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
    const topMen = (event.men || []).filter(s => s.rank <= 5).sort((a,b) => a.rank - b.rank);
    const topWomen = (event.women || []).filter(s => s.rank <= 3).sort((a,b) => a.rank - b.rank);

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
      <h1>Events</h1>
      <p>${counts.done} of ${counts.total} competitions scored${Scoring.isSeasonComplete(events) ? ' · Season Bonus scored' : ''}. Open an event to see who scored what.</p>
    </div>
    ${eventCards}
  `);

  UI.bindToggles(document.getElementById('app'));

  // Attach click handlers for per-pick breakdown
  document.querySelectorAll('[data-eid][data-pid]').forEach(rowEl => {
    rowEl.addEventListener('click', () => {
      const eid = rowEl.dataset.eid;
      const pid = rowEl.dataset.pid;
      const bdEl = document.getElementById(`ebd-${eid}-${pid}`);
      if (!bdEl) return;
      const isOpen = rowEl.classList.contains('open');
      // Close all in this event card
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
        const event   = events.find(e => e.id === eid);
        const pred    = predictionsMap[pid];
        const score   = Scoring.scoreParticipantForEvent(pred, event);
        bdEl.innerHTML = UI.breakdownTable(score);
      }
    });
  });
}

/* ============================================================
   VIEW: LEADERBOARD
   ============================================================ */
function viewLeaderboard() {
  showData(data => {
    const events = data.events;
    const completedEvents = events.filter(e => e.completed);
    const seasonDone = Scoring.isSeasonComplete(events);
    const participants = data.participants;
    const predictionsMap = data.predictions;

    if (completedEvents.length === 0) {
      document.getElementById('app').innerHTML = `
        <div class="page-header"><h1>Fantasy Leaderboard</h1></div>
        <div class="empty-state">
          <div class="empty-state__icon">🌊</div>
          <div class="empty-state__title">Season hasn't started yet</div>
          <div class="empty-state__desc">Scores appear once the first event is completed.</div>
          <a href="#/events" class="btn btn-primary">View Events</a>
        </div>`;
      return;
    }

    const leaderboard = Scoring.buildCumulativeLeaderboard(participants, predictionsMap, events);

    if (leaderboard.length === 0) {
      document.getElementById('app').innerHTML = `
        <div class="page-header"><h1>Fantasy Leaderboard</h1></div>
        <div class="empty-state">
          <div class="empty-state__icon">🏆</div>
          <div class="empty-state__title">No participants yet</div>
          <div class="empty-state__desc">Add participants and submit picks to see scores.</div>
          <a href="#/participants" class="btn btn-primary">Add Participants</a>
        </div>`;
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

    document.getElementById('app').innerHTML = `
      <div class="page-header">
        <h1>${seasonDone ? 'Final Standings' : 'Fantasy Leaderboard'}</h1>
        <p>${seasonDone ? 'Season complete — ' : ''}Cumulative score across ${completedEvents.length} scored event${completedEvents.length !== 1 ? 's' : ''}${seasonDone ? ' (including the World Rankings bonus)' : ''}</p>
      </div>
      <div class="lb-list section-gap">${rows}</div>
      <p class="hint">Tap a participant to see their points event by event.</p>
      ${n >= 2 ? `
        <div class="card section-gap">
          <div class="card-head"><h2>Season race</h2><span class="text-dim small">Cumulative points after each event</span></div>
          <div id="raceChart"></div>
        </div>` : ''}
      ${matrix}`;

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
   VIEW: RULES
   ============================================================ */
function viewRules() {
  const tdL = `style="padding:6px 0;border-bottom:1px solid var(--border)"`;
  const tdR = `style="text-align:right;font-weight:700;color:var(--accent);padding:6px 0;border-bottom:1px solid var(--border)"`;
  const tdLl = `style="padding:6px 0"`;
  const tdRl = `style="text-align:right;font-weight:700;color:var(--text-dim);padding:6px 0"`;
  const tdRlg = `style="text-align:right;font-weight:700;color:var(--accent);padding:6px 0"`;
  const h3 = `style="font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--text-muted);margin-bottom:10px"`;

  setView(`
    <div class="page-header">
      <h1>Rules</h1>
      <p>Fantasy Surf League 2026 — scoring explained</p>
    </div>

    <div class="card" style="margin-bottom:16px;padding:24px;max-width:720px">
      <p style="margin-bottom:16px">Instead of scoring once at the end of the season, we now score <strong>every competition separately</strong> and accumulate points throughout the year!</p>

      <h2 style="font-size:15px;font-weight:700;margin-bottom:8px">How it works</h2>
      <p style="color:var(--text-muted);margin-bottom:4px">Your <strong>5 men's picks + 3 women's picks</strong> are measured against each event's results — the same picks, all season long.</p>
      <p style="color:var(--text-muted);margin-bottom:20px;font-size:13px">Scoring has two factors: <strong>how important the predicted position was</strong> (higher picks are worth more) and <strong>how close the prediction was</strong> (partial points for near misses).</p>

      <div style="display:flex;gap:24px;flex-wrap:wrap;margin-bottom:24px">
        <div style="flex:1;min-width:260px">
          <h3 ${h3}>🏄 Men — Per Event</h3>
          <div class="table-wrap rules-table"><table style="width:100%;border-collapse:collapse;font-size:13px">
            <thead><tr style="background:var(--surface)">
              <th style="text-align:left;padding:6px 8px;font-weight:700">Predicted</th>
              <th style="text-align:right;padding:6px 8px;font-weight:700">Exact</th>
              <th style="text-align:right;padding:6px 8px;font-weight:700">Off by 1</th>
              <th style="text-align:right;padding:6px 8px;font-weight:700">Off by 2</th>
              <th style="text-align:right;padding:6px 8px;font-weight:700">Off by 3+</th>
            </tr></thead>
            <tbody>
              <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">🎯 1st</td><td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--accent)">10</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">7</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">5</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">3</td></tr>
              <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">2nd</td><td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--accent)">8</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">5</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">3</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">2</td></tr>
              <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">3rd&nbsp;&amp;&nbsp;4th</td><td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--accent)">7</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">4</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">2</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">1</td></tr>
              <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">5th</td><td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--accent)">5</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">2</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">1</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">1</td></tr>
            </tbody>
          </table></div>
        </div>
        <div style="flex:1;min-width:240px">
          <h3 ${h3}>🏄‍♀️ Women — Per Event</h3>
          <div class="table-wrap rules-table"><table style="width:100%;border-collapse:collapse;font-size:13px">
            <thead><tr style="background:var(--surface)">
              <th style="text-align:left;padding:6px 8px;font-weight:700">Predicted</th>
              <th style="text-align:right;padding:6px 8px;font-weight:700">Exact</th>
              <th style="text-align:right;padding:6px 8px;font-weight:700">Off by 1</th>
              <th style="text-align:right;padding:6px 8px;font-weight:700">Off by 2</th>
            </tr></thead>
            <tbody>
              <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">🎯 1st</td><td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--accent)">8</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">5</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">3</td></tr>
              <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">2nd</td><td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--accent)">6</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">3</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">2</td></tr>
              <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">3rd</td><td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--accent)">5</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">2</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">1</td></tr>
            </tbody>
          </table></div>
        </div>
      </div>

      <div style="background:#fff8e1;border:1px solid #ffe082;border-radius:10px;padding:16px;margin-bottom:24px">
        <div style="font-weight:700;margin-bottom:6px">⚠️ WSL Scoring Tiers (Per-Event Only)</div>
        <p style="font-size:13px;color:var(--text-muted);margin-bottom:10px">WSL doesn't use unique rankings — surfers share positions. Before calculating how close a prediction was, <strong>both</strong> your predicted position <strong>and</strong> the actual result are converted to their <strong>WSL scoring tier</strong>. Because #3 and #4 share the semifinal tier, predicting a surfer <strong>4th is scored identically to predicting them 3rd</strong>.</p>
        <div class="tier-tables">
          <div class="table-wrap rules-table"><table style="width:100%;border-collapse:collapse;font-size:13px">
            <thead><tr style="background:var(--surface)"><th style="text-align:left;padding:6px 8px;font-weight:700">🏄 Men — Actual result</th><th style="text-align:right;padding:6px 8px;font-weight:700">Scoring tier</th></tr></thead>
            <tbody>
              <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">#1</td><td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--accent)">1</td></tr>
              <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">#2</td><td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--accent)">2</td></tr>
              <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">#3 or #4 (semi-losers)</td><td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--accent)">3</td></tr>
              <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">#5–#8 (QF-losers)</td><td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--accent)">5</td></tr>
              <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">#9+</td><td style="text-align:right;padding:6px 8px;color:var(--text-dim)">outside</td></tr>
            </tbody>
          </table></div>
          <div class="table-wrap rules-table"><table style="width:100%;border-collapse:collapse;font-size:13px">
            <thead><tr style="background:var(--surface)"><th style="text-align:left;padding:6px 8px;font-weight:700">🏄‍♀️ Women — Actual result</th><th style="text-align:right;padding:6px 8px;font-weight:700">Scoring tier</th></tr></thead>
            <tbody>
              <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">#1</td><td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--accent)">1</td></tr>
              <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">#2</td><td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--accent)">2</td></tr>
              <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">#3 or #4 (semi-losers)</td><td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--accent)">3</td></tr>
              <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">#5+</td><td style="text-align:right;padding:6px 8px;color:var(--text-dim)">outside</td></tr>
            </tbody>
          </table></div>
        </div>
        <p style="font-size:13px;color:var(--text-muted);margin-bottom:8px">Example: predicted <strong>5th</strong>, surfer finishes <strong>#6</strong> → tier 5 vs tier 5 → <strong>exact</strong> → 5 pts. Predicted <strong>4th</strong>, surfer finishes <strong>#2</strong> → tier 3 vs tier 2 → off by 1 → 4 pts.</p>
        <p style="font-size:12px;color:var(--text-dim);margin:0">Tier normalization does <strong>not</strong> apply to the End of Season Bonus (world rankings use unique positions).</p>
      </div>

      <div style="background:var(--surface);border-radius:10px;padding:20px;border:1px solid var(--border)">
        <h2 style="font-size:15px;font-weight:700;margin-bottom:4px">🏆 End of Season Bonus — After Pipeline</h2>
        <p style="font-size:13px;color:var(--text-muted);margin-bottom:16px">The final WSL world rankings count as one last mega-event. Same position-weighted logic, much higher stakes. Tie rule does <strong>not</strong> apply here.</p>
        <div style="display:flex;gap:24px;flex-wrap:wrap">
          <div style="flex:1;min-width:260px">
            <h3 ${h3}>🏄 Men's Final Rankings</h3>
            <div class="table-wrap rules-table"><table style="width:100%;border-collapse:collapse;font-size:13px">
              <thead><tr style="background:var(--card-bg)">
                <th style="text-align:left;padding:6px 8px;font-weight:700">Predicted</th>
                <th style="text-align:right;padding:6px 8px;font-weight:700">Exact</th>
                <th style="text-align:right;padding:6px 8px;font-weight:700">Off 1</th>
                <th style="text-align:right;padding:6px 8px;font-weight:700">Off 2</th>
                <th style="text-align:right;padding:6px 8px;font-weight:700">Off 3+</th>
              </tr></thead>
              <tbody>
                <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">🎯 1st</td><td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--accent)">40</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">28</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">20</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">8</td></tr>
                <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">2nd</td><td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--accent)">32</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">20</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">12</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">4</td></tr>
                <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">3rd</td><td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--accent)">28</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">16</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">8</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">4</td></tr>
                <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">4th</td><td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--accent)">24</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">12</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">4</td><td style="text-align:right;padding:6px 8px;color:var(--text-dim)">0</td></tr>
                <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">5th</td><td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--accent)">20</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">8</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">4</td><td style="text-align:right;padding:6px 8px;color:var(--text-dim)">0</td></tr>
              </tbody>
            </table></div>
          </div>
          <div style="flex:1;min-width:220px">
            <h3 ${h3}>🏄‍♀️ Women's Final Rankings</h3>
            <div class="table-wrap rules-table"><table style="width:100%;border-collapse:collapse;font-size:13px">
              <thead><tr style="background:var(--card-bg)">
                <th style="text-align:left;padding:6px 8px;font-weight:700">Predicted</th>
                <th style="text-align:right;padding:6px 8px;font-weight:700">Exact</th>
                <th style="text-align:right;padding:6px 8px;font-weight:700">Off 1</th>
                <th style="text-align:right;padding:6px 8px;font-weight:700">Off 2</th>
              </tr></thead>
              <tbody>
                <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">🎯 1st</td><td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--accent)">32</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">20</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">12</td></tr>
                <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">2nd</td><td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--accent)">24</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">12</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">4</td></tr>
                <tr style="border-top:1px solid var(--border)"><td style="padding:6px 8px">3rd</td><td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--accent)">20</td><td style="text-align:right;padding:6px 8px;color:var(--accent)">8</td><td style="text-align:right;padding:6px 8px;color:var(--text-dim)">0</td></tr>
              </tbody>
            </table></div>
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
  const _h = 'ef797c8118f02dfb649607dd5d3f8c7623048c9c063d532cc95c5ed7a898a64f';
  async function _chk(v) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v));
    return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2,'0')).join('');
  }

  if (!Storage.isAdmin()) {
    setView(`
      <div style="max-width:320px;margin:80px auto">
        <div class="card" style="text-align:center">
          <div style="font-size:32px;margin-bottom:12px">🔒</div>
          <h2 style="margin-bottom:20px">Admin Access</h2>
          <div class="form-group">
            <input type="password" id="pinInput" placeholder="Enter PIN"
              style="text-align:center;font-size:20px;letter-spacing:4px" maxlength="20" />
          </div>
          <button class="btn btn-primary" style="width:100%" id="pinSubmit">Enter</button>
          <div id="pinError" style="color:var(--red);font-size:13px;margin-top:10px;min-height:18px"></div>
        </div>
      </div>`);

    const submit = async () => {
      const val = document.getElementById('pinInput')?.value;
      if (!val) return;
      if (await _chk(val) === _h) {
        Storage.setAdmin();
        viewAdmin();
      } else {
        document.getElementById('pinError').textContent = 'Incorrect PIN';
        document.getElementById('pinInput').value = '';
        document.getElementById('pinInput').focus();
      }
    };
    document.getElementById('pinSubmit')?.addEventListener('click', submit);
    document.getElementById('pinInput')?.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
    document.getElementById('pinInput')?.focus();
    return;
  }

  setView(LOADER);
  const my = _route;
  const [menOverride, womenOverride, { events }] = await Promise.all([
    Rankings.getOverride('men'),
    Rankings.getOverride('women'),
    Data.load()
  ]);
  if (my !== _route) return;

  const fmtDate = iso => iso ? new Date(iso).toLocaleString() : 'never';

  const eventCards = events.length === 0
    ? `<p style="font-size:13px;color:var(--text-dim)">No events yet. Add one below.</p>`
    : events.map(ev => {
        const statusBadge = UI.eventStatusBadge(ev);
        const typeBadge = UI.typeBadge(ev);
        return `
          <div class="card" style="margin-bottom:12px;padding:14px 16px" id="evcard-${UI.esc(ev.id)}">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
              <span style="font-weight:700">${UI.esc(ev.name)}</span>
              ${typeBadge} ${statusBadge}
              <span style="font-size:12px;color:var(--text-dim)">#${ev.order || 0} · ${ev.date || ''}</span>
            </div>
            <div style="display:flex;gap:8px">
              <button class="btn btn-secondary btn-sm btn-ev-edit" data-id="${UI.esc(ev.id)}">✏️ Edit</button>
              <button class="btn btn-danger btn-sm btn-ev-delete" data-id="${UI.esc(ev.id)}" data-name="${UI.esc(ev.name)}">✕ Delete</button>
            </div>
            <div id="evform-${UI.esc(ev.id)}" style="display:none;margin-top:14px"></div>
          </div>`;
      }).join('');

  setView(`
    <div class="page-header admin-head">
      <div><h1>Admin</h1><p>Manage events, rankings data and league settings.</p></div>
      <button class="btn btn-secondary btn-sm" id="btnLogout">Log out</button>
    </div>
    <div class="notice">Rankings and results update automatically from worldsurfleague.com every 3 hours. Edits here override them for everyone — use them only to correct something.</div>

    <!-- EVENTS -->
    <div class="card" style="margin-bottom:20px">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;flex-wrap:wrap;gap:8px">
        <h2 style="font-size:16px;font-weight:700">Events</h2>
        <button class="btn btn-primary btn-sm" id="btnAddEvent">+ Add Event</button>
      </div>
      <div id="newEventForm" style="display:none;margin-bottom:16px;padding:16px;background:var(--surface);border-radius:8px;border:1px solid var(--border)"></div>
      <div id="eventList">${eventCards}</div>
    </div>

    <!-- WORLD RANKINGS OVERRIDES -->
    <div class="card" style="margin-bottom:20px">
      <h2 style="font-size:16px;font-weight:700;margin-bottom:6px">Override Men Rankings</h2>
      <p style="font-size:13px;color:var(--text-muted);margin-bottom:12px">
        Paste JSON array. Each item: <code style="background:var(--bg);padding:2px 6px;border-radius:4px">{"rank":1,"name":"…","country":"USA","points":56000}</code>
        ${menOverride ? `<br><span style="color:var(--yellow)">⚠ Override active — set ${fmtDate(menOverride.updatedAt)}</span>` : ''}
      </p>
      <textarea class="admin-textarea" id="menOverrideInput" placeholder='[{"rank":1,"name":"Yago Dora","country":"BRA","points":0}]'>${menOverride ? JSON.stringify(menOverride.data, null, 2) : ''}</textarea>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
        <button class="btn btn-primary btn-sm" id="btnSaveMen">💾 Save Men Override</button>
        ${menOverride ? `<button class="btn btn-secondary btn-sm" id="btnClearMen">✕ Clear Override</button>` : ''}
      </div>
    </div>

    <div class="card" style="margin-bottom:20px">
      <h2 style="font-size:16px;font-weight:700;margin-bottom:6px">Override Women Rankings</h2>
      <p style="font-size:13px;color:var(--text-muted);margin-bottom:12px">
        Paste JSON array. Same format as men.
        ${womenOverride ? `<br><span style="color:var(--yellow)">⚠ Override active — set ${fmtDate(womenOverride.updatedAt)}</span>` : ''}
      </p>
      <textarea class="admin-textarea" id="womenOverrideInput" placeholder='[{"rank":1,"name":"Molly Picklum","country":"AUS","points":0}]'>${womenOverride ? JSON.stringify(womenOverride.data, null, 2) : ''}</textarea>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
        <button class="btn btn-primary btn-sm" id="btnSaveWomen">💾 Save Women Override</button>
        ${womenOverride ? `<button class="btn btn-secondary btn-sm" id="btnClearWomen">✕ Clear Override</button>` : ''}
      </div>
    </div>

    <div class="card" style="border-color:rgba(239,68,68,0.3)">
      <h2 style="font-size:16px;font-weight:700;margin-bottom:6px;color:var(--red)">Danger Zone</h2>
      <p style="font-size:13px;color:var(--text-muted);margin-bottom:12px">Wipe all Firestore data. Cannot be undone.</p>
      <button class="btn btn-danger btn-sm" id="btnWipeAll">🗑 Wipe All Data</button>
    </div>
  `);

  // --- Event form builder ---
  function buildEventForm(existing) {
    const ev = existing || { name: '', date: '', order: events.length + 1, type: 'competition', completed: false, men: [], women: [] };
    return `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px">
        <div class="form-group">
          <label style="font-size:12px;color:var(--text-muted)">Event Name</label>
          <input type="text" id="efName" value="${UI.esc(ev.name)}" placeholder="e.g. Bells Beach Pro" maxlength="80" />
        </div>
        <div class="form-group">
          <label style="font-size:12px;color:var(--text-muted)">Date</label>
          <input type="date" id="efDate" value="${UI.esc(ev.date || '')}" />
        </div>
        <div class="form-group">
          <label style="font-size:12px;color:var(--text-muted)">Order #</label>
          <input type="number" id="efOrder" value="${ev.order || 1}" min="1" />
        </div>
        <div class="form-group">
          <label style="font-size:12px;color:var(--text-muted)">Type</label>
          <select id="efType">
            <option value="competition" ${ev.type === 'competition' ? 'selected' : ''}>Competition</option>
            <option value="season" ${ev.type === 'season' ? 'selected' : ''}>Season Bonus</option>
          </select>
        </div>
      </div>
      <label style="display:flex;align-items:center;gap:8px;font-size:13px;margin-bottom:12px;cursor:pointer">
        <input type="checkbox" id="efCompleted" ${ev.completed ? 'checked' : ''} />
        Completed (results locked in)
      </label>
      <div class="form-group" style="margin-bottom:10px">
        <label style="font-size:12px;color:var(--text-muted)">Men's Results (JSON) — <code>[{"rank":1,"name":"…","country":"BRA"}, …]</code></label>
        <textarea class="admin-textarea" id="efMen" style="min-height:100px">${ev.men && ev.men.length ? JSON.stringify(ev.men, null, 2) : ''}</textarea>
      </div>
      <div class="form-group" style="margin-bottom:12px">
        <label style="font-size:12px;color:var(--text-muted)">Women's Results (JSON)</label>
        <textarea class="admin-textarea" id="efWomen" style="min-height:80px">${ev.women && ev.women.length ? JSON.stringify(ev.women, null, 2) : ''}</textarea>
      </div>`;
  }

  // `existing` only carries through the fields the form doesn't expose, so an
  // admin edit doesn't wipe the scraper-supplied WSL status.
  function readEventForm(existing) {
    const name      = document.getElementById('efName')?.value.trim();
    const date      = document.getElementById('efDate')?.value.trim();
    const order     = parseInt(document.getElementById('efOrder')?.value) || 1;
    const type      = document.getElementById('efType')?.value || 'competition';
    const completed = document.getElementById('efCompleted')?.checked || false;
    let men = [], women = [];
    try { men   = JSON.parse(document.getElementById('efMen')?.value.trim()  || '[]'); } catch(e) { throw new Error('Men JSON: ' + e.message); }
    try { women = JSON.parse(document.getElementById('efWomen')?.value.trim() || '[]'); } catch(e) { throw new Error('Women JSON: ' + e.message); }
    if (!name) throw new Error('Event name is required');
    const status = existing?.status || (completed ? 'over' : 'upcoming');
    return { name, date, order, type, status, completed, men, women };
  }

  function slugify(name) {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + Date.now();
  }

  // Add new event
  document.getElementById('btnAddEvent')?.addEventListener('click', () => {
    const form = document.getElementById('newEventForm');
    if (form.style.display !== 'none') { form.style.display = 'none'; return; }
    form.innerHTML = buildEventForm(null) + `
      <div style="display:flex;gap:8px">
        <button class="btn btn-primary btn-sm" id="btnSaveNewEvent">💾 Save Event</button>
        <button class="btn btn-secondary btn-sm" id="btnCancelNewEvent">Cancel</button>
      </div>`;
    form.style.display = 'block';

    document.getElementById('btnCancelNewEvent')?.addEventListener('click', () => { form.style.display = 'none'; });
    document.getElementById('btnSaveNewEvent')?.addEventListener('click', async () => {
      try {
        const data = readEventForm();
        const id   = slugify(data.name);
        await Events.save(id, data);
        UI.toast('✅ Event saved');
        viewAdmin();
      } catch(e) { UI.toast('❌ ' + e.message); }
    });
  });

  // Edit existing event
  document.querySelectorAll('.btn-ev-edit').forEach(btn => {
    btn.addEventListener('click', () => {
      const id    = btn.dataset.id;
      const ev    = events.find(e => e.id === id);
      const formEl = document.getElementById('evform-' + id);
      if (!formEl) return;
      if (formEl.style.display !== 'none') { formEl.style.display = 'none'; return; }
      formEl.innerHTML = buildEventForm(ev) + `
        <div style="display:flex;gap:8px">
          <button class="btn btn-primary btn-sm" id="btnSaveEv-${UI.esc(id)}">💾 Save</button>
          <button class="btn btn-secondary btn-sm" id="btnCancelEv-${UI.esc(id)}">Cancel</button>
        </div>`;
      formEl.style.display = 'block';

      document.getElementById('btnCancelEv-' + id)?.addEventListener('click', () => { formEl.style.display = 'none'; });
      document.getElementById('btnSaveEv-' + id)?.addEventListener('click', async () => {
        try {
          const data = readEventForm(ev);
          await Events.save(id, data);
          UI.toast('✅ Event updated');
          viewAdmin();
        } catch(e) { UI.toast('❌ ' + e.message); }
      });
    });
  });

  // Delete event
  document.querySelectorAll('.btn-ev-delete').forEach(btn => {
    btn.addEventListener('click', () => {
      UI.confirm('Delete event', `Remove "${btn.dataset.name}"?`, async () => {
        await Events.remove(btn.dataset.id);
        UI.toast('Event deleted');
        viewAdmin();
      });
    });
  });

  document.getElementById('btnLogout')?.addEventListener('click', () => {
    Storage.clearAdmin();
    UI.toast('Logged out of admin');
    Router.navigate('/');
  });

  // World rankings overrides
  document.getElementById('btnSaveMen')?.addEventListener('click', async () => {
    try {
      const data = JSON.parse(document.getElementById('menOverrideInput').value.trim());
      if (!Array.isArray(data)) throw new Error('Must be an array');
      await Rankings.setOverride('men', data);
      UI.toast(`✅ Men override saved (${data.length} entries)`);
      viewAdmin();
    } catch(e) { UI.toast('❌ Invalid JSON: ' + e.message); }
  });

  document.getElementById('btnClearMen')?.addEventListener('click', async () => {
    await Rankings.clearOverride('men');
    UI.toast('Men override cleared');
    viewAdmin();
  });

  document.getElementById('btnSaveWomen')?.addEventListener('click', async () => {
    try {
      const data = JSON.parse(document.getElementById('womenOverrideInput').value.trim());
      if (!Array.isArray(data)) throw new Error('Must be an array');
      await Rankings.setOverride('women', data);
      UI.toast(`✅ Women override saved (${data.length} entries)`);
      viewAdmin();
    } catch(e) { UI.toast('❌ Invalid JSON: ' + e.message); }
  });

  document.getElementById('btnClearWomen')?.addEventListener('click', async () => {
    await Rankings.clearOverride('women');
    UI.toast('Women override cleared');
    viewAdmin();
  });

  document.getElementById('btnWipeAll')?.addEventListener('click', () => {
    UI.confirm('Wipe all data', 'This deletes every participant, all picks, overrides and event edits for everyone. There is no undo.', async () => {
      const { db, collection, getDocs, deleteDoc, doc } = await import('./firebase.js');
      for (const cname of ['participants','predictions','overrides','events']) {
        const snap = await getDocs(collection(db, cname));
        await Promise.all(snap.docs.map(d => deleteDoc(doc(db, cname, d.id))));
      }
      Data.invalidate();
      UI.toast('All data wiped');
      Router.navigate('/');
    }, { confirmLabel: 'Wipe everything', typeToConfirm: 'WIPE' });
  });
}

/* ============================================================
   BOOTSTRAP
   ============================================================ */
UI.initNavBurger();

const go = fn => params => { _route++; window.scrollTo(0, 0); fn(params); };

// Coming back to the tab after a while: quietly fetch fresh data.
document.addEventListener('visibilitychange', () => {
  const snap = Data.peek();
  if (document.visibilityState === 'visible' && snap && Date.now() - snap.fetchedAt > 60 * 1000 && !location.hash.startsWith('#/admin')) {
    Data.invalidate();
    refreshView();
  }
});

Router
  .on('/',                 go(() => viewDashboard()))
  .on('/standings',        go(() => viewStandings()))
  .on('/events',           go(() => viewEvents()))
  .on('/leaderboard',      go(() => viewLeaderboard()))
  .on('/rules',            go(() => viewRules()))
  .on('/participants',     go(() => viewParticipants()))
  .on('/predictions/:id',  go(params => viewPredictions(params.id)))
  .on('/admin',            go(() => viewAdmin()));

Router.start();
