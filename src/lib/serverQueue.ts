import { auth } from './firebase';
import { SocialError } from './socialPost';
import type { PlatformOptions } from '../types/autoport';

export interface ServerJob {
  id: string; nodeKey: string; platform: 'instagram' | 'tiktok'; fileName: string; mimeType: string; size: number;
  durationSec: number; caption: string; dueAt: number;
  status: 'waiting' | 'working' | 'done' | 'failed' | 'cancelled';
  resultId?: string; resultUrl?: string; error?: string; uncertain?: boolean;
}

async function post<T = any>(path: string, body: object = {}): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch('/api/queue/' + path, {
    method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(30000),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'ติดต่อเซิร์ฟเวอร์ไม่สำเร็จ');
  return data;
}

/** True only for admins on a server that has the clip store set up. */
export const serverQueueEnabled = () => post('status').then(d => !!d.enabled, () => false);

/** Sends the clip straight from the browser to the store. Returns the id used to create the job. */
export async function uploadToServer(file: File, signal: AbortSignal, progress: (pct: number) => void): Promise<string> {
  let target: { id: string; url: string };
  try { target = await post('upload-url', { size: file.size, mimeType: file.type }); }
  catch (e) { throw new SocialError((e as Error).message); }
  await new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const xhr = new XMLHttpRequest();
    const fail = () => reject(new SocialError('อัปโหลดคลิปขึ้นเซิร์ฟเวอร์ไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่'));
    xhr.upload.onprogress = e => { if (e.lengthComputable) progress(Math.min(99, Math.round(e.loaded / e.total * 100))); };
    xhr.onload = () => xhr.status >= 200 && xhr.status < 300 ? resolve() : fail();
    xhr.onerror = xhr.onabort = fail;
    signal.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.open('PUT', target.url);
    xhr.setRequestHeader('Content-Type', file.type);
    xhr.send(file);
  });
  progress(100);
  return target.id;
}

export interface NewServerJob {
  id: string; platform: 'instagram' | 'tiktok'; nodeKey: string; session: string; dueAt: number; caption: string;
  options: PlatformOptions; durationSec: number; fileName: string; mimeType: string;
}
export const createServerJob = (job: NewServerJob): Promise<{ job: ServerJob }> =>
  post('jobs', job).catch((e) => { throw new SocialError((e as Error).message); });
export const listServerJobs = (before?: number): Promise<{ jobs: ServerJob[]; nextBefore: number | null }> => post('list', before ? { before } : {});
export const cancelServerJob = (id: string) => post('cancel', { id });
export const forgetServerAccount = (nodeKey: string) => post('forget', { nodeKey }).catch(() => {});
