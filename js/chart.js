/* ============================================================
   chart.js — "Season race": cumulative fantasy points per event.

   Plain SVG, no library. Lines are 2px, ends are direct-labelled,
   a crosshair snaps to the nearest event and one tooltip lists
   every participant there. Names are inserted with textContent.
   The points-by-event table next to it is the chart's table view.
   ============================================================ */

const SVG = 'http://www.w3.org/2000/svg';

// Categorical slots in fixed order (validated: adjacent CVD ΔE ≥ 11.8 on white).
// Colour follows the participant (join order), never their rank.
export const SERIES_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];

// By name, not id, so every season's calendar gets the same short labels.
const SHORT = [
  [/bells/i, 'Bells'], [/margaret/i, 'Margs'], [/gold coast/i, 'Gold Coast'],
  [/new zealand/i, 'NZ'], [/el salvador/i, 'El Salvador'], [/rio/i, 'Rio'],
  [/tahiti|teahupo/i, 'Tahiti'], [/fiji/i, 'Fiji'], [/trestles/i, 'Trestles'],
  [/portugal|peniche|meo/i, 'Portugal'], [/philippines|siargao/i, 'Philippines'],
  [/pipe/i, 'Pipe'], [/abu dhabi/i, 'Abu Dhabi'], [/s[aã]o paulo/i, 'São Paulo'],
  [/j-?bay|jeffreys/i, 'J-Bay'], [/snapper/i, 'Snapper'], [/saquarema/i, 'Rio']
];

/** Short label for an event — for axes and narrow table headers. */
export function shortEventName(event) {
  if (event.type === 'season') return 'Bonus';
  const hit = SHORT.find(([re]) => re.test(event.name || ''));
  if (hit) return hit[1];
  const words = (event.name || '').replace(/\b(Pro|Masters|Open)\b/g, '').trim().split(/\s+/);
  return words.slice(-2).join(' ') || event.name;
}

function el(name, attrs = {}, parent) {
  const n = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}

function niceMax(v) {
  if (v <= 0) return 10;
  const step = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * step >= v) return m * step;
  return 10 * step;
}

/**
 * Renders the race into `host`. `race` comes from Scoring.buildSeasonRace;
 * `colorOf(participantId)` gives each participant's stable colour.
 */
export function renderSeasonRace(host, race, colorOf) {
  if (!race.events.length || !race.series.length) { host.textContent = ''; return; }
  draw(host, race, colorOf);
  // Drawn at the real pixel width (so text stays legible on phones); redraw on resize.
  let lastW = host.clientWidth, timer;
  const ro = new ResizeObserver(() => {
    if (!host.isConnected) { ro.disconnect(); return; }
    if (Math.abs(host.clientWidth - lastW) < 8) return;
    lastW = host.clientWidth;
    clearTimeout(timer);
    timer = setTimeout(() => draw(host, race, colorOf), 120);
  });
  ro.observe(host);
}

function draw(host, race, colorOf) {
  host.textContent = '';
  const W = Math.max(300, Math.round(host.clientWidth || 760));
  const narrow = W < 560;
  const H = narrow ? 300 : 340;
  const M = { top: 16, right: narrow ? 96 : 128, bottom: narrow ? 30 : 46, left: narrow ? 34 : 44 };
  const iw = W - M.left - M.right, ih = H - M.top - M.bottom;
  const n = race.events.length;
  const yMax = niceMax(Math.max(...race.series.map(s => s.cumulative[n - 1])));
  const x = i => M.left + (n === 1 ? iw / 2 : (i * iw) / (n - 1));
  const y = v => M.top + ih - (v / yMax) * ih;

  const wrap = document.createElement('div');
  wrap.className = 'race';
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'race__svg', role: 'img', tabindex: '0',
    'aria-label': 'Season race: cumulative fantasy points after each event. Use arrow keys to step through events.' });
  wrap.appendChild(svg);

  // Grid + y axis (recessive)
  const ticks = [1.2, 1.5, 3, 6].some(m => Math.abs(yMax / Math.pow(10, Math.floor(Math.log10(yMax))) - m) < 1e-9) ? 3 : 4;
  for (let t = 0; t <= ticks; t++) {
    const v = (yMax / ticks) * t;
    el('line', { x1: M.left, x2: M.left + iw, y1: y(v), y2: y(v), class: t === 0 ? 'race__base' : 'race__grid' }, svg);
    el('text', { x: M.left - 8, y: y(v) + 4, class: 'race__tick', 'text-anchor': 'end' }, svg).textContent = String(v);
  }

  // X labels — two staggered rows when wide; on phones every k-th event
  // (and always the last), so neighbouring names never collide.
  const spacing = n > 1 ? iw / (n - 1) : iw;
  const every = narrow ? Math.max(1, Math.ceil(64 / spacing)) : 1;
  race.events.forEach((ev, i) => {
    const isLast = i === n - 1;
    if (!isLast && (i % every !== 0 || (narrow && n - 1 - i < every))) return;
    const yPos = narrow ? H - 8 : (i % 2 ? H - 6 : H - 22);
    const t = el('text', { x: x(i), y: yPos, class: 'race__xlabel', 'text-anchor': isLast && narrow ? 'end' : 'middle' }, svg);
    t.textContent = shortEventName(ev);
  });

  // Lines + end markers
  for (const s of race.series) {
    const color = colorOf(s.participant.id);
    const d = s.cumulative.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
    el('path', { d, class: 'race__line', stroke: color }, svg);
    el('circle', { cx: x(n - 1), cy: y(s.cumulative[n - 1]), r: 4, fill: color, class: 'race__end' }, svg);
  }

  // Direct end labels, nudged apart so they never overlap (≥ 15px).
  const labels = race.series
    .map(s => ({ s, want: y(s.cumulative[n - 1]) }))
    .sort((a, b) => a.want - b.want);
  const GAP = 15;
  labels.forEach((l, i) => { l.y = Math.max(l.want, i ? labels[i - 1].y + GAP : M.top); });
  for (let i = labels.length - 2; i >= 0; i--) labels[i].y = Math.min(labels[i].y, labels[i + 1].y - GAP);
  for (const l of labels) {
    const t = el('text', { x: x(n - 1) + 8, y: l.y + 4, class: 'race__endlabel' }, svg);
    const name = el('tspan', {}, t); name.textContent = l.s.participant.name;
    const val = el('tspan', { class: 'race__endval', dx: 6 }, t); val.textContent = String(l.s.cumulative[n - 1]);
  }

  // Crosshair + tooltip
  const cross = el('line', { y1: M.top, y2: M.top + ih, class: 'race__cross', visibility: 'hidden' }, svg);
  const dots = race.series.map(s => el('circle', { r: 4.5, fill: colorOf(s.participant.id), class: 'race__dot', visibility: 'hidden' }, svg));
  const hit = el('rect', { x: M.left - 12, y: M.top, width: iw + 24, height: ih, fill: 'transparent' }, svg);

  const tip = document.createElement('div');
  tip.className = 'race__tip';
  tip.hidden = true;
  wrap.appendChild(tip);

  let current = -1;
  function show(i) {
    current = i;
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i));
    cross.setAttribute('visibility', 'visible');
    race.series.forEach((s, k) => {
      dots[k].setAttribute('cx', x(i)); dots[k].setAttribute('cy', y(s.cumulative[i]));
      dots[k].setAttribute('visibility', 'visible');
    });

    tip.textContent = '';
    const head = document.createElement('div');
    head.className = 'race__tiphead';
    head.textContent = race.events[i].name;
    tip.appendChild(head);
    [...race.series].sort((a, b) => b.cumulative[i] - a.cumulative[i]).forEach(s => {
      const row = document.createElement('div');
      row.className = 'race__tiprow';
      const key = document.createElement('span');
      key.className = 'race__key';
      key.style.background = colorOf(s.participant.id);
      const val = document.createElement('strong');
      val.textContent = String(s.cumulative[i]);
      const gain = document.createElement('span');
      gain.className = 'race__gain';
      gain.textContent = `+${s.points[i]}`;
      const name = document.createElement('span');
      name.textContent = s.participant.name;
      row.append(key, val, gain, name);
      tip.appendChild(row);
    });
    tip.hidden = false;
    // Position: follow the crosshair, flip to the left past the middle.
    const box = svg.getBoundingClientRect();
    const px = (x(i) / W) * box.width;
    const right = px > box.width / 2;
    tip.style.left = right ? '' : `${px + 14}px`;
    tip.style.right = right ? `${box.width - px + 14}px` : '';
  }
  function hide() {
    current = -1;
    cross.setAttribute('visibility', 'hidden');
    dots.forEach(d => d.setAttribute('visibility', 'hidden'));
    tip.hidden = true;
  }

  hit.addEventListener('pointermove', e => {
    const box = svg.getBoundingClientRect();
    const sx = ((e.clientX - box.left) / box.width) * W;
    const i = Math.round(((sx - M.left) / iw) * (n - 1));
    show(Math.max(0, Math.min(n - 1, i)));
  });
  hit.addEventListener('pointerleave', hide);
  svg.addEventListener('focus', () => show(n - 1));
  svg.addEventListener('blur', hide);
  svg.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const i = current < 0 ? n - 1 : current + (e.key === 'ArrowRight' ? 1 : -1);
      show(Math.max(0, Math.min(n - 1, i)));
    } else if (e.key === 'Escape') hide();
  });

  // Legend (line keys, mirrors the marks)
  const legend = document.createElement('div');
  legend.className = 'race__legend';
  for (const s of race.series) {
    const item = document.createElement('span');
    item.className = 'race__legenditem';
    const key = document.createElement('span');
    key.className = 'race__key';
    key.style.background = colorOf(s.participant.id);
    item.append(key, document.createTextNode(s.participant.name));
    legend.appendChild(item);
  }

  host.append(legend, wrap);
}
