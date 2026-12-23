import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validPin, playerEmail, playerPassword, pidOf, ADMIN_EMAIL } from '../js/pins.js';

test('a PIN is exactly 4 digits', () => {
  assert.ok(validPin('0427'));
  for (const bad of ['', '123', '12345', 'abcd', '12 4']) assert.ok(!validPin(bad), bad);
});

test('account names: per participant and PIN version, and back to the participant', () => {
  assert.equal(playerEmail('1775042281945'), 'p1775042281945-0@players.sfl.example.com');
  assert.equal(playerEmail('1775042281945', 2), 'p1775042281945-2@players.sfl.example.com');
  assert.equal(pidOf(playerEmail('1775042281945', 3)), '1775042281945');
  assert.equal(pidOf(ADMIN_EMAIL), null);
  // Firebase needs passwords of 6+ characters; a 4-digit PIN alone isn't.
  assert.ok(playerPassword('1', '0000').length >= 6);
});

test('the rules file and the app agree on the account names', async () => {
  const { readFileSync } = await import('node:fs');
  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  assert.ok(rules.includes(`'${ADMIN_EMAIL}'`), 'admin email in rules');
  assert.ok(rules.includes("'@players.sfl.example.com'"), 'player domain in rules');
});

test('the rules check what picks contain: 5 / 3 different names', async () => {
  const { readFileSync } = await import('node:fs');
  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  assert.ok(rules.includes('okPicks(request.resource.data.men, 5)'));
  assert.ok(rules.includes('okPicks(request.resource.data.women, 3)'));
  assert.ok(rules.includes('toSet().size() == n'));
});
