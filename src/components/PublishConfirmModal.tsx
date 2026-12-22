import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { metadata, uploadYouTube, YouTubeError, type Channel, type Upload } from '../lib/youtube';
import type { PlatformConnectionDoc, PostJobDoc } from '../types/autoport';
import type { ComposerSubmission } from '../hooks/useComposer';
import { computeScheduledTimes, utcIsoToBangkokParts } from '../utils/scheduling';
import { validateVideoForPlatform } from '../utils/validation';
import { PlatformLogo } from './PlatformLogos';
import type { useAutoQueue } from '../hooks/useAutoQueue';
import { postToSocial, SocialError, type SocialSession } from '../lib/socialPost';
import { createServerJob, uploadToServer, type ServerJob } from '../lib/serverQueue';
import { PLATFORM_LABELS, platformOf } from '../types/autoport';

export function PublishConfirmModal({
  submission, uid, channels, social, targets, serverQueue, onServerJob, onRemaining, onUploaded, onEnqueue, onSent, onReconnect, onSuccess, onClose,
}: {
  channels: Record<string, Channel>;
  social: Record<string, SocialSession>;
  /** Card keys such as 'youtube' or 'tiktok#2'. */
  targets: string[];
  /** True for admins: Instagram and TikTok posts wait on the server instead of in this browser. */
  serverQueue: boolean;
  onServerJob: (job: ServerJob) => void;
  onRemaining: (count: number) => void;
  onUploaded: (job: PostJobDoc) => void;
  onEnqueue: (entries: Parameters<ReturnType<typeof useAutoQueue>['enqueue']>[0]) => Promise<void>;
  onSent: (ids: string[]) => void;
  onReconnect: () => void;
  submission: ComposerSubmission;
  uid: string;
  onClose: () => void;
  onSuccess: (summary: string) => void;
}) {
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [reconnect, setReconnect] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const sent = useRef(new Set<string>());
  const queued = useRef(new Set<string>());
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  const sending = !!progress;
  useEffect(() => {
    if (!sending || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | undefined;
    let over = false;
    // The browser drops the lock when the tab is hidden, so ask again on return.
    const hold = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock.request('screen').then(l => { if (over) void l.release(); else lock = l; }, () => {});
    };
    hold();
    document.addEventListener('visibilitychange', hold);
    return () => { over = true; document.removeEventListener('visibilitychange', hold); void lock?.release(); };
  }, [sending]);
  const opts = submission.platformOptions;
  const isNow = submission.scheduleMode === 'now';
  const privacy = opts.youtubePrivacy || 'private';

  const plan = useMemo(() => {
    try {
      const times = computeScheduledTimes(submission.videos.length, {
        ...submission, mode: submission.scheduleMode,
      });
      const items = submission.videos.flatMap((video, i) => targets.map((nodeKey) => {
        const platform = platformOf(nodeKey);
        const content = (!submission.useSameCaption && submission.perVideoPlatformContent[video.id]?.[platform])
          || submission.globalContent;
        const upload: Upload = {
          title: content.youtubeTitle.trim(),
          description: [content.caption.trim(), content.hashtags.trim()].filter(Boolean).join('\n\n'),
          madeForKids: !!opts.youtubeMadeForKids, privacy,
          publishAt: isNow ? undefined : times[i],
        };
        const account = platform === 'youtube' ? undefined : social[nodeKey];
        const channel = channels[nodeKey];
        const { errors, warnings } = validateVideoForPlatform(video, platform, {
          ...content, platformOptions: opts,
          connection: account && { selectedPageId: account.selectedPageId, creatorInfo: account.creatorInfo } as PlatformConnectionDoc,
        });
        if (video.ownerId !== uid || !video.file) errors.push('กรุณาเลือกคลิปใหม่');
        if (platform === 'youtube') {
          if (!channel) errors.push('กรุณาเชื่อมช่อง YouTube ใหม่');
          try { metadata(upload); } catch (e) { errors.push((e as Error).message); }
        } else {
          if (!account || account.expires <= Date.now()) errors.push('กรุณาเชื่อมบัญชี ' + PLATFORM_LABELS[platform] + ' ใหม่');
        }
        return { key: nodeKey + ':' + video.id, nodeKey, platform, video, upload, content, errors, warnings };
      }));
      return { items, error: '' };
    } catch (err) {
      return { items: [], error: (err as Error).message };
    }
  }, [submission, uid, isNow, opts, privacy, targets.join(), social, channels]);

  const invalid = !plan.items.length || plan.items.some(item => item.errors.length);
  const handleConfirm = async () => {
    if (current.current || blocked || reconnect || invalid) return;
    const controller = current.current = new AbortController();
    const signal = controller.signal;
    const batchId = crypto.randomUUID();
    setError('');
    const preventClose = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener('beforeunload', preventClose);
    try {
      for (const { key, nodeKey, platform, video, upload, content } of plan.items) {
        if (sent.current.has(key)) continue;
        signal.throwIfAborted();
        onRemaining(plan.items.length - sent.current.size);
        const report = (pct: number) => setProgress('ส่ง ' + PLATFORM_LABELS[platform] + ' ' + (sent.current.size + 1) + '/' + plan.items.length + ' · ' + pct + '%');
        report(0);
        const record = (id: string, url: string, publishAt?: string) => {
          sent.current.add(key);
          if (targets.every((t) => sent.current.has(t + ':' + video.id))) onSent([video.id]);
          onUploaded({
            ...content, id: platform + '-' + id, ownerId: uid, batchId, platformOptions: opts,
            videoId: video.id, videoFileName: video.fileName, videoMimeType: video.mimeType,
            videoSizeBytes: video.sizeBytes, videoDurationSec: video.durationSec, storagePath: '', platform,
            scheduleMode: submission.scheduleMode, scheduledAt: publishAt || new Date().toISOString(),
            status: publishAt ? 'scheduled' : 'published', attempts: 1,
            lockExpiresAt: '', lockOwner: '', uncertainPublish: false, platformContainerId: '',
            publishedId: id, publishedUrl: url, errorMessage: '',
          });
        };
        const dueMs = upload.publishAt ? Date.parse(upload.publishAt) : 0;
        const nativeFacebook = platform === 'facebook' && !isNow && dueMs - Date.now() > 11 * 60000;
        if (platform !== 'youtube' && !isNow && !nativeFacebook && serverQueue && (platform === 'instagram' || platform === 'tiktok')) {
          const id = await uploadToServer(video.file!, signal, report);
          const { job } = await createServerJob({
            id, platform, nodeKey, session: social[nodeKey]!.session, dueAt: dueMs, caption: upload.description, options: opts,
            durationSec: video.durationSec, fileName: video.fileName, mimeType: video.mimeType,
          });
          onServerJob(job);
          sent.current.add(key);
          queued.current.add(key);
          if (targets.every((t) => sent.current.has(t + ':' + video.id))) onSent([video.id]);
          continue;
        }
        if (platform !== 'youtube' && !isNow && !nativeFacebook) {
          // Instagram and TikTok cannot schedule, so this page keeps the clip and posts it when the time comes.
          await onEnqueue([{
            batchId, platform, nodeKey, videoId: video.id, fileName: video.fileName, mimeType: video.mimeType,
            sizeBytes: video.sizeBytes, durationSec: video.durationSec, file: video.file!,
            caption: upload.description, options: opts, dueAt: dueMs,
          }]);
          sent.current.add(key);
          queued.current.add(key);
          if (targets.every((t) => sent.current.has(t + ':' + video.id))) onSent([video.id]);
          continue;
        }
        if (platform === 'youtube') {
          const result = await uploadYouTube(channels[nodeKey], video.file!, upload, signal, report);
          record(result.id, 'https://youtu.be/' + result.id, result.publishAt);
          if ((!isNow && !result.publishAt) || result.privacy !== (isNow ? privacy : 'private')) {
            throw new YouTubeError('YouTube รับคลิปแล้ว โปรดตรวจเวลาและการมองเห็นใน Studio ก่อนส่งคลิปอื่น', false, true);
          }
        } else {
          const result = await postToSocial(platform, social[nodeKey]!, video.file!, upload.description, opts, video.durationSec, signal, report,
            nativeFacebook ? Math.round(dueMs / 1000) : undefined);
          record(result.id, result.url, nativeFacebook ? upload.publishAt : undefined);
        }
      }
      const waiting = queued.current.size;
      const done = sent.current.size - waiting;
      onSuccess([done && 'ส่งสำเร็จ ' + done + ' โพสต์', waiting && 'เข้าคิว ' + waiting + ' โพสต์ เว็บจะโพสต์เมื่อถึงเวลา'].filter(Boolean).join(' · '));
    } catch (err) {
      if (err instanceof YouTubeError) {
        setError(err.message);
        setReconnect(err.reconnect);
        setBlocked(err.uncertain);
      } else if (err instanceof SocialError) {
        setError(err.message);
        setBlocked(err.uncertain);
      } else {
        setBlocked(true);
        setError('การส่งหยุดลง ตรวจที่แพลตฟอร์มก่อนส่งซ้ำ');
      }
    } finally {
      window.removeEventListener('beforeunload', preventClose);
      current.current = null;
      setProgress('');
      onRemaining(0);
    }
  };

  return (
    <div className="backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center p-3"
      role="dialog" aria-modal="true" aria-label="ตรวจก่อนโพสต์">
      <div className="rise w-full max-w-xl bg-mist rounded-[28px] overflow-hidden flex flex-col max-h-[92dvh]">
        <header className="p-5 flex items-center justify-between gap-4">
          <h2 className="text-2xl">ตรวจก่อนโพสต์</h2>
          <button disabled={!!progress} onClick={onClose} aria-label="ปิด" className="icon-btn bg-white"><X /></button>
        </header>
        <div className="px-5 pb-5 overflow-y-auto space-y-3">
          {targets.filter((t) => platformOf(t) === 'youtube' && channels[t]).map((t) => <section key={t} className="rounded-2xl p-4 bg-white space-y-1">
            <p className="font-semibold flex items-center gap-2"><PlatformLogo platform="youtube" className="w-6 h-6" />{channels[t].name}</p>
            <p className="text-muted text-sm break-all">{channels[t].id}</p>
            <p className="font-semibold">{!isNow ? 'ส่วนตัวจนถึงเวลาที่ตั้ง แล้วเผยแพร่สาธารณะ' :
              ({ public: 'สาธารณะ', unlisted: 'ไม่เป็นสาธารณะ', private: 'ส่วนตัว' })[privacy]}</p>
            <p className="text-sm">{opts.youtubeMadeForKids ? 'ทำมาเพื่อเด็ก' : 'ไม่ได้ทำมาเพื่อเด็ก'} · ไม่แจ้งเตือนผู้ติดตาม</p>
          </section>)}
          {targets.filter((t) => platformOf(t) !== 'youtube').map((t) => <section key={t} className="rounded-2xl p-4 bg-white">
            <p className="font-semibold flex items-center gap-2"><PlatformLogo platform={platformOf(t)} className="w-6 h-6" />
              {platformOf(t) === 'facebook'
                ? 'เพจ ' + (social[t]?.pages.find(p => p.id === social[t]?.selectedPageId)?.name || 'ยังไม่ได้เลือก')
                : social[t]?.accountName}</p>
            {platformOf(t) === 'facebook' && <p className="text-sm">เผยแพร่สาธารณะบนเพจ</p>}
          </section>)}
          <p className="text-muted text-sm">ส่งจากแท็บนี้ กรุณาเปิดแท็บไว้จนส่งครบ</p>
          {!isNow && serverQueue && targets.some(t => ['instagram', 'tiktok'].includes(platformOf(t))) && <p className="note note-warn">
            Instagram และ TikTok: เว็บจะอัปโหลดคลิปไปเก็บบนเซิร์ฟเวอร์ของคุณก่อน (ต้องเปิดแท็บไว้จนอัปโหลดเสร็จ) แล้วเซิร์ฟเวอร์โพสต์ให้เองเมื่อถึงเวลา ปิดเว็บได้ และคลิปจะถูกลบหลังโพสต์</p>}
          {!isNow && !serverQueue && targets.some(t => ['instagram', 'tiktok'].includes(platformOf(t))) && <p className="note note-warn">
            Instagram และ TikTok ไม่มีระบบตั้งเวลา เว็บจะเก็บคลิปไว้ในเครื่องนี้และโพสต์เมื่อถึงเวลา ต้องเปิดเว็บทิ้งไว้
            (ถ้าปิดไป จะโพสต์ต่อเมื่อเปิดเว็บอีกครั้ง) · YouTube และ Facebook ตั้งเวลาไว้ที่แพลตฟอร์ม ปิดเว็บได้</p>}
          {plan.items.map(({ key, nodeKey, platform, video, upload, errors, warnings }) => (
            <article key={key} className="p-4 bg-white rounded-2xl flex gap-3">
              <video src={video.previewUrl} muted playsInline controls preload="metadata" className="w-28 h-36 rounded-xl bg-ink" />
              <div className="min-w-0 break-words">
                <h3>{PLATFORM_LABELS[platform]}{nodeKey.includes('#') ? ' ' + nodeKey.split('#')[1] : ''}{platform === 'youtube' ? ' · ' + upload.title : ''}</h3>
                <p className="text-sm text-muted">{video.fileName}</p>
                <p className="whitespace-pre-wrap">{upload.description}</p>
                <p className="text-sm font-semibold">{queued.current.has(key) ? 'เข้าคิวแล้ว' : sent.current.has(key) ? 'รับแล้ว' :
                  upload.publishAt ? utcIsoToBangkokParts(upload.publishAt).display : 'ตอนนี้เลย'}</p>
                {warnings.map(msg => <p key={msg} className="text-sm text-muted">{msg}</p>)}
                {errors.map(msg => <p key={msg} className="text-coral">{msg}</p>)}
              </div>
            </article>
          ))}
        </div>
        {(error || plan.error) && <p role="alert" className="note note-bad mx-5 mb-3">{error || plan.error}</p>}
        <footer className="p-4 bg-white flex gap-3">
          <button className="btn btn-soft" onClick={() => progress ? current.current?.abort() : onClose}>
            {progress ? 'หยุดส่ง' : 'กลับไปแก้ไข'}
          </button>
          {reconnect ? <button className="btn btn-ink flex-1" onClick={onReconnect}>เชื่อมใหม่</button> :
            <button className="btn btn-go flex-1" disabled={!!progress || invalid || blocked} onClick={handleConfirm}>
              {progress || (blocked ? 'หยุดส่งแล้ว' : invalid ? 'ตรวจข้อมูลก่อน' :
                (isNow ? 'ยืนยันโพสต์ ' : 'ยืนยันตั้งเวลา ') + (plan.items.length - sent.current.size) + ' โพสต์')}
            </button>}
        </footer>
      </div>
    </div>
  );
}
