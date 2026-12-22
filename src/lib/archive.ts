import type { ArchiveItem } from './adminApi';
import { utcIsoToBangkokParts } from '../utils/scheduling';

// Moves clips from the server store into Zbackup, one by one, through the Zbackup tab this page opens.
// A clip is freed from the server store only after Zbackup says it is stored (and the size matches).

export const zbackupOrigin = () =>
  location.origin === 'https://zport-three.vercel.app' ? 'https://zbackup.zeetos.workers.dev'
  : location.origin === 'http://localhost:3100' ? 'http://localhost:3000' : '';

/** Call straight from a click: browsers only allow the popup then. */
export function openZbackup() {
  const origin = zbackupOrigin();
  if (!origin) return null;
  const id = crypto.randomUUID();
  const popup = window.open(origin + '/#archive=' + id, '_blank');
  return popup ? { popup, id, origin } : null;
}

export interface Hooks { status: (text: string) => void; stored: (item: ArchiveItem) => void; failed: (item: ArchiveItem, why: string) => void }

const safeName = (name: string) => name.replace(/[\\/\0]/g, '_').slice(0, 120) || 'clip.mp4';

export function folderAndName(item: ArchiveItem) {
  const when = utcIsoToBangkokParts(new Date(item.createdAt).toISOString());
  return {
    folder: ['zautoport-archive', when.date.slice(0, 7)],
    name: `${when.date}_${when.time.replace(':', '')}_${safeName(item.name)}`,
  };
}

function waitForZbackup(w: { popup: Window; id: string; origin: string }, signal: AbortSignal): Promise<MessagePort> {
  return new Promise((resolve, reject) => {
    const stop = AbortSignal.any([signal, AbortSignal.timeout(180000)]);
    const done = (fn: () => void) => { window.removeEventListener('message', onMessage); fn(); };
    const onMessage = (e: MessageEvent) => {
      if (e.source !== w.popup || e.origin !== w.origin || e.data?.type !== 'zbackup:archive-ready' || e.data.id !== w.id) return;
      const channel = new MessageChannel();
      w.popup.postMessage({ type: 'autoport:archive-go', id: w.id }, w.origin, [channel.port2]);
      done(() => resolve(channel.port1));
    };
    window.addEventListener('message', onMessage);
    stop.addEventListener('abort', () => done(() => reject(new Error('Zbackup ไม่ตอบ ตรวจว่าล็อกอิน Zbackup แล้วลองอีกครั้ง'))), { once: true });
  });
}

/** Sends one file and waits for the answer to that index. */
function send(port: MessagePort, index: number, total: number, folder: string[], file: File, signal: AbortSignal) {
  return new Promise<{ size: number }>((resolve, reject) => {
    const stop = AbortSignal.any([signal, AbortSignal.timeout(30 * 60000)]);
    port.onmessage = ({ data }) => {
      if (data?.index !== index) return;
      if (data.type === 'stored') resolve({ size: data.size });
      else if (data.type === 'error') reject(new Error(data.error || 'Zbackup เก็บไฟล์ไม่สำเร็จ'));
    };
    stop.addEventListener('abort', () => reject(new Error('หมดเวลารอ Zbackup')), { once: true });
    port.postMessage({ type: 'file', index, total, folder, file });
  });
}

export interface ArchiveApi {
  plan: (scope: 'orphans' | 'all') => Promise<{ items: ArchiveItem[] }>;
  confirm: (uid: string, id: string, size: number) => Promise<{ freed: number }>;
}
const realApi = async (): Promise<ArchiveApi> => {
  const m = await import('./adminApi');
  return { plan: m.archivePlan, confirm: m.archiveConfirm };
};

export async function runArchive(
  w: { popup: Window; id: string; origin: string }, scope: 'orphans' | 'all', hooks: Hooks, signal: AbortSignal,
  api?: ArchiveApi,
): Promise<{ stored: number; failed: number; freed: number }> {
  const out = { stored: 0, failed: 0, freed: 0 };
  try {
    hooks.status('กำลังดูรายการคลิปบนเซิร์ฟเวอร์…');
    const { plan, confirm } = api ?? await realApi();
    const { items } = await plan(scope);
    if (!items.length) { hooks.status('ไม่มีคลิปให้ย้าย'); return out; }
    hooks.status('รอแท็บ Zbackup (ถ้ายังไม่ได้ล็อกอิน ให้ล็อกอินในแท็บนั้น)…');
    const port = await waitForZbackup(w, signal);
    let n = 0;
    for (const item of items) {
      signal.throwIfAborted();
      n += 1;
      const { folder, name } = folderAndName(item);
      try {
        hooks.status(`ดึงคลิป ${n}/${items.length} จากที่เก็บ · ${item.name}`);
        const res = await fetch(item.url, { signal: AbortSignal.any([signal, AbortSignal.timeout(20 * 60000)]) });
        if (!res.ok) throw new Error('ดึงคลิปจากที่เก็บไม่ได้ (' + res.status + ')');
        const blob = await res.blob();
        if (blob.size !== item.size) throw new Error('ดึงคลิปมาไม่ครบ');
        hooks.status(`ส่งเข้า Zbackup ${n}/${items.length} · ${name}`);
        const stored = await send(port, n * 2, items.length * 2, folder, new File([blob], name, { type: item.mimeType }), signal);
        // The job details go next to the clip, so a waiting post can be set up again from Zbackup.
        if (item.job) {
          const note = new File([JSON.stringify({ kind: 'zautoport-waiting-post', clip: name, ...item.job, dueAtIso: new Date(item.job.dueAt).toISOString() }, null, 2)], name + '.json', { type: 'application/json' });
          await send(port, n * 2 + 1, items.length * 2, folder, note, signal);
        }
        const { freed } = await confirm(item.uid, item.id, stored.size);
        out.stored += 1; out.freed += freed;
        hooks.stored(item);
      } catch (e) {
        if (signal.aborted) throw e;
        out.failed += 1;
        hooks.failed(item, (e as Error).message);
      }
    }
    port.postMessage({ type: 'done' });
    port.close();
    return out;
  } catch (e) {
    hooks.status((e as Error).message);
    return out;
  }
}
