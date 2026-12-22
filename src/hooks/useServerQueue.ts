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
  const busy = useRef(false);
  const waiting = useRef(true);
  const refresh = useCallback(async () => {
    if (busy.current) return; // one request at a time, however many callers
    busy.current = true;
    try {
      const { jobs } = await listServerJobs();
      waiting.current = jobs.some(j => j.status === 'waiting' || j.status === 'working');
      for (const j of jobs) {
        const doc = serverJobDoc(uid, j);
        cb.current.onJob(doc);
        cb.current.onJobUpdate(doc.id, { status: doc.status, errorMessage: doc.errorMessage, publishedId: doc.publishedId, publishedUrl: doc.publishedUrl, uncertainPublish: doc.uncertainPublish });
      }
    } catch { /* offline: try again later */ }
    finally { busy.current = false; }
  }, [uid]);
  useEffect(() => {
    let dead = false;
    void serverQueueEnabled().then(on => { if (!dead) setEnabled(on); });
    return () => { dead = true; };
  }, [uid]);
  // Ask every 30 s while something is waiting, and only every 5 min when nothing is.
  const kicked = useRef(0);
  const [kick, setKick] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let timer = 0;
    let stopped = false;
    const loop = async () => {
      if (document.visibilityState === 'visible') await refresh();
      if (!stopped) timer = window.setTimeout(loop, waiting.current ? 30000 : 300000);
    };
    void loop();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [enabled, refresh, kick]);
  /** Call after adding a job, so the page checks sooner and keeps checking while it waits. */
  const watch = useCallback(() => { waiting.current = true; kicked.current += 1; setKick(kicked.current); }, []);
  return { enabled, refresh, watch };
}
