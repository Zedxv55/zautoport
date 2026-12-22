// Run from the zautoport folder. Uses the real server with locally signed-off (emulator) logins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { createServer } from 'node:http';

const load = (file: string) => import(pathToFileURL(path.resolve(process.cwd(), file)).href);
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');

test('tiktok renew', async (t) => {
  // Minimal stand-in for the auth emulator: every looked-up user exists.
  const emulator = createServer((req, res) => {
    let body = '';
    req.on('data', d => body += d).on('end', () => {
      const ids: string[] = JSON.parse(body || '{}').localId || [];
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ users: ids.map(localId => ({ localId, emailVerified: true })) }));
    });
  }).listen(0, '127.0.0.1');
  await once(emulator, 'listening');
  t.after(() => emulator.close());
  Object.assign(process.env, {
    VERCEL: '1', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:' + (emulator.address() as { port: number }).port, ENCRYPTION_KEY: '1'.repeat(64),
    AUTOPORT_TIKTOK_CLIENT_ID: 'id', AUTOPORT_TIKTOK_CLIENT_SECRET: 'secret',
  });
  const project = (await import(pathToFileURL(path.resolve(process.cwd(), 'firebase-applet-config.json')).href, { with: { type: 'json' } })).default.projectId;
  const login = (uid: string) => {
    const now = Math.floor(Date.now() / 1000);
    return 'Bearer ' + b64({ alg: 'none', typ: 'JWT' }) + '.' + b64({
      aud: project, iss: 'https://securetoken.google.com/' + project, sub: uid, user_id: uid,
      iat: now, exp: now + 600, auth_time: now, email_verified: true, firebase: { sign_in_provider: 'password' },
    }) + '.';
  };
  const { default: app } = await load('server.ts');
  const { encryptSecret } = await load('server/crypto.ts');
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  const post = (url: string, who: string | null, body: object, cookie = '') => fetch(base + url, {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', Cookie: cookie, ...(who ? { Authorization: login(who) } : {}) },
  });


  const realFetch = globalThis.fetch;
  let sent = '';
  globalThis.fetch = (async (url: any, init: any) => {
    if (String(url).startsWith('https://open.tiktokapis.com/v2/oauth/token/')) {
      sent = String(init.body);
      return new Response(JSON.stringify({ access_token: 'NEW', refresh_token: 'R2', expires_in: 86400 }), { status: 200 });
    }
    return realFetch(url, init);
  }) as any;
  t.after(() => { globalThis.fetch = realFetch; });
  const { decryptSecret } = await load('server/crypto.ts');
  const mk = (extra: object) => encryptSecret(JSON.stringify({ uid: 'A', p: 'tiktok', expires: Date.now() - 1000, token: 'OLD', accountId: '1', ...extra }));
  const ok = await post('/api/social/tiktok/renew', 'A', { session: mk({ r: 'R1', rx: Date.now() + 1e9 }) });
  assert.equal(ok.status, 200);
  const data = await ok.json();
  const inner = JSON.parse(decryptSecret(data.session));
  console.log('renewed:', ok.status, 'token', inner.token, 'refresh', inner.r, 'expires in h', Math.round((data.expires - Date.now()) / 3600e3), '| sent refresh_token R1:', sent.includes('refresh_token=R1'));
  assert.equal(inner.token, 'NEW'); assert.equal(inner.r, 'R2'); assert.ok(data.expires > Date.now());
  assert.equal((await post('/api/social/tiktok/renew', 'B', { session: mk({ r: 'R1', rx: Date.now() + 1e9 }) })).status, 401);
  assert.equal((await post('/api/social/tiktok/renew', null, { session: mk({ r: 'R1', rx: Date.now() + 1e9 }) })).status, 401);
  assert.equal((await post('/api/social/tiktok/renew', 'A', { session: mk({}) })).status, 401);
  assert.equal((await post('/api/social/tiktok/renew', 'A', { session: mk({ r: 'R1', rx: Date.now() - 1 }) })).status, 401);
  console.log('other user, anonymous, no refresh token, refresh ended: all 401');
});
