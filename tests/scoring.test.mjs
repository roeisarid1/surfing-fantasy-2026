// Scoring rules — run with `node --test`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Scoring } from '../js/scoring.js';

const r = (rank, name) => ({ rank, name, country: 'XXX' });

// A typical WSL finish: tied 3rds and four tied 5ths.
const event = {
  id: 'ev1', type: 'competition', completed: true,
  men: [r(1, 'A'), r(2, 'B'), r(3, 'C'), r(3, 'D'), r(5, 'E'), r(5, 'F'), r(5, 'G'), r(5, 'H'), r(9, 'I')],
  women: [r(1, 'a'), r(2, 'b'), r(3, 'c'), r(3, 'd'), r(5, 'e')]
};
const bonus = {
  id: 'bonus', type: 'season', completed: true,
  men: [r(1, 'A'), r(2, 'B'), r(3, 'C'), r(4, 'D'), r(5, 'E'), r(6, 'F')],
  women: [r(1, 'a'), r(2, 'b'), r(3, 'c'), r(4, 'd')]
};

test('perfect per-event picks score the exact column for every slot', () => {
  const s = Scoring.scoreParticipantForEvent({ men: ['A', 'B', 'C', 'D', 'E'], women: ['a', 'b', 'c'] }, event);
  // 4th predicted is tiered to 3rd, so D (#3) is exact at the 3rd-tier value.
  assert.deepEqual(s.men.map(p => p.points), [10, 8, 7, 7, 5]);
  assert.deepEqual(s.women.map(p => p.points), [8, 6, 5]);
  assert.equal(s.total, 37 + 19);
});

test('per-event tiers: #6 for a 5th pick is exact, #9 is outside', () => {
  const s = Scoring.scoreParticipantForEvent({ men: ['x', 'x2', 'x3', 'x4', 'F'], women: [] }, event);
  assert.equal(s.men[4].points, 5);
  const t = Scoring.scoreParticipantForEvent({ men: ['x', 'x2', 'x3', 'x4', 'I'], women: [] }, event);
  assert.equal(t.men[4].points, 0);
  assert.equal(t.men[4].actualRank, 9);
});

test('off-by distances follow the matrix', () => {
  // Predicted 1st, finished #2 → off by 1 → 7. Predicted 4th, finished #2 → tier 3 vs 2 → 4.
  const s = Scoring.scoreParticipantForEvent({ men: ['B', 'x', 'x', 'B2', 'x'], women: [] },
    { ...event, men: [...event.men, r(2, 'B2')] });
  assert.equal(s.men[0].points, 7);
  assert.equal(s.men[3].points, 4);
});

test('names match case- and whitespace-insensitively', () => {
  const s = Scoring.scoreParticipantForEvent({ men: ['  a '], women: [] }, event);
  assert.equal(s.men[0].points, 10);
});

test('season bonus uses raw, unique ranks (no tiers)', () => {
  const s = Scoring.scoreParticipantForEvent({ men: ['A', 'B', 'C', 'D', 'E'], women: ['a', 'b', 'c'] }, bonus);
  assert.deepEqual(s.men.map(p => p.points), [40, 32, 28, 24, 20]);
  assert.deepEqual(s.women.map(p => p.points), [32, 24, 20]);
  // #6 is outside the top 5 in the bonus, even though it would be tier 5 per event.
  const t = Scoring.scoreParticipantForEvent({ men: ['x', 'x', 'x', 'x', 'F'], women: [] }, bonus);
  assert.equal(t.men[4].points, 0);
});

test('no predictions scores zero', () => {
  assert.equal(Scoring.scoreParticipantForEvent(null, event).total, 0);
});

const people = [
  { id: '1', name: 'Zed' }, { id: '2', name: 'Amy' }, { id: '3', name: 'NoPicks' }
];
const preds = {
  '1': { men: ['A', 'B', 'C', 'D', 'E'], women: ['a', 'b', 'c'] },
  '2': { men: ['A', 'B', 'C', 'D', 'E'], women: ['a', 'b', 'c'] }
};
const upcoming = { id: 'up', type: 'competition', completed: false, men: [], women: [] };

test('leaderboard: ties share a rank and sort by name; uncompleted events ignored', () => {
  const lb = Scoring.buildCumulativeLeaderboard(people, preds, [event, upcoming]);
  assert.deepEqual(lb.map(x => x.participant.name), ['Amy', 'Zed', 'NoPicks']);
  assert.deepEqual(lb.map(x => x.displayRank), [1, 1, 3]);
  assert.equal(lb[0].eventScores.length, 1);
});

test('season race accumulates per event and ranks each step', () => {
  const lb = Scoring.buildCumulativeLeaderboard(people,
    { ...preds, '2': { men: ['I', 'x', 'x', 'x', 'x'], women: [] } }, [event, bonus]);
  const race = Scoring.buildSeasonRace(lb);
  assert.equal(race.events.length, 2);
  assert.equal(race.series.length, 2);           // NoPicks excluded
  const zed = race.series.find(s => s.participant.name === 'Zed');
  assert.deepEqual(zed.cumulative, [56, 56 + 220]);   // bonus: 144 men + 76 women
  assert.deepEqual(zed.ranks, [1, 1]);
});

test('season summary names the champion, margin and bonus winner', () => {
  const lb = Scoring.buildCumulativeLeaderboard(people,
    { ...preds, '2': { men: ['I', 'x', 'x', 'x', 'x'], women: [] } }, [event, bonus]);
  const s = Scoring.buildSeasonSummary(lb, [event, bonus]);
  assert.equal(s.champion.participant.name, 'Zed');
  assert.equal(s.margin, 276);                         // Amy scored nothing
  assert.equal(s.bonusWinner.participant.name, 'Zed');
  assert.equal(s.worldChamps.men.name, 'A');
  assert.equal(s.mostWins.count, 1);
  assert.equal(Scoring.isSeasonComplete([event, bonus]), true);
  assert.equal(Scoring.isSeasonComplete([event, { ...bonus, completed: false }]), false);
});

test('bad pick data scores nothing instead of breaking the table', () => {
  const s = Scoring.scoreParticipantForEvent({ men: [1, null, 'A', { x: 1 }, 'B'], women: ['a', 7, 'b'] }, event);
  assert.equal(s.men[0].points, 0);
  assert.ok(s.total > 0);
});

test('the same surfer twice in one list scores once', () => {
  const once = Scoring.scoreParticipantForEvent({ men: ['A', '', '', '', ''], women: ['', '', ''] }, event).total;
  const twice = Scoring.scoreParticipantForEvent({ men: ['A', 'a ', '', '', ''], women: ['', '', ''] }, event).total;
  assert.equal(twice, once);
});
