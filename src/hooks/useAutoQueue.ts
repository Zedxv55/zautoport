import { useCallback, useEffect, useRef, useState } from 'react';
import { deleteItem, listItems, putItem, type QueueItem } from '../lib/autoQueue';
import { postToSocial, SocialError, type SocialSession } from '../lib/socialPost';
import type { PlatformId, PostJobDoc } from '../types/autoport';

export const jobIdOf = (item: Pick<QueueItem, 'id'>) => 'q-' + item.id;

function jobOf(item: QueueItem, status: PostJobDoc['status'] = 'scheduled', errorMessage = ''): PostJobDoc {
  return {
    id: jobIdOf(item), ownerId: item.uid, batchId: item.batchId, videoId: item.videoId, videoFileName: item.fileName,
    storagePath: '', videoMimeType: item.mimeType, videoSizeBytes: item.sizeBytes, videoDurationSec: item.durationSec,
    platform: item.platform, caption: item.caption, hashtags: '', youtubeTitle: '', platformOptions: item.options,
    scheduleMode: 'scheduled', scheduledAt: new Date(item.dueAt).toISOString(), status, attempts: 0,
    lockExpiresAt: '', lockOwner: '', uncertainPublish: false, platformContainerId: '',
    publishedId: '', publishedUrl: '', errorMessage,
  };
}

type NewItem = Omit<QueueItem, 'id' | 'uid' | 'status'>;

/**
 * Posts clips by itself when their time comes, one at a time, while this page is open.
 * A failed post is never retried automatically: a lost reply may still have posted, and a retry would duplicate it.
 */
export function useAutoQueue({ uid, social, onJob, onJobUpdate, onNotify }: {
  uid: string;
  social: Record<string, SocialSession>;
  onJob: (job: PostJobDoc) => void;
  onJobUpdate: (id: string, patch: Partial<PostJobDoc>) => void;
  onNotify: (msg: { type: 'info' | 'error' | 'success'; text: string }) => void;
}) {
  const [items, setItems] = useState<QueueItem[]>([]);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const socialRef = useRef(social);
  socialRef.current = social;
  const callbacks = useRef({ onJob, onJobUpdate, onNotify });
  callbacks.current = { onJob, onJobUpdate, onNotify };
  const busy = useRef(false);
  const current = useRef<{ id: string; controller: AbortController } | null>(null);
  const cancelled = useRef(new Set<string>());
  const warned = useRef(new Set<string>());

  useEffect(() => {
    let dead = false;
    void listItems(uid).then(list => {
      if (dead) return;
      const waiting: QueueItem[] = [];
      // After time away, move each batch later by the downtime so its original gaps are kept.
      const groups = new Map<string, QueueItem[]>();
      for (const item of list) {
        if (item.status === 'sending') continue;
        const key = item.batchId + (item.nodeKey || item.platform);
        groups.set(key, [...(groups.get(key) || []), item]);
      }
      for (const group of groups.values()) {
        const first = Math.min(...group.map(i => i.dueAt));
        if (first >= Date.now() - 5 * 60000) continue;
        const shift = Date.now() + 15000 - first;
        for (const item of group) {
          item.dueAt += shift;
          void putItem(item).catch(() => {});
        }
      }
      for (const item of list) {
        if (item.status === 'sending') {
          void deleteItem(item.id).catch(() => {});
          callbacks.current.onJob(jobOf(item, 'failed', 'การส่งขาดช่วงตอนปิดหรือรีเฟรชเว็บ ตรวจที่แพลตฟอร์มก่อนส่งซ้ำ'));
        } else {
          waiting.push(item);
          callbacks.current.onJob(jobOf(item));
        }
      }
      setItems(waiting);
      if (waiting.length) callbacks.current.onNotify({ type: 'info', text: 'มี ' + waiting.length + ' โพสต์ในคิว เว็บจะโพสต์เมื่อถึงเวลา' });
    });
    return () => { dead = true; current.current?.controller.abort(); };
  }, [uid]);

  const finish = useCallback((id: string) => {
    void deleteItem(id).catch(() => {});
    setItems(list => list.filter(i => i.id !== id));
  }, []);

  const tick = useCallback(async () => {
    if (busy.current) return;
    const due = itemsRef.current.filter(i => i.status === 'waiting' && i.dueAt <= Date.now())
      .sort((a, b) => a.dueAt - b.dueAt);
    for (const item of due) {
      const account = socialRef.current[item.nodeKey || item.platform];
      if (!account || account.expires <= Date.now()) {
        // The workspace is renewing it; stay quiet while a renewal is still possible.
        if (account?.renewUntil && account.renewUntil > Date.now()) continue;
        if (!warned.current.has(item.nodeKey || item.platform)) {
          warned.current.add(item.nodeKey || item.platform);
          callbacks.current.onNotify({ type: 'error', text: 'ถึงเวลาโพสต์แล้วแต่สิทธิ์ ' + item.platform + ' หมดอายุ กดเชื่อมบัญชีใหม่ คิวจะโพสต์ต่อเอง' });
        }
        continue;
      }
      warned.current.delete(item.nodeKey || item.platform);
      busy.current = true;
      const controller = new AbortController();
      current.current = { id: item.id, controller };
      const sending = { ...item, status: 'sending' as const };
      setItems(list => list.map(i => i.id === item.id ? sending : i));
      callbacks.current.onJobUpdate(jobIdOf(item), { status: 'processing' });
      try {
        await putItem(sending);
        const result = await postToSocial(item.platform, account, item.file, item.caption, item.options,
          item.durationSec, controller.signal, () => {});
        finish(item.id);
        callbacks.current.onJobUpdate(jobIdOf(item), { status: 'published', publishedId: result.id, publishedUrl: result.url, errorMessage: '' });
      } catch (e) {
        finish(item.id);
        if (cancelled.current.delete(item.id)) {
          callbacks.current.onJobUpdate(jobIdOf(item), { status: 'cancelled', errorMessage: '' });
        } else {
          const uncertain = e instanceof SocialError && e.uncertain;
          callbacks.current.onJobUpdate(jobIdOf(item), {
            status: 'failed', uncertainPublish: uncertain,
            errorMessage: e instanceof Error && e.message ? e.message : 'ส่งไม่สำเร็จ ตรวจที่แพลตฟอร์มก่อนส่งซ้ำ',
          });
        }
      } finally {
        current.current = null;
        busy.current = false;
      }
      return;
    }
  }, [finish]);

  useEffect(() => {
    void tick();
    const timer = window.setInterval(() => void tick(), 10000);
    const wake = () => { if (document.visibilityState === 'visible') void tick(); };
    document.addEventListener('visibilitychange', wake);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', wake); };
  }, [tick, items.length, social]);

  const pending = items.length > 0;
  useEffect(() => {
    if (!pending || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | undefined;
    let over = false;
    const hold = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock.request('screen').then(l => { if (over) void l.release(); else lock = l; }, () => {});
    };
    hold();
    document.addEventListener('visibilitychange', hold);
    return () => { over = true; document.removeEventListener('visibilitychange', hold); void lock?.release(); };
  }, [pending]);

  const enqueue = useCallback(async (entries: NewItem[]) => {
    const added: QueueItem[] = entries.map(e => ({ ...e, id: crypto.randomUUID(), uid, status: 'waiting' }));
    try {
      for (const item of added) await putItem(item);
    } catch (e) {
      await Promise.all(added.map(i => deleteItem(i.id).catch(() => {})));
      throw new SocialError((e instanceof Error && e.message) || 'เก็บคิวไม่สำเร็จ พื้นที่ในเครื่องอาจเต็ม');
    }
    setItems(list => [...list, ...added]);
    added.forEach(i => callbacks.current.onJob(jobOf(i)));
  }, [uid]);

  const cancel = useCallback((jobId: string) => {
    const item = itemsRef.current.find(i => jobIdOf(i) === jobId);
    if (!item) return;
    if (current.current?.id === item.id) {
      cancelled.current.add(item.id);
      current.current.controller.abort();
      return;
    }
    finish(item.id);
    callbacks.current.onJobUpdate(jobId, { status: 'cancelled', errorMessage: '' });
  }, [finish]);

  return { enqueue, cancel, waiting: items.length };
}
