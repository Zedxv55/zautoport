import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rulesContent = fs.readFileSync('firestore.rules', 'utf8');

test('firestore.rules enforces default deny-all safety net', () => {
  assert.match(rulesContent, /match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
});

test('firestore.rules blocks all client access to platform_secrets', () => {
  assert.match(rulesContent, /match \/platform_secrets\/\{connId\} \{\s*allow read, write: if false;/);
});

test('firestore.rules requires email_verified == true in isVerifiedUser()', () => {
  assert.match(rulesContent, /request\.auth\.token\.email_verified == true/);
});

test('firestore.rules secures all list queries with ownerId check', () => {
  const listRules = rulesContent.match(/allow list:[^\n]+/g) || [];
  assert.ok(listRules.length >= 4);
  for (const rule of listRules) {
    assert.match(rule, /existing\(\)\.ownerId == request\.auth\.uid/);
  }
});

test('firestore.rules enforces terminal state lock on post_jobs updates', () => {
  assert.match(rulesContent, /existing\(\)\.status != 'published'/);
  assert.match(rulesContent, /existing\(\)\.status != 'cancelled'/);
  assert.match(rulesContent, /existing\(\)\.status != 'processing'/);
});
