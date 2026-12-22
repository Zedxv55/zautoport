import type { PlatformOptions } from '../types/autoport';
import type { SocialPlatform } from './socialPost';

/** A post waiting for its time. The clip is kept in this browser (IndexedDB) so a refresh does not lose it. */
export interface QueueItem {
  id: string;
  uid: string;
  batchId: string;
  platform: SocialPlatform;
  /** Card the post belongs to ('tiktok#2'); older items have none and use the platform name. */
  nodeKey?: string;
  videoId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  file: File;
  caption: string;
  options: PlatformOptions;
  dueAt: number;
  status: 'waiting' | 'sending';
}

const request = <T,>(run: (store: IDBObjectStore) => IDBRequest<T>, write = false, name = 'items'): Promise<T> =>
  new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('เบราว์เซอร์นี้เก็บคิวไม่ได้'));
    const open = indexedDB.open('zautoport-queue', 2);
    open.onupgradeneeded = () => {
      for (const store of ['items', 'drafts']) {
        if (!open.result.objectStoreNames.contains(store)) open.result.createObjectStore(store, { keyPath: 'id' });
      }
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(name, write ? 'readwrite' : 'readonly');
      const req = run(tx.objectStore(name));
      tx.oncomplete = () => { db.close(); resolve(req.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error || new Error('เก็บคิวไม่สำเร็จ พื้นที่ในเครื่องอาจเต็ม')); };
    };
  });

export const putItem = (item: QueueItem) => request(s => s.put(item), true);
export const deleteItem = (id: string) => request(s => s.delete(id), true);
export const listItems = (uid: string) =>
  request<QueueItem[]>(s => s.getAll()).then(all => all.filter(i => i.uid === uid)).catch((): QueueItem[] => []);

/** Clips chosen in the composer but not posted yet, so a refresh keeps them. */
export interface Draft {
  id: string; uid: string; file: File; fileName: string; mimeType: string; sizeBytes: number;
  durationSec: number; width: number; height: number;
}
export const putDraft = (draft: Draft) => request(s => s.put(draft), true, 'drafts');
export const deleteDraft = (id: string) => request(s => s.delete(id), true, 'drafts');
export const putDraftOrder = (uid: string, order: string[]) =>
  request(s => s.put({ id: 'order:' + uid, order }), true, 'drafts');
export async function listDrafts(uid: string): Promise<Draft[]> {
  try {
    const all = await request<any[]>(s => s.getAll(), false, 'drafts');
    const order: string[] = all.find(d => d.id === 'order:' + uid)?.order || [];
    const mine = all.filter((d): d is Draft => d.uid === uid && d.file instanceof Blob);
    return mine.sort((x, y) => order.indexOf(x.id) - order.indexOf(y.id));
  } catch { return []; }
}
