import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePasswordStrength, mapFirebaseAuthError } from './authHelpers';

test('mapFirebaseAuthError silences popup closed and cancelled requests', () => {
  const closed = mapFirebaseAuthError({ code: 'auth/popup-closed-by-user' }, 'google');
  assert.equal(closed.silent, true);
  assert.equal(closed.message, '');

  const cancelled = mapFirebaseAuthError({ code: 'auth/cancelled-popup-request' }, 'google');
  assert.equal(cancelled.silent, true);
  assert.equal(cancelled.message, '');
});

test('mapFirebaseAuthError handles popup blocked and unsupported environment with new-tab suggestion', () => {
  const blocked = mapFirebaseAuthError({ code: 'auth/popup-blocked' }, 'google');
  assert.equal(blocked.silent, false);
  assert.equal(blocked.suggestNewTab, true);
  assert.match(blocked.message, /ป๊อปอัป/);

  const unsupported = mapFirebaseAuthError(
    { code: 'auth/operation-not-supported-in-this-environment' },
    'google',
  );
  assert.equal(unsupported.silent, false);
  assert.equal(unsupported.suggestNewTab, true);
});

test('mapFirebaseAuthError includes domain name on unauthorized-domain', () => {
  const res = mapFirebaseAuthError(
    { code: 'auth/unauthorized-domain' },
    'google',
    'autoport.example.com',
  );
  assert.equal(res.silent, false);
  assert.match(res.message, /autoport\.example\.com/);
  assert.match(res.message, /Authorized domains/);
});

test('mapFirebaseAuthError differentiates operation-not-allowed between Google and Email', () => {
  const googleErr = mapFirebaseAuthError({ code: 'auth/operation-not-allowed' }, 'google');
  const emailErr = mapFirebaseAuthError({ code: 'auth/operation-not-allowed' }, 'email');
  assert.match(googleErr.message, /Google/);
  assert.match(emailErr.message, /อีเมล/);
});

test('mapFirebaseAuthError returns generic Thai message for unknown errors without raw English error leakage', () => {
  const res = mapFirebaseAuthError(new Error('Firebase: Error (auth/internal-weird-failure).'), 'google');
  assert.equal(res.silent, false);
  assert.equal(res.suggestNewTab, false);
  assert.doesNotMatch(res.message, /internal-weird-failure/);
  assert.match(res.message, /ไม่สามารถดำเนินการยืนยันตัวตน/);
});

test('evaluatePasswordStrength scores weak, medium, good, and strong passwords', () => {
  assert.equal(evaluatePasswordStrength('').score, 0);
  assert.equal(evaluatePasswordStrength('12345').score, 1);
  assert.equal(evaluatePasswordStrength('abcdef').score, 1);
  assert.equal(evaluatePasswordStrength('Abcdefghij').score, 3);
  assert.equal(evaluatePasswordStrength('Abcdef123!@#').score, 4);
});
