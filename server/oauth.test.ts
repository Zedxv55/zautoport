import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAuthorizeUrl,
  consumeOAuthState,
  createOAuthState,
  getRedirectUri,
} from './oauth.ts';

test('createOAuthState and consumeOAuthState enforce single-use and platform binding', () => {
  const { state, nonce, codeChallenge } = createOAuthState('user-1', 'tiktok', true);
  assert.ok(codeChallenge);

  // Wrong nonce fails
  assert.equal(consumeOAuthState(state, 'wrong-nonce', 'tiktok'), null);
  // Already consumed on previous failed check (single-use)
  assert.equal(consumeOAuthState(state, nonce, 'tiktok'), null);

  const second = createOAuthState('user-1', 'youtube', true);
  // Wrong platform fails
  assert.equal(consumeOAuthState(second.state, second.nonce, 'facebook'), null);

  const third = createOAuthState('user-1', 'youtube', true);
  const ok = consumeOAuthState(third.state, third.nonce, 'youtube');
  assert.equal(ok?.uid, 'user-1');
  assert.equal(ok?.platform, 'youtube');
  assert.ok(ok?.codeVerifier);
});

test('buildAuthorizeUrl includes APP_URL redirect URI and required TikTok/YouTube params', () => {
  const ytUrl = new URL(buildAuthorizeUrl('youtube', 'yt-client', 'st1', 'ch1'));
  assert.equal(ytUrl.searchParams.get('access_type'), 'offline');
  assert.equal(ytUrl.searchParams.get('redirect_uri'), getRedirectUri('youtube'));

  const ttUrl = new URL(buildAuthorizeUrl('tiktok', 'tt-key', 'st2', 'ch2'));
  assert.equal(ttUrl.searchParams.get('client_key'), 'tt-key');
  assert.equal(ttUrl.searchParams.get('code_challenge'), 'ch2');
});
