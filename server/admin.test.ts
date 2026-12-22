import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import express from 'express';
import { memoryStore } from './objectStore.ts';
import { registerAdmin } from './admin.ts';
import { clearLimitsCache, registerServerQueue } from './serverQueue.ts';

process.env.ENCRYPTION_KEY = '3'.repeat(64);
process.env.ADMIN_EMAILS = 'Boss@Example.com';

test('only admins use the admin API; limits, overview and deleting work', async () => {
  const stub = createServer((req, res) => {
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
  const app = express();
  app.use(express.json());
  registerServerQueue(app, () => store);
  registerAdmin(app, () => store);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  const post = (path: string, who: string | null, body: object = {}) => fetch(base + path, {
    method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...(who ? { Authorization: who } : {}) },
  });
  const admin = login('A1', 'boss@example.com');
  const guest = login('G1', 'guest@example.com');
  try {
    assert.deepEqual(await (await post('/api/admin/me', admin)).json(), { admin: true });
    assert.deepEqual(await (await post('/api/admin/me', guest)).json(), { admin: false });
    assert.equal((await post('/api/admin/me', null)).status, 401);
    for (const path of ['overview', 'limits', 'delete']) {
      assert.equal((await post('/api/admin/' + path, guest, { action: 'history' })).status, 403, path);
      assert.equal((await post('/api/admin/' + path, null, {})).status, 401, path);
    }

    // Seed two owners' data.
    const id = (c: string) => c.repeat(32);
    await store.put(`clips/A1/${id('a')}`, new Uint8Array(1000));
    await store.put(`clips/A1/${id('b')}`, new Uint8Array(500)); // no job: an orphan
    await store.put(`jobs/A1/${id('a')}.json`, JSON.stringify({ id: id('a'), uid: 'A1', status: 'waiting', nodeKey: 'tiktok', platform: 'tiktok' }));
    await store.put(`done/A1/${id('c')}.json`, '{}');
    await store.put(`accounts/A1/tiktok.json`, '{}');
    await store.put(`users/A1.json`, JSON.stringify({ email: 'boss@example.com' }));
    const o = await (await post('/api/admin/overview', admin)).json();
    assert.equal(o.storage.clipBytes, 1500);
    assert.equal(o.storage.users[0].email, 'boss@example.com');
    assert.deepEqual([o.storage.users[0].waiting, o.storage.users[0].finished, o.storage.users[0].accounts], [1, 1, 1]);
    assert.equal(o.services.encryptionKey, true);
    assert.ok(JSON.stringify(o).indexOf(process.env.ENCRYPTION_KEY!) < 0, 'no secret in the answer');

    // Moving to Zbackup: the plan lists clips, and nothing is freed until a matching size is confirmed.
    assert.equal(o.storage.orphanClips, 1);
    assert.equal(o.storage.waitingClips, 1);
    await store.put(`clips/A1/${id('d')}`, new Uint8Array(700));
    await store.put(`clips/A1/${id('e')}`, new Uint8Array(900));
    await store.put(`jobs/A1/${id('e')}.json`, JSON.stringify({ id: id('e'), uid: 'A1', status: 'waiting', nodeKey: 'tiktok', platform: 'tiktok', fileName: 'e.mp4', mimeType: 'video/mp4', caption: 'hi', options: {}, dueAt: 5, createdAt: 1, state: {} }));
    await store.put(`jobs/A1/${id('w')}.json`, JSON.stringify({ id: id('w'), uid: 'A1', status: 'working', platform: 'tiktok' }));
    await store.put(`clips/A1/${id('w')}`, new Uint8Array(10));
    const orphanPlan = await (await post('/api/admin/archive/plan', admin, { scope: 'orphans' })).json();
    assert.deepEqual(orphanPlan.items.map((i: any) => i.id).sort(), [id('b'), id('d')].sort());
    const allPlan = await (await post('/api/admin/archive/plan', admin, { scope: 'all' })).json();
    assert.ok(!allPlan.items.some((i: any) => i.id === id('w')), 'a clip being posted is never offered');
    const withJob = allPlan.items.find((i: any) => i.id === id('e'));
    assert.equal(withJob.job.platform, 'tiktok');
    assert.ok(withJob.url.startsWith('memory://get/clips/A1/'));
    assert.equal((await post('/api/admin/archive/confirm', admin, { uid: 'A1', id: id('d'), size: 1 })).status, 500);
    assert.ok(await store.head(`clips/A1/${id('d')}`), 'wrong size frees nothing');
    assert.equal((await (await post('/api/admin/archive/confirm', admin, { uid: 'A1', id: id('d'), size: 700 })).json()).freed, 700);
    assert.equal(await store.head(`clips/A1/${id('d')}`), null);
    assert.equal((await (await post('/api/admin/archive/confirm', admin, { uid: 'A1', id: id('e'), size: 900 })).json()).freed, 900);
    const moved = JSON.parse((await store.get(`done/A1/${id('e')}.json`))!);
    assert.equal(moved.status, 'cancelled');
    assert.ok(moved.error.includes('Zbackup'));
    assert.equal((await post('/api/admin/archive/confirm', admin, { uid: 'A1', id: id('w'), size: 10 })).status, 500);
    assert.equal((await (await post('/api/admin/archive/confirm', admin, { uid: 'A1', id: id('d'), size: 700 })).json()).freed, 0);
    await store.delete(`clips/A1/${id('w')}`); await store.delete(`jobs/A1/${id('w')}.json`);

    // Lower limits take effect at once for uploads.
    assert.equal((await post('/api/admin/limits', admin, { fileGB: 0.5, perUserGB: 1, totalGB: 2 })).status, 200);
    assert.equal((await post('/api/admin/limits', admin, { fileGB: 3, perUserGB: 1, totalGB: 2 })).status, 500);
    clearLimitsCache();
    const small = await post('/api/queue/upload-url', admin, { size: 600 * 1024 ** 2, mimeType: 'video/mp4' });
    assert.equal(small.status, 400);
    assert.equal((await post('/api/queue/upload-url', admin, { size: 100 * 1024 ** 2, mimeType: 'video/mp4' })).status, 200);

    assert.equal((await post('/api/admin/delete', admin, { action: 'nonsense' })).status, 500);
    assert.equal((await (await post('/api/admin/delete', admin, { action: 'orphans' })).json()).removed, 1);
    assert.ok(await store.head(`clips/A1/${id('a')}`));
    const gone = await (await post('/api/admin/delete', admin, { action: 'user-all', uid: 'A1' })).json();
    assert.ok(gone.removed >= 3);
    assert.equal(await store.head(`clips/A1/${id('a')}`), null);
    assert.equal(await store.get('accounts/A1/tiktok.json'), null);
    assert.equal(await store.get(`done/A1/${id('c')}.json`), null);
    assert.equal(await store.get(`jobs/A1/${id('a')}.json`), null);
  } finally { server.close(); }
});
