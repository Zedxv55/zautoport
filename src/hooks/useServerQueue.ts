import { useCallback, useEffect, useRef, useState } from 'react';
import { listServerJobs, serverQueueEnabled, type ServerJob } from '../lib/serverQueue';
import type { PostJobDoc } from '../types/autoport';

const STATUS = { waiting: 'scheduled', working: 'processing', done: 'published', failed: 'failed', cancelled: 'cancelled' } as const;

export const serverJobId = (id: string) => 's-' + id;

export function serverJobDoc(uid: string, j: ServerJob): PostJobDoc {
  return {
    id: serverJobId(j.id), ownerId: uid, batchId: '', videoId: j.id, videoFileName: j.fileName, storagePath: '',
    videoMimeType: j.mimeType, videoSizeBytes: j.size, videoDurationSec: j.durationSec, platform: j.platform,
    caption: j.caption, hashtags: '', youtubeTitle: '', platformOptions: {}, scheduleMode: 'scheduled',
    scheduledAt: new Date(j.dueAt).toISOString(), status: STATUS[j.status], attempts: 0, lockExpiresAt: '',
    lockOwner: '', uncertainPublish: !!j.uncertain, platformContainerId: '', publishedId: j.resultId || '',
    publishedUrl: j.resultUrl || '', errorMessage: j.error || '',
  };
}

/** Shows posts that wait on the server (admin only) and keeps their status fresh, also after a refresh. */
export function useServerQueue(uid: string, onJob: (job: PostJobDoc) => void, onJobUpdate: (id: string, patch: Partial<PostJobDoc>) => void) {
  const [enabled, setEnabled] = useState(false);
  const cb = useRef({ onJob, onJobUpdate });
  cb.current = { onJob, onJobUpdate };
  const refresh = useCallback(async () => {
    try {
      for (const j of await listServerJobs()) {
        const doc = serverJobDoc(uid, j);
        cb.current.onJob(doc);
        cb.current.onJobUpdate(doc.id, { status: doc.status, errorMessage: doc.errorMessage, publishedId: doc.publishedId, publishedUrl: doc.publishedUrl, uncertainPublish: doc.uncertainPublish });
      }
    } catch { /* offline: try again later */ }
  }, [uid]);
  useEffect(() => {
    let dead = false;
    void serverQueueEnabled().then(on => { if (!dead) setEnabled(on); });
    return () => { dead = true; };
  }, [uid]);
  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, 30000);
    return () => window.clearInterval(timer);
  }, [enabled, refresh]);
  return { enabled, refresh };
}
