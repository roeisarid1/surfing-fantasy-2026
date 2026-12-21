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
