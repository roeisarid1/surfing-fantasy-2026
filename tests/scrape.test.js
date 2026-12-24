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

const { rankingsBelongToSeason, mergeRoster } = require('../scripts/scrape-wsl.js');

test("last season's rankings are not taken for a season that hasn't started", () => {
  const upcoming = [sched(1, 'One', 'upcoming'), sched(2, 'Two', 'upcoming')];
  assert.equal(rankingsBelongToSeason(upcoming, athletes([res(5), res(5)])), false);
  const started = [sched(1, 'One', 'over'), sched(2, 'Two', 'upcoming')];
  assert.equal(rankingsBelongToSeason(started, athletes([res(5), []])), true);
  assert.equal(rankingsBelongToSeason(started, athletes([res(5), res(5)])), false);
});

test('2026 aliases are not reused for later seasons; known ids survive a new slug or a rename', () => {
  const gc = { number: 3, name: 'Bonsoy Gold Coast Pro', slug: 'bonsoy-gold-coast-pro', date: '2027-04-24', status: 'upcoming', completed: false };
  const s = buildSeason([gc], athletes([[]]), athletes([[]]), [], 2027);
  assert.equal(s[0].id, 'bonsoy-gold-coast-pro-2027');
  // Sponsor rename, same slot and date → same id.
  const renamed = buildSeason([{ ...gc, name: 'Gold Coast Pro', slug: null }], athletes([[]]), athletes([[]]), s, 2027);
  assert.equal(renamed[0].id, 'bonsoy-gold-coast-pro-2027');
});

test('the pick pool only grows', () => {
  const out = mergeRoster([{ name: 'A', country: 'AUS' }], [{ name: 'a', country: 'AUS' }, { name: 'B', country: 'BRA', rank: 1 }]);
  assert.deepEqual(out, [{ name: 'A', country: 'AUS' }, { name: 'B', country: 'BRA' }]);
});

test('a placeholder event keeps its id when the real event takes its slot (new name and date)', () => {
  const existing = [{ id: 'ct-event-01-2027', name: 'CT Event 1', order: 1, date: '2027-03-01', type: 'competition' }];
  const s = buildSeason([{ number: 1, name: 'Real Pro', slug: 'real-pro', date: '2027-03-05', status: 'upcoming', completed: false }],
    athletes([[]]), athletes([[]]), existing, 2027);
  assert.equal(s.find(e => e.type === 'competition').id, 'ct-event-01-2027');
});

test('the 30-minute scrape runs only around an event', () => {
  const { eventWindowOpen } = require('../scripts/scrape-wsl.js');
  const now = new Date('2027-03-24T20:00:00Z');
  const ev = (o) => ({ type: 'competition', completed: false, status: 'upcoming', date: '2027-06-01', ...o });
  assert.equal(eventWindowOpen([ev({})], now), false);
  assert.equal(eventWindowOpen([ev({ date: '2027-03-25' })], now), true);        // starts tomorrow
  assert.equal(eventWindowOpen([ev({ status: 'standby', date: '2027-03-10' })], now), true);
  assert.equal(eventWindowOpen([ev({ date: '2027-03-10', completed: true, status: 'over' })], now), false);
  assert.equal(eventWindowOpen([ev({ date: '2027-03-25', type: 'season' })], now), false);
});
