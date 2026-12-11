import { useMemo, useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { AlertTriangle, CheckCircle2, Clock, Send, X } from 'lucide-react';
import { auth, db, handleFirestoreError } from '../lib/firebase';
import {
  PLATFORM_LABELS,
  type PlatformConnectionDoc,
  type PlatformId,
} from '../types/autoport';
import { computeScheduledTimes, utcIsoToBangkokParts } from '../utils/scheduling';
import { validateVideoForPlatform } from '../utils/validation';
import type { ComposerSubmission } from './VideoComposerPanel';
import { PlatformLogo } from './PlatformLogos';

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
      setSubmitError(err instanceof Error ? err.message : 'ไม่สามารถสร้างคิวงานได้');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="ยืนยันสรุปการโพสต์"
    >
      <div className="max-w-2xl w-full bg-[#111827] border border-slate-800 rounded-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-50">ยืนยันรายการโพสต์</h2>
            <p className="text-xs text-slate-400">
              ตรวจสอบวิดีโอ แพลตฟอร์มปลายทาง และเวลาโพสต์ (เขตเวลา Asia/Bangkok) ก่อนยืนยัน
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างยืนยัน"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4">
          {scheduleError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-rose-950/60 border border-rose-800 text-rose-200 text-xs"
            >
              {scheduleError}
            </div>
          )}

          {plannedJobs.map((job, index) => (
            <div
              key={`${job.videoId}_${job.platform}_${index}`}
              className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <PlatformLogo platform={job.platform} className="w-6 h-6 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-100 truncate">
                      {job.videoFileName} → {PLATFORM_LABELS[job.platform]}
                    </p>
                    <p className="text-xs text-slate-400 flex items-center gap-1.5 font-mono tabular-nums">
                      <Clock className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      <span>
                        {submission.scheduleMode === 'now' ? 'โพสต์ทันที · ' : ''}
                        {job.bangkokDisplay}
                      </span>
                    </p>
                  </div>
                </div>
                {job.errors.length === 0 ? (
                  <span className="inline-flex items-center gap-1 text-xs text-emerald-400 shrink-0">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>พร้อมโพสต์</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs text-rose-400 shrink-0">
                    <AlertTriangle className="w-4 h-4" />
                    <span>ไม่ผ่านเงื่อนไข</span>
                  </span>
                )}
              </div>

              {job.errors.length > 0 && (
                <ul className="space-y-1 text-xs text-rose-300 bg-rose-950/40 border border-rose-900/60 rounded-lg p-2.5 list-disc list-inside">
                  {job.errors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              )}

              {job.warnings.length > 0 && (
                <ul className="space-y-1 text-xs text-amber-300 bg-amber-950/30 border border-amber-900/50 rounded-lg p-2.5 list-disc list-inside">
                  {job.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}

          {submitError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-rose-950/60 border border-rose-800 text-rose-200 text-xs"
            >
              {submitError}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-800 flex items-center justify-end gap-3 bg-slate-950/60">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors"
          >
            ย้อนกลับแก้ไข
          </button>
          <button
            type="button"
            disabled={submitting || hasValidationErrors || plannedJobs.length === 0}
            onClick={handleConfirm}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs transition-colors"
          >
            <Send className="w-4 h-4" />
            <span>
              {submitting ? 'กำลังสร้างคิวงาน...' : `ยืนยันเริ่มโพสต์ (${plannedJobs.length} งาน)`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
