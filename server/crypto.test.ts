import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { decryptSecret, encryptSecret, maskClientId, timingSafeEqualStrings } from './crypto.ts';

test('encryptSecret and decryptSecret round-trip with 64-hex AES-256-GCM key', () => {
  const keyHex = crypto.randomBytes(32).toString('hex');
  const secret = 'super-secret-oauth-token-12345';
  const encrypted = encryptSecret(secret, keyHex);
  assert.ok(encrypted.startsWith('v1:'));
  assert.notEqual(encrypted.includes(secret), true);

  const decrypted = decryptSecret(encrypted, keyHex);
  assert.equal(decrypted, secret);
});

test('decryptSecret fails on tampered ciphertext', () => {
  const keyBase64 = crypto.randomBytes(32).toString('base64');
  const encrypted = encryptSecret('my-client-secret', keyBase64);
  const parts = encrypted.split(':');
  parts[3] = Buffer.from('tampered').toString('base64');
  assert.throws(() => decryptSecret(parts.join(':'), keyBase64));
});

test('maskClientId hides middle characters and timingSafeEqualStrings checks equality', () => {
  assert.equal(maskClientId('1234567890abcdef'), '1234••••cdef');
  assert.equal(timingSafeEqualStrings('cron-abc', 'cron-abc'), true);
  assert.equal(timingSafeEqualStrings('cron-abc', 'cron-abd'), false);
});
