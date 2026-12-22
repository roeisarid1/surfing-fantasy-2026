// Per-event picks: deadlines, carry-over, late saves — run with `node --test`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Picks, CLOSE_BEFORE_MS } from '../js/picks.js';
import { Scoring } from '../js/scoring.js';
import { SEASON_BONUS_ID } from '../js/seasons.js';

const r = (rank, name) => ({ rank, name, country: 'XXX' });
const ev = (id, order, date, extra = {}) => ({ id, order, date, type: 'competition', status: 'upcoming', completed: false, men: [], women: [], ...extra });
const bonus = (extra = {}) => ({ id: SEASON_BONUS_ID, order: 99, date: '2027-12-31', type: 'season', status: 'upcoming', completed: false, men: [], women: [], ...extra });
const at = iso => Date.parse(iso);

const done = { status: 'over', completed: true, men: [r(1, 'A'), r(2, 'B'), r(3, 'C'), r(3, 'D'), r(5, 'E')], women: [r(1, 'a'), r(2, 'b'), r(3, 'c')] };

test('picks close 12h before the first day (UTC); the season closes with the first event', () => {
  const events = [ev('e2', 2, '2027-04-09'), ev('e1', 1, '2027-03-25'), bonus()];
  assert.equal(Picks.closesAt(events[1], events), at('2027-03-25T00:00:00Z') - CLOSE_BEFORE_MS);
  assert.equal(Picks.closesAt(events[2], events), Picks.closesAt(events[1], events));
});

test('a canceled first event does not set the season deadline', () => {
  const events = [ev('e1', 1, '2027-03-25', { status: 'canceled' }), ev('e2', 2, '2027-04-09'), bonus()];
  assert.equal(Picks.closesAt(events[2], events), at('2027-04-09T00:00:00Z') - CLOSE_BEFORE_MS);
});

test('admin picksCloseAt wins over the default', () => {
  const e = ev('e1', 1, '2027-03-25', { picksCloseAt: '2027-03-20T08:00:00Z' });
  assert.equal(Picks.closesAt(e, [e]), at('2027-03-20T08:00:00Z'));
});

test('open until the deadline, and closed as soon as WSL starts the event', () => {
  const e = ev('e1', 1, '2027-03-25');
  const events = [e, bonus()];
  assert.equal(Picks.isOpen(e, events, at('2027-03-24T11:59:00Z')), true);
  assert.equal(Picks.isOpen(e, events, at('2027-03-24T12:00:00Z')), false);
  const early = { ...e, status: 'standby' };
  assert.equal(Picks.isOpen(early, [early], at('2027-03-01T00:00:00Z')), false);
  // Season picks close when the first event starts, too.
  assert.equal(Picks.isOpen(bonus(), [early, bonus()], at('2027-03-01T00:00:00Z')), false);
});

test('openEvents: season picks first, then by deadline', () => {
  const events = [ev('e2', 2, '2027-04-09'), ev('e1', 1, '2027-03-25'), bonus()];
  assert.deepEqual(Picks.openEvents(events, at('2027-01-01T00:00:00Z')).map(e => e.id), [SEASON_BONUS_ID, 'e1', 'e2']);
});

const snapOf = (events, picks, carryOver = true) => ({
  season: { format: 'per-event', carryOver }, events, picks, predictions: {}
});
const pick = (men, women, updatedAt = '2027-01-01T00:00:00Z') => ({ men, women, updatedAt });

test('own picks score; a missed event carries the latest earlier picks, then the season picks', () => {
  const e1 = ev('e1', 1, '2027-03-25', done);
  const e2 = ev('e2', 2, '2027-04-09', done);
  const e3 = ev('e3', 3, '2027-04-24', done);
  const events = [e1, e2, e3, bonus()];
  const picks = {
    [SEASON_BONUS_ID]: { p1: pick(['A', 'B', 'C', 'D', 'E'], ['a', 'b', 'c']) },
    e2: { p1: pick(['E', 'D', 'C', 'B', 'A'], ['c', 'b', 'a']) }
  };
  const of = Picks.resolver(snapOf(events, picks));
  assert.equal(of('p1', e1).carriedFrom.id, SEASON_BONUS_ID);
  assert.equal(of('p1', e2).carriedFrom, undefined);
  assert.equal(of('p1', e3).carriedFrom.id, 'e2');
  assert.equal(of('p2', e1), null);

  const off = Picks.resolver(snapOf(events, picks, false));
  assert.equal(off('p1', e1), null);
});

test('picks saved after the deadline do not count', () => {
  const e1 = ev('e1', 1, '2027-03-25', done);
  const events = [e1, bonus()];
  const picks = { e1: { late: pick(['A', 'B', 'C', 'D', 'E'], ['a', 'b', 'c'], '2027-03-24T12:00:01Z') } };
  const snap = snapOf(events, picks, false);
  assert.equal(Picks.resolver(snap)('late', e1), null);
  assert.equal(Picks.hasAny(snap, 'late'), false);
});

test('leaderboard scores each event with its own picks and the bonus with the season picks', () => {
  const e1 = ev('e1', 1, '2027-03-25', done);
  const b = bonus({ status: 'over', completed: true, men: [r(1, 'A'), r(2, 'B'), r(3, 'C'), r(4, 'D'), r(5, 'E')], women: [r(1, 'a'), r(2, 'b'), r(3, 'c')] });
  const events = [e1, b];
  const picks = {
    e1: { p1: pick(['A', 'B', 'C', 'D', 'E'], ['a', 'b', 'c']) },
    [SEASON_BONUS_ID]: { p1: pick(['A', 'B', 'C', 'D', 'E'], ['a', 'b', 'c']) }
  };
  const snap = snapOf(events, picks, false);
  const lb = Scoring.buildCumulativeLeaderboard([{ id: 'p1', name: 'P' }, { id: 'p2', name: 'Q' }],
    Picks.resolver(snap), events, pid => Picks.hasAny(snap, pid));
  assert.equal(lb[0].eventScores[0].score.total, 37 + 19);      // per-event matrix
  assert.equal(lb[0].eventScores[1].score.total, 144 + 76);     // season matrix
  assert.equal(lb[1].hasPredictions, false);
});

test('classic seasons keep one set of picks for everything', () => {
  const e1 = ev('e1', 1, '2026-04-01', done);
  const of = Picks.resolver({ season: { format: 'classic' }, events: [e1], predictions: { p1: { men: ['A'], women: [] } } });
  assert.deepEqual(of('p1', e1).men, ['A']);
});
