import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import { registerBrowserConnect } from './browserConnect.ts';

test('browser connect stays closed without app keys and requires login with them', async () => {
  for (const k of Object.keys(process.env)) if (k.startsWith('AUTOPORT_')) delete process.env[k];
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  registerBrowserConnect(app);
  const server = app.listen(0);
  const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  const start = () => fetch(base + '/api/connect/tiktok/start', { method: 'POST' });
  try {
    assert.deepEqual(await (await fetch(base + '/api/connect/status')).json(), { facebook: false, instagram: false, tiktok: false });
    assert.equal((await start()).status, 503);
    process.env.AUTOPORT_TIKTOK_CLIENT_ID = 'test-id';
    process.env.AUTOPORT_TIKTOK_CLIENT_SECRET = 'test-secret';
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    assert.equal((await start()).status, 401);
    const state = 'tab.' + 'a'.repeat(64);
    const page = await (await fetch(base + '/auth/callback/tiktok?state=' + state + '&code=%3C%2Fscript%3E')).text();
    assert.ok(page.includes('autoport:connect'));
    assert.equal(page.split('</script>').length, 2);
  } finally {
    server.close();
  }
});
