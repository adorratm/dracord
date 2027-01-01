import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PasswordAttemptLimiter } from './password-attempts';

test('blocks after eight wrong tries and lets go when the window ends', () => {
  const l = new PasswordAttemptLimiter();
  for (let i = 0; i < 7; i++) l.fail('k', 1000);
  assert.equal(l.retryAfter('k', 1000), 0);
  l.fail('k', 1000);
  assert.equal(l.retryAfter('k', 1000), 600);
  assert.equal(l.retryAfter('other', 1000), 0);
  assert.equal(l.retryAfter('k', 1000 + 600_000), 0);
});

test('a correct password clears earlier mistakes', () => {
  const l = new PasswordAttemptLimiter();
  for (let i = 0; i < 8; i++) l.fail('k', 1000);
  l.clear('k');
  assert.equal(l.retryAfter('k', 1000), 0);
});
