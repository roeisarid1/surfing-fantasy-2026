// Firestore REST decoding and snapshot assembly — run with `node --test`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { _internal, sameData } from '../js/data.js';

const { decodeFields, mergeEvents, pickRankings } = _internal;

test('decodes Firestore REST typed values', () => {
  const out = decodeFields({
    name: { stringValue: 'Roei' },
    n: { integerValue: '42' },
    d: { doubleValue: 1.5 },
    ok: { booleanValue: true },
    nil: { nullValue: null },
    picks: { arrayValue: { values: [{ stringValue: 'A' }, { stringValue: 'B' }] } },
    empty: { arrayValue: {} },
    nested: { mapValue: { fields: { rank: { integerValue: '1' } } } }
  });
  assert.deepEqual(out, { name: 'Roei', n: 42, d: 1.5, ok: true, nil: null, picks: ['A', 'B'], empty: [], nested: { rank: 1 } });
});

test('Firestore event edits replace the scraped event; new ones are appended in order', () => {
  const base = [{ id: 'a', order: 1, name: 'A' }, { id: 'b', order: 2, name: 'B' }];
  const merged = mergeEvents(base, [{ id: 'b', order: 2, name: 'B edited' }, { id: 'c', order: 0, name: 'C' }]);
  assert.deepEqual(merged.map(e => e.name), ['C', 'A', 'B edited']);
});

test('same order sorts by date', () => {
  const merged = mergeEvents([{ id: 'x', order: 12, date: '2026-12-08' }, { id: 'y', order: 12, date: '2026-11-25' }], []);
  assert.deepEqual(merged.map(e => e.id), ['y', 'x']);
});

test('a rankings override wins only when it has rows', () => {
  const local = [{ rank: 1, name: 'L' }];
  assert.equal(pickRankings('men', local, [{ id: 'men', data: [{ rank: 1, name: 'O' }] }]).source, 'override');
  assert.equal(pickRankings('men', local, [{ id: 'men', data: [] }]).source, 'local');
  assert.equal(pickRankings('men', null, []).source, 'empty');
});

test('sameData ignores fetch time', () => {
  const a = { participants: [], predictions: {}, events: [], rankings: {}, fetchedAt: 1 };
  assert.equal(sameData(a, { ...a, fetchedAt: 2 }), true);
  assert.equal(sameData(a, { ...a, events: [{ id: 'x' }] }), false);
});

test('picks are read only for closed events; open ones stay hidden markers', async () => {
  const { revealPicks } = _internal;
  const events = [
    { id: 'done', type: 'competition', order: 1, date: '2020-01-01', status: 'over', completed: true },
    { id: 'next', type: 'competition', order: 2, date: '2999-01-01', status: 'upcoming' }
  ];
  const markers = [
    { id: '2027__done__p1', season: 2027, eventId: 'done', participantId: 'p1', updatedAt: '2019-12-01T00:00:00Z' },
    { id: '2027__next__p1', season: 2027, eventId: 'next', participantId: 'p1', updatedAt: '2026-12-01T00:00:00Z' },
    { id: '2028__next__p1', season: 2028, eventId: 'next', participantId: 'p1' }
  ];
  const asked = [];
  const getDoc = async id => { asked.push(id); return { id, men: ['A', 'B', 'C', 'D', 'E'], women: ['F', 'G', 'H'], updatedAt: '2019-12-01T00:00:00Z' }; };
  const picks = await revealPicks(2027, markers, events, getDoc);
  assert.deepEqual(asked, ['2027__done__p1']);              // never asks for open picks
  assert.equal(picks.done.p1.hidden, false);
  assert.deepEqual(picks.done.p1.men, ['A', 'B', 'C', 'D', 'E']);
  assert.equal(picks.next.p1.hidden, true);
  assert.equal(picks.next.p1.men, undefined);
  assert.equal(Object.keys(picks).length, 2);              // 2028 marker ignored
});

test('event edits and rankings overrides only apply to their own season', () => {
  const { inSeason, pickRankings } = _internal;
  assert.equal(inSeason({ id: 'x' }, 2026), true);
  assert.equal(inSeason({ id: 'x' }, 2027), false);
  assert.equal(inSeason({ id: 'x', season: 2027 }, 2027), true);
  const overrides = [{ id: 'men', data: [{ rank: 1 }] }];
  assert.equal(pickRankings('men', [], overrides, 2026).source, 'override');
  assert.equal(pickRankings('men', [], overrides, 2027).source, 'local');
});
