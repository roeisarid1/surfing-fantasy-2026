import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashPin, validPin } from '../js/pins.js';

test('a PIN is exactly 4 digits', () => {
  assert.ok(validPin('0427'));
  for (const bad of ['', '123', '12345', 'abcd', '12 4']) assert.ok(!validPin(bad), bad);
});

test('the hash depends on the participant, so equal PINs differ between people', async () => {
  const a = await hashPin('p1', '1234');
  assert.equal(a, await hashPin('p1', '1234'));
  assert.notEqual(a, await hashPin('p2', '1234'));
  assert.notEqual(a, await hashPin('p1', '1235'));
  assert.match(a, /^[0-9a-f]{64}$/);
});
