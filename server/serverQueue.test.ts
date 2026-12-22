import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import express from 'express';
import { encryptSecret } from './crypto.ts';
import { memoryStore } from './objectStore.ts';
import { registerServerQueue, runQueue, type Job } from './serverQueue.ts';

process.env.ENCRYPTION_KEY = '2'.repeat(64);
process.env.AUTOPORT_TIKTOK_CLIENT_ID = 'id';
process.env.AUTOPORT_TIKTOK_CLIENT_SECRET = 'secret';
process.env.ADMIN_EMAILS = 'Boss@Example.com, other@example.com';


// One stand-in for the login service, shared by tests (the server remembers its address).
let stub: ReturnType<typeof createServer> | undefined;
async function stubAuth() {
  if (stub) return;
  stub = createServer((req, res) => {
    let body = '';
    req.on('data', d => body += d).on('end', () => {
      const ids: string[] = JSON.parse(body || '{}').localId || [];
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ users: ids.map(localId => ({ localId, emailVerified: true })) }));
    });
  }).listen(0, '127.0.0.1');
  stub.unref();
  await once(stub, 'listening');
  process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:' + (stub.address() as { port: number }).port;
}

const session = (uid: string, p: string, extra: object = {}) =>
  encryptSecret(JSON.stringify({ uid, p, expires: Date.now() + 3600e3, token: 'TOK', accountId: '77', ...extra }));
const job = (over: Partial<Job>): Job => ({
  id: 'a'.repeat(32), uid: 'U1', nodeKey: 'instagram', platform: 'instagram', fileName: 'c.mp4', mimeType: 'video/mp4', size: 100,
  durationSec: 10, caption: 'hello', options: {}, dueAt: Date.now() - 1000, status: 'waiting', state: {}, createdAt: 1, updatedAt: 1, ...over,
});
const seed = async (store: ReturnType<typeof memoryStore>, j: Job, sess: string, size = j.size) => {
  await store.put(`clips/${j.uid}/${j.id}`, new Uint8Array(size));
  await store.put(`jobs/${j.uid}/${j.id}.json`, JSON.stringify(j));
  await store.put(`accounts/${j.uid}/${j.nodeKey.replace(/[^a-z0-9]/gi, '_')}.json`, JSON.stringify({ session: sess, platform: j.platform, nodeKey: j.nodeKey, updatedAt: 1 }));
};
const withFetch = (handler: (url: string, init?: any) => any) => {
  const real = globalThis.fetch;
  const seen: string[] = [];
  globalThis.fetch = (async (url: any, init: any) => { seen.push(init?.method + ' ' + String(url)); return handler(String(url), init); }) as any;
  return { seen, restore: () => { globalThis.fetch = real; } };
};
const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status });

test('Instagram: container, wait, publish, then the clip is deleted', async () => {
  const store = memoryStore();
  await seed(store, job({}), session('U1', 'instagram'));
  let polls = 0;
  const f = withFetch((url) => {
    if (url.endsWith('/77/media')) return reply({ id: '555' });
    if (url.includes('/555?fields=status_code')) return reply({ status_code: ++polls < 2 ? 'IN_PROGRESS' : 'FINISHED' });
    if (url.endsWith('/77/media_publish')) return reply({ id: '999' });
    if (url.includes('/999?fields=permalink')) return reply({ permalink: 'https://instagram.com/reel/x' });
    return reply({}, 404);
  });
  try {
    for (let i = 0; i < 4; i++) await runQueue(store, 5000);
  } finally { f.restore(); }
  const done = JSON.parse((await store.get(`done/U1/${'a'.repeat(32)}.json`))!) as Job;
  assert.equal(done.status, 'done');
  assert.equal(done.resultUrl, 'https://instagram.com/reel/x');
  assert.equal(await store.head(`clips/U1/${'a'.repeat(32)}`), null);
  assert.equal(await store.get(`jobs/U1/${'a'.repeat(32)}.json`), null);
  assert.equal(f.seen.filter(s => s.includes('media_publish')).length, 1);
});

test('a job that is not due yet is left alone, and a failed one is not retried', async () => {
  const store = memoryStore();
  await seed(store, job({ dueAt: Date.now() + 3600e3 }), session('U1', 'instagram'));
  const f = withFetch(() => reply({}, 500));
  try {
    assert.equal((await runQueue(store, 5000)).ran, 0);
    await seed(store, job({ id: 'b'.repeat(32) }), session('U1', 'instagram'));
    await runQueue(store, 5000);
    await runQueue(store, 5000);
  } finally { f.restore(); }
  const failed = JSON.parse((await store.get(`done/U1/${'b'.repeat(32)}.json`))!) as Job;
  assert.equal(failed.status, 'failed');
  assert.equal(f.seen.length, 1);
  assert.ok(await store.get(`jobs/U1/${'a'.repeat(32)}.json`));
});

test('TikTok: uploads in pieces, renews an expired login, and finishes', async () => {
  const store = memoryStore();
  const size = 25 * 1024 * 1024 + 512;
  const j = job({ platform: 'tiktok', nodeKey: 'tiktok#2', size, options: { tiktokPrivacyLevel: 'SELF_ONLY', tiktokTermsAccepted: true } });
  await seed(store, j, session('U1', 'tiktok', { expires: Date.now() - 1000, r: 'R1', rx: Date.now() + 1e9 }), size);
  const ranges: string[] = [];
  const f = withFetch((url, init) => {
    if (url.includes('oauth/token')) return reply({ access_token: 'NEW', refresh_token: 'R2', expires_in: 86400 });
    if (url.includes('creator_info')) return reply({ data: { privacy_level_options: ['SELF_ONLY'], max_video_post_duration_sec: 600 } });
    if (url.includes('video/init')) return reply({ data: { publish_id: 'p1', upload_url: 'https://upload.test/u' } });
    if (url.startsWith('https://upload.test')) { ranges.push(init.headers['Content-Range']); return new Response('', { status: 201 }); }
    if (url.includes('status/fetch')) return reply({ data: { status: 'PUBLISH_COMPLETE', publicaly_available_post_id: ['123'] } });
    return reply({}, 404);
  });
  try { for (let i = 0; i < 3; i++) await runQueue(store, 20000); } finally { f.restore(); }
  const done = JSON.parse((await store.get(`done/U1/${j.id}.json`))!) as Job;
  assert.equal(done.status, 'done');
  assert.equal(done.resultId, '123');
  assert.equal(ranges.length, 2);
  assert.ok(ranges[1].endsWith('/' + size));
  const account = JSON.parse((await store.get('accounts/U1/tiktok_2.json'))!);
  assert.ok(account.session !== session('U1', 'tiktok'), 'renewed login was saved');
});

test('only admins reach the store, and cancel and forget clean up', async () => {
  await stubAuth();
  const projectId = (await import('../firebase-applet-config.json', { with: { type: 'json' } })).default.projectId;
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const login = (uid: string, email: string) => {
    const now = Math.floor(Date.now() / 1000);
    return 'Bearer ' + b64({ alg: 'none', typ: 'JWT' }) + '.' + b64({
      aud: projectId, iss: 'https://securetoken.google.com/' + projectId, sub: uid, user_id: uid, email,
      iat: now, exp: now + 600, auth_time: now, email_verified: true, firebase: { sign_in_provider: 'password' },
    }) + '.';
  };
  const store = memoryStore();
  let open = true;
  const app = express();
  app.use(express.json());
  registerServerQueue(app, () => open ? store : undefined);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  const post = (path: string, who: string | null, body: object = {}) => fetch(base + path, {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(who ? { Authorization: who } : {}) },
  });
  try {
    const admin = login('U1', 'boss@example.com');
    const guest = login('U2', 'guest@example.com');
    assert.deepEqual(await (await post('/api/queue/status', admin)).json(), { enabled: true });
    assert.deepEqual(await (await post('/api/queue/status', guest)).json(), { enabled: false });
    assert.equal((await post('/api/queue/upload-url', guest, { size: 10, mimeType: 'video/mp4' })).status, 403);
    assert.equal((await post('/api/queue/upload-url', null, { size: 10, mimeType: 'video/mp4' })).status, 401);
    assert.equal((await post('/api/queue/upload-url', admin, { size: 5 * 1024 ** 3, mimeType: 'video/mp4' })).status, 400);
    const up = await post('/api/queue/upload-url', admin, { size: 100, mimeType: 'video/mp4' });
    assert.equal(up.status, 200);
    const { id } = await up.json();
    // Not uploaded yet.
    const body = { id, platform: 'instagram', nodeKey: 'instagram', session: session('U1', 'instagram'), dueAt: Date.now() + 1e6, caption: 'x' };
    assert.equal((await post('/api/queue/jobs', admin, body)).status, 400);
    await store.put(`clips/U1/${id}`, new Uint8Array(100));
    // A login that belongs to someone else is refused.
    assert.equal((await post('/api/queue/jobs', admin, { ...body, session: session('U2', 'instagram') })).status, 400);
    assert.equal((await post('/api/queue/jobs', admin, body)).status, 200);
    assert.equal((await post('/api/queue/jobs', admin, body)).status, 400);
    assert.equal(((await (await post('/api/queue/list', admin)).json()).jobs).length, 1);
    assert.equal(((await (await post('/api/queue/list', guest)).json().catch(() => ({ jobs: [] }))).jobs || []).length, 0);
    assert.equal((await post('/api/queue/cancel', admin, { id })).status, 200);
    assert.equal(await store.head(`clips/U1/${id}`), null);
    assert.equal((await (await post('/api/queue/list', admin)).json()).jobs[0].status, 'cancelled');
    await post('/api/queue/forget', admin, { nodeKey: 'instagram' });
    assert.equal(await store.get('accounts/U1/instagram.json'), null);
    open = false;
    assert.equal((await post('/api/queue/upload-url', admin, { size: 10, mimeType: 'video/mp4' })).status, 503);
  } finally { server.close(); }
});

test('the job list reads one page of history, not all of it', async () => {
  const store = memoryStore();
  let reads = 0;
  const realGet = store.get;
  store.get = async (k: string) => { reads++; return realGet(k); };
  for (let i = 0; i < 40; i++) {
    const id = String(i).padStart(32, '0');
    await store.put(`done/U1/${id}.json`, JSON.stringify(job({ id, status: 'done', createdAt: i })));
    store.objects.get(`done/U1/${id}.json`)!.at = 1000 + i; // finished later = larger i
  }
  await store.put(`jobs/U1/${'f'.repeat(32)}.json`, JSON.stringify(job({ id: 'f'.repeat(32), createdAt: 99 })));
  await stubAuth();
  const projectId = (await import('../firebase-applet-config.json', { with: { type: 'json' } })).default.projectId;
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const auth = 'Bearer ' + b64({ alg: 'none', typ: 'JWT' }) + '.' + b64({
    aud: projectId, iss: 'https://securetoken.google.com/' + projectId, sub: 'U1', user_id: 'U1', email: 'boss@example.com',
    iat: now, exp: now + 600, auth_time: now, email_verified: true, firebase: { sign_in_provider: 'password' },
  }) + '.';
  const app = express();
  app.use(express.json());
  registerServerQueue(app, () => store);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  const list = async (body: object) => (await fetch(base + '/api/queue/list', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: auth } })).json();
  try {
    const first = await list({ limit: 10 });
    assert.equal(first.jobs.length, 11); // 1 waiting + 10 newest finished
    assert.equal(reads, 11);
    assert.ok(first.nextBefore);
    const second = await list({ limit: 10, before: first.nextBefore });
    assert.equal(second.jobs.length, 10); // waiting job is not repeated
    assert.ok(second.jobs.every((j: any) => j.status === 'done'));
    const last = await list({ limit: 100, before: second.nextBefore });
    assert.equal(last.jobs.length, 20);
    assert.equal(last.nextBefore, null);
  } finally { server.close(); }
});
