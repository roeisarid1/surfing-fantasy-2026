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

test('predictions split: 2026 docs by participant, later seasons by event', () => {
  const { splitPredictions } = _internal;
  const docs = [
    { id: 'p1', men: ['A'], women: [] },
    { id: '2027__e1__p1', season: 2027, eventId: 'e1', participantId: 'p1', men: ['B'], women: [] },
    { id: '2028__e1__p1', season: 2028, eventId: 'e1', participantId: 'p1', men: ['C'], women: [] }
  ];
  assert.deepEqual(Object.keys(splitPredictions(docs, 2026).legacy), ['p1']);
  const s27 = splitPredictions(docs, 2027);
  assert.deepEqual(s27.legacy, {});
  assert.deepEqual(s27.picks.e1.p1.men, ['B']);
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
