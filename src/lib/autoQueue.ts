import type { PlatformOptions } from '../types/autoport';
import type { SocialPlatform } from './socialPost';

/** A post waiting for its time. The clip is kept in this browser (IndexedDB) so a refresh does not lose it. */
export interface QueueItem {
  id: string;
  uid: string;
  batchId: string;
  platform: SocialPlatform;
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

const request = <T,>(run: (store: IDBObjectStore) => IDBRequest<T>, write = false): Promise<T> =>
  new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('เบราว์เซอร์นี้เก็บคิวไม่ได้'));
    const open = indexedDB.open('zautoport-queue', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('items', { keyPath: 'id' });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('items', write ? 'readwrite' : 'readonly');
      const req = run(tx.objectStore('items'));
      tx.oncomplete = () => { db.close(); resolve(req.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error || new Error('เก็บคิวไม่สำเร็จ พื้นที่ในเครื่องอาจเต็ม')); };
    };
  });

export const putItem = (item: QueueItem) => request(s => s.put(item), true);
export const deleteItem = (id: string) => request(s => s.delete(id), true);
export const listItems = (uid: string) =>
  request<QueueItem[]>(s => s.getAll()).then(all => all.filter(i => i.uid === uid)).catch((): QueueItem[] => []);
