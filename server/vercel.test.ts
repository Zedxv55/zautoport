import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';

test('Vercel entry serves health and requires login before immediate dispatch', async (t) => {
  process.env.VERCEL = '1';
  const { default: app } = await import('../server.ts');
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = 'http://127.0.0.1:' + address.port;
  const health = await fetch(base + '/api/health');
  const result = await health.json();
  assert.equal(result.ok, true);
  assert.equal(result.service, 'autoport');
  assert.equal(typeof result.publishingConfigured, 'boolean');
  const dispatch = await fetch(base + '/api/jobs/dispatch-now', { method: 'POST' });
  assert.equal(dispatch.status, 401);
  const callback = await fetch(base + '/auth/callback/youtube');
  assert.equal(callback.status, 400);
});
