import test from 'node:test';
import assert from 'node:assert/strict';
import { folderAndName, runArchive, type ArchiveApi } from './archive.ts';
import type { ArchiveItem } from './adminApi.ts';

const item = (id: string, over: Partial<ArchiveItem> = {}): ArchiveItem => ({
  uid: 'U', id, size: 5, url: 'https://r2.test/' + id, name: id + '.mp4', mimeType: 'video/mp4', createdAt: Date.UTC(2026, 11, 22, 3, 30), job: null, ...over,
});

/** A stand-in for the page, the Zbackup tab and the files it keeps. */
function world(opts: { rejectName?: string; wrongOrigin?: boolean } = {}) {
  const listeners: Array<(e: any) => void> = [];
  (globalThis as any).window = { addEventListener: (_t: string, fn: any) => listeners.push(fn), removeEventListener: (_t: string, fn: any) => listeners.splice(listeners.indexOf(fn), 1) };
  const received: Array<{ name: string; folder: string[] }> = [];
  const popup: any = {
    postMessage(msg: any, _origin: string, ports: MessagePort[]) {
      if (msg.type !== 'autoport:archive-go') return;
      const port = ports[0];
      port.onmessage = ({ data }: any) => {
        if (data.type !== 'file') return;
        if (data.file.name === opts.rejectName) return void port.postMessage({ type: 'error', index: data.index, error: 'ปฏิเสธ' });
        received.push({ name: data.file.name, folder: data.folder });
        port.postMessage({ type: 'stored', index: data.index, size: data.file.size });
      };
    },
  };
  const w = { popup, id: 'abc', origin: 'https://zbackup.test' };
  setTimeout(() => listeners.forEach(l => l({ source: popup, origin: opts.wrongOrigin ? 'https://evil.test' : w.origin, data: { type: 'zbackup:archive-ready', id: 'abc' } })), 5);
  (globalThis as any).fetch = async (url: string) => new Response(new Uint8Array(5), { status: url.endsWith('missing') ? 404 : 200 });
  return { w, received };
}
const hooks = () => { const log: string[] = []; return { log, h: { status: () => {}, stored: (i: ArchiveItem) => log.push('stored ' + i.id), failed: (i: ArchiveItem, why: string) => log.push('failed ' + i.id + ' ' + why) } }; };

test('folder and file name follow the clip date (Bangkok time)', () => {
  assert.deepEqual(folderAndName(item('a')), { folder: ['zautoport-archive', '2026-12'], name: '2026-12-22_1030_a.mp4' });
});

test('a clip is freed only after Zbackup stored it, and a waiting post gets its details file', async () => {
  const { w, received } = world();
  const confirmed: string[] = [];
  const api: ArchiveApi = {
    plan: async () => ({ items: [item('a'), item('b', { job: { platform: 'tiktok', nodeKey: 'tiktok', caption: 'hi', options: {}, dueAt: 5, status: 'waiting' } })] }),
    confirm: async (_u, id) => { confirmed.push(id + '@' + received.length); return { freed: 5 }; },
  };
  const { log, h } = hooks();
  const out = await runArchive(w, 'all', h, new AbortController().signal, api);
  assert.deepEqual(out, { stored: 2, failed: 0, freed: 10 });
  assert.deepEqual(received.map(r => r.name), ['2026-12-22_1030_a.mp4', '2026-12-22_1030_b.mp4', '2026-12-22_1030_b.mp4.json']);
  assert.deepEqual(confirmed, ['a@1', 'b@3']); // each confirmation came after its own files arrived
  assert.deepEqual(log, ['stored a', 'stored b']);
});

test('a refused or missing clip is not confirmed, so it stays on the server', async () => {
  const { w } = world({ rejectName: '2026-12-22_1030_b.mp4' });
  const confirmed: string[] = [];
  const api: ArchiveApi = {
    plan: async () => ({ items: [item('a'), item('b'), item('missing')] }),
    confirm: async (_u, id) => { confirmed.push(id); return { freed: 5 }; },
  };
  const { log, h } = hooks();
  const out = await runArchive(w, 'orphans', h, new AbortController().signal, api);
  assert.deepEqual(confirmed, ['a']);
  assert.equal(out.failed, 2);
  assert.ok(log.some(l => l.startsWith('failed b ปฏิเสธ')) && log.some(l => l.startsWith('failed missing')));
});

test('a reply from the wrong address is ignored', async () => {
  const { w } = world({ wrongOrigin: true });
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 100);
  const confirmed: string[] = [];
  const out = await runArchive(w, 'orphans', hooks().h, ac.signal, { plan: async () => ({ items: [item('a')] }), confirm: async (_u, id) => { confirmed.push(id); return { freed: 5 }; } });
  assert.deepEqual(confirmed, []);
  assert.equal(out.stored, 0);
});
