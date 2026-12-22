/* ============================================================
   ui.js — Reusable DOM builders, toast, modal, countdown
   ============================================================ */
export const UI = {

  toast(msg, duration = 2800) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.remove('show'), duration);
  },

  // opts.confirmLabel — button text (default "Delete")
  // opts.typeToConfirm — a word the user must type before the button unlocks
  confirm(title, message, onConfirm, opts = {}) {
    const label = opts.confirmLabel || 'Delete';
    const word  = opts.typeToConfirm || '';
    const existing = document.getElementById('appModal');
    if (existing) existing.remove();
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.id = 'appModal';
    overlay.innerHTML = `
      <div class="modal">
        <h3>${this.esc(title)}</h3>
        <p>${this.esc(message)}</p>
        ${word ? `<div class="form-group"><label for="modalWord">Type ${this.esc(word)} to confirm</label><input type="text" id="modalWord" autocomplete="off" /></div>` : ''}
        <div class="modal-actions">
          <button class="btn btn-secondary" id="modalCancel">Cancel</button>
          <button class="btn btn-danger" id="modalConfirm" ${word ? 'disabled' : ''}>${this.esc(label)}</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    if (word) {
      const input = overlay.querySelector('#modalWord');
      input.addEventListener('input', () => {
        overlay.querySelector('#modalConfirm').disabled = input.value.trim() !== word;
      });
      input.focus();
    } else {
      overlay.querySelector('#modalCancel').focus();
    }
    overlay.querySelector('#modalCancel').addEventListener('click', close);
    overlay.querySelector('#modalConfirm').addEventListener('click', () => { close(); onConfirm(); });
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
  },

  /**
   * A PIN dialog. Resolves with the PIN, or null when cancelled.
   * opts: title, message, confirm (ask twice), check(pin, again) → error text | null
   */
  pinDialog(opts) {
    return new Promise(resolve => {
      document.getElementById('appModal')?.remove();
      const overlay = document.createElement('div');
      overlay.className = 'overlay';
      overlay.id = 'appModal';
      const field = (id, label) => `
        <div class="form-group">
          <label for="${id}">${label}</label>
          <input type="password" id="${id}" class="pin-box__input" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" />
        </div>`;
      overlay.innerHTML = `
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="pinTitle">
          <h3 id="pinTitle">🔑 ${this.esc(opts.title)}</h3>
          <p>${this.esc(opts.message)}</p>
          ${field('pinA', 'PIN')}
          ${opts.confirm ? field('pinB', 'Again') : ''}
          <div id="pinErr" class="pin-box__error" role="alert"></div>
          <div class="modal-actions">
            <button class="btn btn-secondary" id="pinCancel">Cancel</button>
            <button class="btn btn-primary" id="pinOk">${opts.confirm ? 'Set PIN' : 'OK'}</button>
          </div>
        </div>`;
      document.body.appendChild(overlay);
      const a = overlay.querySelector('#pinA');
      const b = overlay.querySelector('#pinB');
      const err = overlay.querySelector('#pinErr');
      const done = val => { overlay.remove(); document.removeEventListener('keydown', onKey); resolve(val); };
      const onKey = e => { if (e.key === 'Escape') done(null); };
      const ok = async () => {
        const problem = await opts.check(a.value.trim(), b ? b.value.trim() : undefined);
        if (!problem) { done(a.value.trim()); return; }
        err.textContent = problem;
        a.value = ''; if (b) b.value = '';
        a.focus();
      };
      document.addEventListener('keydown', onKey);
      [a, b].filter(Boolean).forEach(el => el.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); }));
      overlay.querySelector('#pinOk').addEventListener('click', ok);
      overlay.querySelector('#pinCancel').addEventListener('click', () => done(null));
      overlay.addEventListener('click', e => { if (e.target === overlay) done(null); });
      a.focus();
    });
  },

  esc(str) {
    if (!str && str !== 0) return '';
    return String(str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  },

  // Emoji flags render as bare letters on Windows, so use small flag images
  // (flagcdn.com). WSL uses its own 3-letter codes (HAW, INA, CRC, POR, RSA…).
  _ISO2: {
    USA: 'us', AUS: 'au', BRA: 'br', RSA: 'za', ZAF: 'za', JPN: 'jp', ITA: 'it',
    FRA: 'fr', PRT: 'pt', POR: 'pt', CRI: 'cr', CRC: 'cr', MAR: 'ma', NZL: 'nz',
    ESP: 'es', IDN: 'id', INA: 'id', HAW: 'us-hi', CAN: 'ca', IND: 'in',
    MEX: 'mx', ARG: 'ar', CHL: 'cl', PER: 'pe', ISR: 'il', PAN: 'pa', URU: 'uy',
    GER: 'de', GBR: 'gb', ENG: 'gb-eng', IRL: 'ie', SLV: 'sv', PHI: 'ph'
  },

  flag(code) {
    const c = (code || '').toUpperCase();
    const iso = this._ISO2[c];
    if (!iso) return c ? `<span class="flag flag--text" title="${this.esc(c)}">${this.esc(c)}</span>` : '';
    return `<img class="flag" src="https://flagcdn.com/w40/${iso}.png" alt="${this.esc(c)}" title="${this.esc(c)}" width="20" height="15" loading="lazy" />`;
  },

  /** "Apr 1, 2026" — event dates are calendar days, so format them in UTC. */
  fmtDate(iso) {
    if (!iso) return '';
    const d = new Date(iso + (iso.length === 10 ? 'T00:00:00Z' : ''));
    if (isNaN(d)) return '';
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  },

  typeBadge(event) {
    return event.type === 'season'
      ? `<span class="pill pill--bonus">🏆 Season Bonus</span>`
      : '';
  },

  rankBadge(n) {
    const cls = n <= 3 ? ` rank-badge--${n}` : '';
    return `<span class="rank-badge${cls}">${this.esc(n)}</span>`;
  },

  ordinal(n) {
    const s = ['th','st','nd','rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  },

  // `status` mirrors WSL's own schedule wording (see scripts/lib/wsl.js).
  // Only a completed event counts towards the leaderboard.
  eventStatusBadge(event) {
    if (event.completed) return `<span class="pill pill--green">✓ Completed</span>`;
    const map = {
      live:     ['● Running', 'pill--live'],
      on:       ['● Running', 'pill--live'],
      standby:  ['Standby',   'pill--yellow'],
      canceled: ['Canceled',  'pill--gray']
    };
    const [label, cls] = map[event.status] || ['Upcoming', 'pill--gray'];
    return `<span class="pill ${cls}">${this.esc(label)}</span>`;
  },

  sourceBadge(source) {
    const map = {
      override: ['override', '● Override'],
      local:    ['local',    '● Local'],
      empty:    ['local',    '● No Data']
    };
    const [cls, label] = map[source] || map.local;
    return `<span class="source-badge source-badge--${cls}"><span class="source-dot"></span>${this.esc(label)}</span>`;
  },

  rankingsTable(data, cutoff = 0) {
    if (!data || data.length === 0) {
      return `<div class="empty-state"><div class="empty-state__icon">🌊</div><div class="empty-state__title">No rankings yet</div><div class="empty-state__desc">They appear after the season's first event.</div></div>`;
    }
    const rows = data.map(s => `
      <tr class="${cutoff && s.rank <= cutoff ? 'row-top' : ''}${cutoff && s.rank === cutoff ? ' row-cut' : ''}">
        <td>${this.rankBadge(s.rank)}</td>
        <td><span class="surfer">${this.flag(s.country)}<strong>${this.esc(s.name)}</strong></span></td>
        <td class="num">${(s.points || 0).toLocaleString('en-US')}</td>
      </tr>`).join('');
    return `<div class="table-wrap"><table>
      <thead><tr><th>#</th><th>Surfer</th><th class="num">WSL Points</th></tr></thead>
      <tbody>${rows}</tbody></table></div>`;
  },

  _pickRows(picks) {
    const Scoring = window._Scoring;
    if (!picks || picks.length === 0) return '<tr><td colspan="4" class="muted-cell">No picks</td></tr>';
    return picks.map(pick => {
      const cls = Scoring.classify(pick.points, pick.maxPoints);
      const actualLabel = pick.actualRank ? `#${pick.actualRank}` : `<span class="text-dim">outside</span>`;
      return `<tr class="pick-${cls}"><td>${this.esc(pick.name || '—')}</td><td class="text-muted">${this.ordinal(pick.predictedRank)}</td><td>${actualLabel}</td><td class="score-${cls}">${pick.points} pt${pick.points !== 1 ? 's' : ''}</td></tr>`;
    }).join('');
  },

  _pickTable(score, menLabel = '🏄 Men — Top 5', womenLabel = '🏄‍♀️ Women — Top 3') {
    return `<div class="table-wrap"><table>
      <thead><tr><th>Surfer</th><th>Predicted</th><th>Actual</th><th>Points</th></tr></thead>
      <tbody>
        <tr><td colspan="4" class="section-cell">${menLabel}</td></tr>
        ${this._pickRows(score.men)}
        <tr><td colspan="4" class="section-cell">${womenLabel}</td></tr>
        ${this._pickRows(score.women)}
      </tbody></table></div>`;
  },

  breakdownTable(score) {
    return `<div class="breakdown">${this._pickTable(score)}</div>`;
  },

  eventBreakdownSections(eventScores) {
    if (!eventScores || eventScores.length === 0) return '';
    return eventScores.map(({ event, score }) => {
      const tableId = `evtable-${this.esc(event.id)}`;
      const carried = score.carriedFrom
        ? ` <span class="ev-section__carried" title="No picks for this event — these picks carried over">↺ ${this.esc(score.carriedFrom.type === 'season' ? 'season picks' : score.carriedFrom.name)}</span>`
        : '';
      return `
        <div class="ev-section">
          <button type="button" class="ev-section__head" data-ev-toggle="${tableId}" aria-expanded="false">
            <span class="ev-section__name">${this.esc(event.name)} ${this.typeBadge(event)}${carried}</span>
            <span class="ev-section__pts">${score.total} pts</span>
            <span class="chev" aria-hidden="true">⌄</span>
          </button>
          <div id="${tableId}" hidden>${this._pickTable(score, '🏄 Men', '🏄‍♀️ Women')}</div>
        </div>`;
    }).join('');
  },

  /** Wire every [data-ev-toggle] / [data-body-toggle] button inside root. */
  bindToggles(root = document) {
    root.querySelectorAll('[data-ev-toggle], [data-body-toggle]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const target = document.getElementById(btn.dataset.evToggle || btn.dataset.bodyToggle);
        if (!target) return;
        target.hidden = !target.hidden;
        btn.setAttribute('aria-expanded', String(!target.hidden));
      });
    });
  },

  /** "3d 4h" · "4h 12m" · "12m 05s" */
  fmtDuration(ms) {
    if (!(ms > 0)) return '0m';
    const d = Math.floor(ms / 86400000);
    const h = Math.floor((ms % 86400000) / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    if (d > 0) return `${d}d ${h}h`;
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m ${String(s).padStart(2, '0')}s`;
  },

  startCountdown(elementId, msRemaining, onExpire) {
    this.stopCountdown();
    // Measured against the clock, so a phone that sleeps doesn't drift.
    const end = Date.now() + msRemaining;
    const update = () => {
      const el = document.getElementById(elementId);
      if (!el) { this.stopCountdown(); return; }
      const remaining = end - Date.now();
      if (remaining <= 0) { el.textContent = 'Locked'; this.stopCountdown(); if (onExpire) onExpire(); return; }
      el.textContent = this.fmtDuration(remaining);
    };
    update();
    this._countdownTimer = setInterval(update, 1000);
  },

  stopCountdown() {
    if (this._countdownTimer) { clearInterval(this._countdownTimer); this._countdownTimer = null; }
  },

  initNavBurger() {
    const burger = document.getElementById('navBurger');
    const links  = document.getElementById('navLinks');
    if (!burger || !links) return;
    const set = open => { links.classList.toggle('open', open); burger.setAttribute('aria-expanded', String(open)); };
    burger.addEventListener('click', () => set(!links.classList.contains('open')));
    links.querySelectorAll('.nav__link').forEach(a => a.addEventListener('click', () => set(false)));
  }
};
