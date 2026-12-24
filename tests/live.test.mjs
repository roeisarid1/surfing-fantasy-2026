import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scoring } from '../js/scoring.js';

const men = ['A', 'B', 'C', 'D', 'E'];
const women = ['V', 'W', 'X'];
const picks = { men, women };
const ev = (m, w, extra = {}) => ({ id: 'x', type: 'competition', status: 'live', completed: false, men: m, women: w, ...extra });
const finals = scores => scores.reduce((s, p) => s + p.points, 0);

test('isLive: running or on a lay day, not over, never the season bonus', () => {
  assert.equal(Scoring.isLive(ev([], [])), true);
  assert.equal(Scoring.isLive(ev([], [], { status: 'standby' })), true);
  assert.equal(Scoring.isLive(ev([], [], { status: 'upcoming' })), false);
  assert.equal(Scoring.isLive(ev([], [], { completed: true, status: 'over' })), false);
  assert.equal(Scoring.isLive({ type: 'season', status: 'live' }), false);
});

test('before any result: nothing certain, a perfect card still possible', () => {
  const s = Scoring.liveEventScore(picks, ev([], []));
  assert.equal(s.min, 0);
  assert.equal(s.max, 10 + 8 + 7 + 7 + 5 + 8 + 6 + 5);   // 4th predicted = 3rd tier, ties allow both
  assert.equal(s.alive, 8);
  assert.equal(s.total, 8);
});

test('a surfer who lost is out with final points; the rest stay in', () => {
  // E lost in the quarters (5th): predicted 5th → exact, 5 pts. Someone else lost in the round of 16.
  const s = Scoring.liveEventScore(picks, ev([{ name: 'E', rank: 5 }, { name: 'Z', rank: 9 }], []));
  const e = s.men[4];
  assert.equal(e.state, 'out');
  assert.equal(e.actualRank, 5);
  assert.equal(e.points, 5);
  assert.equal(s.men[0].state, 'in');
  assert.equal(s.men[0].best, 10);
  // Someone is already 5th, so the quarters are on: A–D finish 5th or better,
  // and 5th has room for only three of them. Worst case: A 3rd (5), B–D 5th (2+1+1), plus E's 5.
  assert.equal(s.min, 5 + 2 + 1 + 1 + 5);
  assert.equal(s.alive, 7);
});

test('the final: both finalists are mine, so one of them takes 1st — points are locked in', () => {
  const m = [
    { name: 'C', rank: 3 }, { name: 'Q', rank: 3 },
    { name: 'D', rank: 5 }, { name: 'E', rank: 5 }, { name: 'R', rank: 5 }, { name: 'S', rank: 5 }
  ];
  const s = Scoring.liveEventScore({ men, women: [] }, ev(m, []));
  // A & B are the finalists: A1 B2 → 10+8, or B1 A2 → 5+7. C 3rd exact 7, D (4th = 3rd tier) got 5th → 2, E 5th exact → 5.
  assert.equal(s.min, 5 + 7 + 7 + 2 + 5);
  assert.equal(s.max, 10 + 8 + 7 + 2 + 5);
});

test('a round still being surfed: a surfer still in can still lose in it', () => {
  // Round of 16 half done: four 9ths so far.
  const m = ['P', 'Q', 'R', 'S'].map(name => ({ name, rank: 9 }));
  const s = Scoring.liveEventScore({ men: ['A'], women: [] }, ev(m, []));
  assert.equal(s.min, 0);
  assert.equal(s.max, 10);
  // Round of 16 complete: A is in the quarters, so at worst 5th.
  const full = ['P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W'].map(name => ({ name, rank: 9 }));
  const t = Scoring.liveEventScore({ men: ['A'], women: [] }, ev(full, []));
  assert.equal(t.min, 3);   // predicted 1st, finished 5th: 3 tiers away
});

test('the same surfer twice scores once, live too', () => {
  const s = Scoring.liveEventScore({ men: ['A', 'A', '', 'B', 'C'], women: [] }, ev([{ name: 'A', rank: 1 }], []));
  assert.equal(s.men[0].points, 10);
  assert.equal(s.men[1].points, 0);
  assert.equal(s.men[2].state, 'empty');
});

test('when the event ends, the live range closes on the real score', () => {
  const m = [{ name: 'A', rank: 1 }, { name: 'B', rank: 2 }, { name: 'C', rank: 3 }, { name: 'D', rank: 3 }, { name: 'E', rank: 5 }];
  const w = [{ name: 'V', rank: 1 }, { name: 'W', rank: 2 }, { name: 'X', rank: 3 }];
  const done = ev(m, w);
  const live = Scoring.liveEventScore(picks, done);
  const real = Scoring.scoreParticipantForEvent(picks, done).total;
  assert.equal(live.min, real);
  assert.equal(live.max, real);
  assert.equal(finals(live.men) + finals(live.women), real);
});
