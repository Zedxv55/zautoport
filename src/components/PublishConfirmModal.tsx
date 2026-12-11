import { useMemo, useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { X } from 'lucide-react';
import { auth, db, handleFirestoreError } from '../lib/firebase';
import type { PlatformConnectionDoc, PlatformId } from '../types/autoport';
import { computeScheduledTimes, utcIsoToBangkokParts } from '../utils/scheduling';
import { validateVideoForPlatform } from '../utils/validation';
import type { ComposerSubmission } from '../hooks/useComposer';
import { PlatformLogo } from './PlatformLogos';
import { Flaps, PlaneIcon } from './Sky';

interface PlannedJob {
  videoId: string;
  videoFileName: string;
  storagePath: string;
  videoMimeType: string;
  videoSizeBytes: number;
  videoDurationSec: number;
  platform: PlatformId;
  caption: string;
  hashtags: string;
  youtubeTitle: string;
  scheduledAt: string;
  bangkokDisplay: string;
  errors: string[];
  warnings: string[];
}

export function PublishConfirmModal({
  submission,
  activePlatforms,
  connections,
  uid,
  onClose,
  onSuccess,
}: {
  submission: ComposerSubmission | null;
  activePlatforms: PlatformId[];
  connections: Partial<Record<PlatformId, PlatformConnectionDoc>>;
  uid: string;
  onClose: () => void;
  onSuccess: (summaryMsg: string) => void;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const { plannedJobs, scheduleError } = useMemo(() => {
    if (!submission) return { plannedJobs: [] as PlannedJob[], scheduleError: '' };
    try {
      const scheduledTimes = computeScheduledTimes(submission.videos.length, {
        mode: submission.scheduleMode,
        scheduledDate: submission.scheduledDate,
        scheduledTime: submission.scheduledTime,
        staggerInterval: submission.staggerInterval,
        staggerUnit: submission.staggerUnit,
        recurringSlots: submission.recurringSlots,
      });

      const jobs: PlannedJob[] = [];
      submission.videos.forEach((vid, idx) => {
        const scheduledAt = scheduledTimes[idx];
        const bkk = utcIsoToBangkokParts(scheduledAt);

        activePlatforms.forEach((plat) => {
          const content = submission.useSameCaption
            ? submission.globalContent
            : submission.perVideoPlatformContent[vid.id]?.[plat] || submission.globalContent;

          const validation = validateVideoForPlatform(vid, plat, {
            caption: content.caption,
            hashtags: content.hashtags,
            youtubeTitle: content.youtubeTitle,
            platformOptions: submission.platformOptions,
            connection: connections[plat],
          });

          jobs.push({
            videoId: vid.id,
            videoFileName: vid.fileName,
            storagePath: vid.storagePath,
            videoMimeType: vid.mimeType,
            videoSizeBytes: vid.sizeBytes,
            videoDurationSec: vid.durationSec,
            platform: plat,
            caption: content.caption,
            hashtags: content.hashtags,
            youtubeTitle: content.youtubeTitle,
            scheduledAt,
            bangkokDisplay: bkk.display,
            errors: validation.errors,
            warnings: validation.warnings,
          });
        });
      });

      return { plannedJobs: jobs, scheduleError: '' };
    } catch (err) {
      return {
        plannedJobs: [] as PlannedJob[],
        scheduleError: err instanceof Error ? err.message : 'ไม่สามารถคำนวณเวลาโพสต์ได้',
      };
    }
  }, [submission, activePlatforms, connections]);

  if (!submission) return null;

  const hasValidationErrors = Boolean(scheduleError) || plannedJobs.some((j) => j.errors.length > 0);

  const handleConfirm = async () => {
    if (hasValidationErrors || plannedJobs.length === 0) return;
    setSubmitting(true);
    setSubmitError('');

    const batchId = `batch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    try {
      const batch = writeBatch(db);
      for (let i = 0; i < plannedJobs.length; i += 1) {
        const j = plannedJobs[i];
        const jobId = `job_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`;
        batch.set(doc(db, 'post_jobs', jobId), {
          ownerId: uid,
          batchId,
          videoId: j.videoId,
          videoFileName: j.videoFileName,
          storagePath: j.storagePath,
          videoMimeType: j.videoMimeType,
          videoSizeBytes: j.videoSizeBytes,
          videoDurationSec: j.videoDurationSec,
          platform: j.platform,
          caption: j.caption,
          hashtags: j.hashtags,
          youtubeTitle: j.youtubeTitle,
          platformOptions: submission.platformOptions,
          scheduleMode: submission.scheduleMode,
          scheduledAt: j.scheduledAt,
          status: 'scheduled',
          attempts: 0,
          lockExpiresAt: '',
          lockOwner: '',
          uncertainPublish: false,
          platformContainerId: '',
          publishedId: '',
          publishedUrl: '',
          errorMessage: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      try {
        await batch.commit();
      } catch (fsErr) {
        handleFirestoreError(fsErr, 'create', 'post_jobs');
      }

      // If "โพสต์เลย", dispatch immediately via authenticated endpoint using the same transactional queue
      if (submission.scheduleMode === 'now' && auth.currentUser) {
        const idToken = await auth.currentUser.getIdToken();
        const dispatchRes = await fetch('/api/jobs/dispatch-now', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${idToken}`,
          },
        });
        if (!dispatchRes.ok) {
          const dJson = (await dispatchRes.json().catch(() => ({}))) as { error?: string };
          onSuccess(
            `เพิ่ม ${plannedJobs.length} งานลงคิวแล้ว (การส่งทันทีแจ้งเตือน: ${dJson.error || 'รอคิวเซิร์ฟเวอร์ทำงาน'})`,
          );
          return;
        }
      }

      onSuccess(
        submission.scheduleMode === 'now'
          ? `ส่งคำสั่งโพสต์ ${plannedJobs.length} รายการเข้าสู่ระบบเรียบร้อยแล้ว`
          : `ตั้งเวลาโพสต์ล่วงหน้า ${plannedJobs.length} รายการเรียบร้อยแล้ว`,
      );
    } catch (err) {
      setSubmitError('ส่งเข้าคิวไม่สำเร็จ เช็กอินเทอร์เน็ตแล้วลองใหม่อีกครั้ง');
    } finally {
      setSubmitting(false);
    }
  };

  const isNow = submission.scheduleMode === 'now';
  const submitLabel = submitting
    ? 'กำลังส่งเข้าคิว...'
    : hasValidationErrors
      ? 'ยังมีจุดที่ต้องแก้'
      : `${isNow ? 'ยืนยัน โพสต์เลย' : 'ยืนยันตั้งเวลา'} ${plannedJobs.length} โพสต์`;

  return (
    <div
      className="backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="ตรวจก่อนโพสต์"
    >
      <div className="rise w-full max-w-xl bg-mist rounded-t-[28px] sm:rounded-[28px] overflow-hidden flex flex-col max-h-[92dvh]">
        <div className="p-5 pb-3 flex items-center justify-between gap-4">
          <h2 className="text-2xl">ตรวจก่อนโพสต์</h2>
          <button type="button" onClick={onClose} aria-label="ปิด" className="icon-btn bg-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 pb-5 overflow-y-auto space-y-4">
          {scheduleError && (
            <p role="alert" className="note note-bad">
              {scheduleError}
            </p>
          )}

          {submission.videos.map((vid, vi) => {
            const mine = plannedJobs.filter((j) => j.videoId === vid.id);
            if (mine.length === 0) return null;
            const [date, time] = mine[0].bangkokDisplay.split(' · ');
            const errors = [...new Set(mine.flatMap((j) => j.errors))];
            const warnings = [...new Set(mine.flatMap((j) => j.warnings))];
            return (
              <article
                key={vid.id}
                className="pop bg-white rounded-3xl shadow-[0_10px_24px_-16px_rgb(20_24_58_/_0.6)]"
                style={{ animationDelay: `${Math.min(vi, 6) * 70}ms` }}
              >
                <div className="flex gap-4 p-4">
                  <video
                    src={vid.previewUrl}
                    muted
                    playsInline
                    preload="metadata"
                    className="w-20 h-28 rounded-2xl object-cover bg-ink shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold truncate">{vid.fileName}</p>
                    <p className="text-sm text-muted line-clamp-2">{mine[0].caption || 'ไม่มีแคปชั่น'}</p>
                    <div className="mt-2">
                      {isNow ? (
                        <p className="font-display text-2xl">ตอนนี้เลย</p>
                      ) : (
                        <>
                          <p className="text-sm text-muted mb-1">{date}</p>
                          <Flaps text={time.replace(' น.', '')} />
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <div className="perf" />
                <div className="p-4 flex items-center gap-2">
                  {mine.map((j) => (
                    <PlatformLogo
                      key={j.platform}
                      platform={j.platform}
                      className={`w-9 h-9 ${j.errors.length ? 'opacity-35' : ''}`}
                    />
                  ))}
                  <span
                    className={`ml-auto font-semibold ${errors.length ? 'text-coral' : 'text-mint'}`}
                  >
                    {errors.length ? `ต้องแก้ ${errors.length} จุด` : 'พร้อมโพสต์'}
                  </span>
                </div>
                {(errors.length > 0 || warnings.length > 0) && (
                  <div className="px-4 pb-4 space-y-2">
                    {errors.map((e) => (
                      <p key={e} className="note note-bad break-words">
                        {e}
                      </p>
                    ))}
                    {warnings.map((w) => (
                      <p key={w} className="note note-warn break-words">
                        {w}
                      </p>
                    ))}
                  </div>
                )}
              </article>
            );
          })}

          {submitError && (
            <p role="alert" className="note note-bad break-words">
              {submitError}
            </p>
          )}
        </div>

        <div className="p-4 pb-5 bg-white flex gap-3">
          <button type="button" onClick={onClose} disabled={submitting} className="btn btn-soft !min-h-14">
            แก้ไข
          </button>
          <button
            type="button"
            disabled={submitting || hasValidationErrors || plannedJobs.length === 0}
            onClick={handleConfirm}
            className="btn btn-go flex-1 !min-h-14 sm:!text-lg"
          >
            <PlaneIcon className="w-6 h-6 -rotate-45" />
            {submitLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
