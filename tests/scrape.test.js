// Season-file assembly in the scraper — run with `node --test`.
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSeason, SEASON_BONUS_ID } = require('../scripts/scrape-wsl.js');

const sched = (number, name, status) => ({
  number, name, slug: name.toLowerCase().replace(/\s+/g, '-'), date: '2026-01-0' + number,
  status, completed: status === 'over'
});
const res = (n) => Array.from({ length: n }, (_, i) => ({ rank: i + 1, name: 'S' + i, country: 'AUS' }));
const athletes = (perEvent) => ({
  placesByEvent: perEvent,
  standings: res(6).map(s => ({ ...s, points: 1000 }))
});

test('bonus completes once every event is over', () => {
  const s = buildSeason([sched(1, 'One', 'over'), sched(2, 'Two', 'over')],
    athletes([res(5), res(5)]), athletes([res(3), res(3)]), []);
  const bonus = s.find(e => e.id === SEASON_BONUS_ID);
  assert.equal(bonus.completed, true);
  assert.equal(bonus.type, 'season');
});

test('bonus waits while an event is still upcoming', () => {
  const s = buildSeason([sched(1, 'One', 'over'), sched(2, 'Two', 'upcoming')],
    athletes([res(5), []]), athletes([res(3), []]), []);
  assert.equal(s.find(e => e.id === SEASON_BONUS_ID).completed, false);
});

test('an event marked Completed without results is not scored', () => {
  const s = buildSeason([sched(1, 'One', 'over')], athletes([[]]), athletes([[]]), []);
  assert.equal(s[0].completed, false);
});

test('an event dropped from the calendar before it ran is canceled and does not block the bonus', () => {
  const existing = [{ id: 'gone-2026', name: 'Gone', order: 3, type: 'competition', status: 'upcoming', completed: false, men: [], women: [] }];
  const s = buildSeason([sched(1, 'One', 'over')], athletes([res(5)]), athletes([res(3)]), existing);
  assert.equal(s.find(e => e.id === 'gone-2026').status, 'canceled');
  assert.equal(s.find(e => e.id === SEASON_BONUS_ID).completed, true);
});

test('an event dropped from the calendar after it was scored is kept as-is', () => {
  const existing = [{ id: 'old-2026', name: 'Old', order: 3, type: 'competition', status: 'over', completed: true, men: res(5), women: res(3) }];
  const s = buildSeason([sched(1, 'One', 'over')], athletes([res(5)]), athletes([res(3)]), existing);
  const old = s.find(e => e.id === 'old-2026');
  assert.equal(old.completed, true);
  assert.equal(old.men.length, 5);
});
