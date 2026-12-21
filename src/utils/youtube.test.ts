import test from 'node:test';
import assert from 'node:assert/strict';
import { getChannel, uploadYouTube, metadata, YouTubeError, type Upload } from '../lib/youtube';

const channel = { id: 'UC-demo', token: 'mock', name: 'test', avatar: '', expires: Date.now() + 60000 };
const info: Upload = { title: 'Test', description: 'ทดสอบ', privacy: 'private', madeForKids: false };
const session = 'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=demo';
const clip = new File(['clip'], 'test.mp4', { type: 'video/mp4' });
const signal = new AbortController().signal;
const start = () => new Response(null, { headers: { Location: session } });
const done = () => Response.json({ id: 'abc123DEF45', snippet: { channelId: channel.id }, status: { privacyStatus: 'private' } });

test('YouTube metadata keeps a private clip private and schedules only after public consent', () => {
  assert.deepEqual(metadata(info).status, { privacyStatus: 'private', selfDeclaredMadeForKids: false });
  const publishAt = new Date(Date.now() + 60000).toISOString();
  assert.throws(() => metadata({ ...info, publishAt }));
  assert.deepEqual(metadata({ ...info, privacy: 'public', publishAt }).status,
    { privacyStatus: 'private', selfDeclaredMadeForKids: false, publishAt });
  assert.throws(() => metadata({ ...info, description: 'ก'.repeat(1700) }));
  assert.throws(() => metadata({ ...info, title: '<test>' }));
});

test('Send the file directly to YouTube without notifying subscribers or storing the token', async t => {
  let n = 0;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer mock');
    if (++n === 1) {
      assert.equal(new URL(url).hostname, 'www.googleapis.com');
      assert.equal(new URL(url).searchParams.get('notifySubscribers'), 'false');
      assert.equal(init.method, 'POST');
      assert.deepEqual(JSON.parse(String(init.body)), metadata(info));
      return start();
    }
    assert.equal(url, session);
    assert.equal(init.method, 'PUT');
    assert.equal(new Headers(init.headers).get('Content-Range'), 'bytes 0-3/4');
    assert.equal(await (init.body as Blob).text(), 'clip');
    return done();
  });
  const result = await uploadYouTube(channel, clip, info, signal, () => {});
  assert.equal(result.id, 'abc123DEF45');
  assert.equal(n, 2);
});

test('Lost final response queries same session without creating a duplicate video', async t => {
  let n = 0;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (++n === 1) return start();
    if (n === 2) throw new TypeError('offline');
    assert.equal(url, session);
    assert.equal(new Headers(init.headers).get('Content-Range'), 'bytes */4');
    return done();
  });
  assert.equal((await uploadYouTube(channel, clip, info, signal, () => {})).privacy, 'private');
  assert.equal(n, 3);
});

test('A multi-part upload resumes from the range YouTube acknowledged', async t => {
  const size = 8 * 1024 ** 2;
  const file = new File([new Uint8Array(size), 'tail'], 'long.mp4', { type: 'video/mp4' });
  const ranges: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url !== session) return start();
    ranges.push(new Headers(init.headers).get('Content-Range')!);
    if (ranges.length === 1) return new Response(null, { status: 308, headers: { Range: 'bytes=0-8388607' } });
    return done();
  });
  await uploadYouTube(channel, file, info, signal, () => {});
  assert.deepEqual(ranges, ['bytes 0-8388607/8388612', 'bytes 8388608-8388611/8388612']);
});

test('Abort before transferring bytes, reject expired accounts and unexpected session domains', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response(null, { headers: { Location: 'https://example.org/' } }));
  await assert.rejects(uploadYouTube({ ...channel, expires: 1 }, clip, info, signal, () => {}),
    (err: Error) => err instanceof YouTubeError && err.reconnect);
  await assert.rejects(uploadYouTube(channel, clip, info, AbortSignal.abort(), () => {}), { name: 'AbortError' });
  assert.equal(mock.mock.callCount(), 0);
  await assert.rejects(uploadYouTube(channel, clip, info, signal, () => {}), /ที่อยู่/);
  assert.equal(mock.mock.callCount(), 1);
});

test('Channel selection and missing permissions do not fall back to the old account', async t => {
  let n = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    if (++n === 1) return Response.json({ items: [{ id: 'UC2', snippet: { title: 'New channel' } }] });
    if (n === 2) return Response.json({ items: [] });
    if (n === 3) return Response.json({ error: { errors: [{ reason: 'insufficientPermissions' }] } }, { status: 403 });
    return Response.json({ error: { errors: [{ reason: 'accessNotConfigured' }] } }, { status: 403 });
  });
  assert.equal((await getChannel('mock', 100, signal)).id, 'UC2');
  await assert.rejects(getChannel('mock', 100, signal), /ไม่พบช่อง/);
  await assert.rejects(getChannel('mock', 100, signal), /อนุญาต/);
  await assert.rejects(getChannel('mock', 100, signal), /Data API/);
});
