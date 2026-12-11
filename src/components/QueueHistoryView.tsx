import { useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { ChevronLeft, ChevronRight, ExternalLink, RotateCcw, X } from 'lucide-react';
import { db } from '../lib/firebase';
import { PLATFORM_LABELS, type JobStatus, type PostJobDoc, type VideoAssetDoc } from '../types/autoport';
import { bangkokLocalToUtcIso, utcIsoToBangkokParts } from '../utils/scheduling';
import { PlatformLogo } from './PlatformLogos';
import { Flaps, PlaneIcon, useNow } from './Sky';

const STATUS_META: Record<JobStatus, { label: string; color: string; lamp: string }> = {
  scheduled: { label: 'รอโพสต์', color: 'text-white', lamp: 'bg-white' },
  processing: { label: 'กำลังโพสต์', color: 'text-sun', lamp: 'bg-sun lamp-live' },
  published: { label: 'โพสต์แล้ว', color: 'text-[#6df0b8]', lamp: 'bg-[#6df0b8]' },
  failed: { label: 'ไม่สำเร็จ', color: 'text-[#ff9aa9]', lamp: 'bg-[#ff9aa9]' },
  cancelled: { label: 'ยกเลิกแล้ว', color: 'text-[#a7aecd]', lamp: 'bg-[#6f78a3]' },
};

const FILTERS = [
  ['all', 'ทั้งหมด'],
  ['scheduled', 'รอโพสต์'],
  ['processing', 'กำลังโพสต์'],
  ['published', 'โพสต์แล้ว'],
  ['failed', 'ไม่สำเร็จ'],
  ['cancelled', 'ยกเลิกแล้ว'],
] as const;

function countdown(ms: number): string {
  if (ms <= 0) return 'กำลังจะออก';
  const min = Math.ceil(ms / 60000);
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  return ['อีก', d && `${d} วัน`, h && `${h} ชม.`, !d && m && `${m} นาที`].filter(Boolean).join(' ');
}

const THAI_MONTHS_FULL = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

export function QueueHistoryView({
  jobs,
  videos,
  onNotify,
  onCompose,
}: {
  jobs: PostJobDoc[];
  videos: VideoAssetDoc[];
  onCompose: () => void;
  onNotify: (msg: { type: 'info' | 'error' | 'success'; text: string }) => void;
}) {
  const [viewMode, setViewMode] = useState<'table' | 'calendar'>('table');
  const [statusFilter, setStatusFilter] = useState<'all' | JobStatus>('all');
  const [editingJob, setEditingJob] = useState<PostJobDoc | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editTime, setEditTime] = useState('');
  const [uncertainRetryJob, setUncertainRetryJob] = useState<PostJobDoc | null>(null);

  // Calendar month state in Asia/Bangkok
  const [calMonth, setCalMonth] = useState(() => {
    const bkkNow = new Date(Date.now() + 7 * 60 * 60 * 1000);
    return { year: bkkNow.getUTCFullYear(), month: bkkNow.getUTCMonth() };
  });

  const filteredJobs = useMemo(() => {
    if (statusFilter === 'all') return jobs;
    return jobs.filter((j) => j.status === statusFilter);
  }, [jobs, statusFilter]);

  const handleOpenReschedule = (job: PostJobDoc) => {
    const parts = utcIsoToBangkokParts(job.scheduledAt);
    setEditDate(parts.date);
    setEditTime(parts.time);
    setEditingJob(job);
  };

  const handleSaveReschedule = async () => {
    if (!editingJob) return;
    try {
      const nextUtc = bangkokLocalToUtcIso(editDate, editTime);
      await updateDoc(doc(db, 'post_jobs', editingJob.id), {
        scheduledAt: nextUtc,
        updatedAt: serverTimestamp(),
      });
      setEditingJob(null);
      onNotify({ type: 'success', text: 'อัปเดตเวลาโพสต์เรียบร้อยแล้ว' });
    } catch (err) {
      onNotify({
        type: 'error',
        text: err instanceof Error ? err.message : 'ไม่สามารถแก้เวลาได้',
      });
    }
  };

  const handleCancelJob = async (job: PostJobDoc) => {
    try {
      await updateDoc(doc(db, 'post_jobs', job.id), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
      onNotify({ type: 'info', text: 'ยกเลิกงานโพสต์เรียบร้อยแล้ว' });
    } catch (err) {
      onNotify({ type: 'error', text: 'ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง' });
    }
  };

  const executeRetryJob = async (job: PostJobDoc) => {
    try {
      await updateDoc(doc(db, 'post_jobs', job.id), {
        status: 'scheduled',
        attempts: 0,
        uncertainPublish: false,
        platformContainerId: '',
        errorMessage: '',
        scheduledAt: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      });
      setUncertainRetryJob(null);
      onNotify({ type: 'success', text: 'นำงานเข้าคิวเพื่อลองโพสต์ใหม่อีกครั้งแล้ว' });
    } catch (err) {
      onNotify({ type: 'error', text: 'ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง' });
    }
  };

  const handleRetryClick = (job: PostJobDoc) => {
    if (job.uncertainPublish) {
      setUncertainRetryJob(job);
      return;
    }
    void executeRetryJob(job);
  };

  // Calendar grid computation
  const calendarDays = useMemo(() => {
    const firstDow = new Date(Date.UTC(calMonth.year, calMonth.month, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(calMonth.year, calMonth.month + 1, 0)).getUTCDate();
    const cells: Array<{ day: number | null; dateKey: string; dayJobs: PostJobDoc[] }> = [];

    for (let i = 0; i < firstDow; i += 1) {
      cells.push({ day: null, dateKey: `empty-${i}`, dayJobs: [] });
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      const dateKey = `${calMonth.year}-${String(calMonth.month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dayJobs = filteredJobs.filter(
        (j) => utcIsoToBangkokParts(j.scheduledAt).date === dateKey,
      );
      cells.push({ day: d, dateKey, dayJobs });
    }
    return cells;
  }, [calMonth, filteredJobs]);

  const shiftMonth = (delta: -1 | 1) => {
    setCalMonth((prev) => {
      const d = new Date(Date.UTC(prev.year, prev.month + delta, 1));
      return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
    });
  };

  const now = useNow();
  const previewOf = (id: string) => videos.find((v) => v.id === id)?.previewUrl;
  const dayOf = (ms: number) => utcIsoToBangkokParts(new Date(ms).toISOString()).date;
  const today = dayOf(now);
  const tomorrow = dayOf(now + 86400000);

  const isWaiting = (j: PostJobDoc) => j.status === 'scheduled' || j.status === 'processing';
  // ที่กำลังจะออกขึ้นก่อน (ใกล้สุดอยู่บน) แล้วตามด้วยประวัติ (ล่าสุดอยู่บน)
  const upcoming = filteredJobs
    .filter(isWaiting)
    .sort((x, y) => x.scheduledAt.localeCompare(y.scheduledAt));
  const history = filteredJobs.filter((j) => !isWaiting(j));
  const nextJob = jobs
    .filter((j) => j.status === 'scheduled')
    .sort((x, y) => x.scheduledAt.localeCompare(y.scheduledAt))[0];
  const nextLogos = nextJob
    ? jobs.filter(
        (j) =>
          j.status === 'scheduled' &&
          j.videoId === nextJob.videoId &&
          j.scheduledAt === nextJob.scheduledAt,
      )
    : [];

  const dayLabel = (iso: string) => {
    const parts = utcIsoToBangkokParts(iso);
    return parts.date === today
      ? 'วันนี้'
      : parts.date === tomorrow
        ? 'พรุ่งนี้'
        : parts.display.split(' · ')[0];
  };

  const renderRows = (list: PostJobDoc[]) => {
    let lastDay = '';
    return list.map((job) => {
      const meta = STATUS_META[job.status];
      const bkk = utcIsoToBangkokParts(job.scheduledAt);
      const day = dayLabel(job.scheduledAt);
      const showDay = day !== lastDay;
      lastDay = day;
      const preview = previewOf(job.videoId);
      return (
        <li key={job.id}>
          {showDay && <p className="px-4 pt-4 pb-1.5 font-display text-sun">{day}</p>}
          <div className="grid grid-cols-[auto_1fr] md:grid-cols-[auto_1fr_150px_auto] items-center gap-x-4 gap-y-3 px-4 py-3 border-t border-white/10">
            <Flaps text={bkk.time || '--:--'} size="sm" />
            <div className="flex items-center gap-3 min-w-0">
              <span className="relative shrink-0">
                {preview ? (
                  <video
                    src={preview}
                    muted
                    playsInline
                    preload="metadata"
                    className="w-10 h-13 rounded-lg object-cover bg-black"
                  />
                ) : (
                  <span className="block w-10 h-13 rounded-lg bg-white/10" />
                )}
                <PlatformLogo
                  platform={job.platform}
                  className="absolute -bottom-1 -right-2 w-6 h-6 rounded-full bg-white"
                />
              </span>
              <div className="min-w-0 pl-1">
                <p className="font-semibold truncate">{job.videoFileName}</p>
                <p className="text-sm text-[#b9c0de] truncate">
                  {PLATFORM_LABELS[job.platform]}
                  {job.caption ? ` · ${job.caption}` : ''}
                </p>
              </div>
            </div>
            <p className={`flex items-center gap-2 font-semibold ${meta.color}`}>
              <span className={`lamp ${meta.lamp}`} />
              {meta.label}
            </p>
            <div className="flex justify-end gap-2 md:min-w-[180px]">
              {job.publishedUrl && (
                <a
                  href={job.publishedUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-sm bg-white/10 hover:bg-white/20"
                >
                  ดูโพสต์ <ExternalLink className="w-4 h-4" />
                </a>
              )}
              {job.status === 'scheduled' && (
                <>
                  <button
                    type="button"
                    onClick={() => handleOpenReschedule(job)}
                    className="btn btn-sm bg-white/10 hover:bg-white/20"
                  >
                    เลื่อนเวลา
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCancelJob(job)}
                    className="btn btn-sm text-[#ff9aa9] hover:bg-white/10"
                  >
                    ยกเลิก
                  </button>
                </>
              )}
              {job.status === 'failed' && (
                <button
                  type="button"
                  onClick={() => handleRetryClick(job)}
                  className="btn btn-sm bg-sun text-ink"
                >
                  <RotateCcw className="w-4 h-4" /> ลองใหม่
                </button>
              )}
            </div>
            {job.errorMessage && job.status !== 'published' && (
              <p className="col-span-full text-sm leading-relaxed text-[#ffb9c3] break-words">
                {job.errorMessage}
              </p>
            )}
          </div>
        </li>
      );
    });
  };

  return (
    <div className="flex-1 overflow-y-auto bg-ink text-white pt-[92px] pb-10">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 space-y-6">
        {nextJob ? (
          <section className="rise flex flex-wrap items-end justify-between gap-5">
            <div className="min-w-0">
              <p className="text-[#b9c0de]">เที่ยวถัดไป {dayLabel(nextJob.scheduledAt)}</p>
              <div className="mt-2">
                <Flaps text={utcIsoToBangkokParts(nextJob.scheduledAt).time} size="lg" />
              </div>
            </div>
            <div className="min-w-0 sm:text-right">
              <p className="font-display text-3xl sm:text-4xl text-sun">
                {countdown(new Date(nextJob.scheduledAt).getTime() - now)}
              </p>
              <p className="mt-1 flex sm:justify-end items-center gap-2 text-[#dfe4f7] min-w-0">
                <span className="truncate max-w-[260px]">{nextJob.videoFileName}</span>
                {nextLogos.map((j) => (
                  <PlatformLogo key={j.id} platform={j.platform} className="w-6 h-6 shrink-0" />
                ))}
              </p>
            </div>
          </section>
        ) : (
          <section className="rise flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-3xl sm:text-4xl">ยังไม่มีเที่ยวที่รอออก</h1>
              <p className="text-[#b9c0de] mt-1">ตั้งเวลาคลิปไว้ แล้วมันจะมาโผล่บนกระดานนี้</p>
            </div>
            <button type="button" onClick={onCompose} className="btn btn-go">
              <PlaneIcon className="w-5 h-5 -rotate-45" /> เตรียมคลิปใหม่
            </button>
          </section>
        )}

        <div className="flex items-center gap-2 overflow-x-auto py-1 -mx-4 px-4 sm:mx-0 sm:px-1 [scrollbar-width:none]">
          <div role="group" aria-label="มุมมอง" className="flex shrink-0 p-1 rounded-2xl bg-white/10 mr-2">
            {(
              [
                ['table', 'กระดาน'],
                ['calendar', 'ปฏิทิน'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={viewMode === id}
                onClick={() => setViewMode(id)}
                className={`min-h-10 px-4 rounded-xl font-semibold transition-colors ${
                  viewMode === id ? 'bg-white text-ink' : 'hover:bg-white/10'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {FILTERS.map(([key, label]) => {
            const n = key === 'all' ? jobs.length : jobs.filter((j) => j.status === key).length;
            if (n === 0 && key !== 'all' && key !== statusFilter) return null;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={statusFilter === key}
                onClick={() => setStatusFilter(key)}
                className={`min-h-10 px-3.5 rounded-xl font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  statusFilter === key ? 'bg-sun text-ink' : 'text-[#dfe4f7] hover:bg-white/10'
                }`}
              >
                {label} {n}
              </button>
            );
          })}
        </div>

        {viewMode === 'table' ? (
          <section className="rounded-3xl bg-[#0b0e2a] overflow-hidden ring-1 ring-white/10">
            {filteredJobs.length === 0 ? (
              <p className="p-12 text-center text-[#b9c0de]">กระดานยังว่าง</p>
            ) : (
              <>
                {upcoming.length > 0 && <ul className="pb-2">{renderRows(upcoming)}</ul>}
                {history.length > 0 && (
                  <>
                    {upcoming.length > 0 && (
                      <h2 className="px-4 pt-5 pb-1 text-lg border-t border-white/10">ประวัติ</h2>
                    )}
                    <ul className="pb-2">{renderRows(history)}</ul>
                  </>
                )}
              </>
            )}
          </section>
        ) : (
          <section className="rounded-3xl bg-[#0b0e2a] ring-1 ring-white/10 p-3 sm:p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-2xl">
                {THAI_MONTHS_FULL[calMonth.month]} {calMonth.year + 543}
              </h2>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  aria-label="เดือนก่อนหน้า"
                  className="icon-btn !text-white hover:!bg-white/10"
                >
                  <ChevronLeft className="w-6 h-6" />
                </button>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  aria-label="เดือนถัดไป"
                  className="icon-btn !text-white hover:!bg-white/10"
                >
                  <ChevronRight className="w-6 h-6" />
                </button>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1 sm:gap-2">
              {['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'].map((d) => (
                <p key={d} className="text-center text-sm text-[#b9c0de] pb-1">
                  {d}
                </p>
              ))}
              {calendarDays.map((cell) => (
                <div
                  key={cell.dateKey}
                  className={`min-h-[68px] sm:min-h-[104px] min-w-0 rounded-xl p-1.5 ${
                    !cell.day ? '' : cell.dateKey === today ? 'bg-white/15 ring-2 ring-sun' : 'bg-white/5'
                  }`}
                >
                  {cell.day && (
                    <>
                      <p className="font-display text-sm mb-1">{cell.day}</p>
                      <div className="flex flex-wrap gap-1 sm:block sm:space-y-1">
                        {cell.dayJobs.slice(0, 3).map((j) => (
                          <span
                            key={j.id}
                            title={`${j.videoFileName} ${PLATFORM_LABELS[j.platform]} ${STATUS_META[j.status].label}`}
                            className={`flex items-center gap-1.5 text-[13px] ${STATUS_META[j.status].color}`}
                          >
                            <PlatformLogo platform={j.platform} className="w-4 h-4 shrink-0" />
                            <span className="hidden sm:inline tabular-nums">
                              {utcIsoToBangkokParts(j.scheduledAt).time}
                            </span>
                            <span className={`hidden sm:inline lamp !w-2 !h-2 ${STATUS_META[j.status].lamp}`} />
                          </span>
                        ))}
                        {cell.dayJobs.length > 3 && (
                          <span className="text-[13px] text-[#b9c0de]">+{cell.dayJobs.length - 3}</span>
                        )}
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}
        <p className="text-sm text-[#b9c0de]">ทุกเวลาเป็นเวลาไทย</p>
      </div>

      {editingJob && (
        <div
          className="backdrop fixed inset-0 z-50 grid place-items-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="เลื่อนเวลาโพสต์"
        >
          <div className="sheet pop max-w-sm w-full p-5 space-y-4">
            <div className="flex items-center gap-3">
              <PlatformLogo platform={editingJob.platform} className="w-9 h-9 shrink-0" />
              <div className="min-w-0 flex-1">
                <h2 className="text-xl">เลื่อนเวลา</h2>
                <p className="text-sm text-muted truncate">{editingJob.videoFileName}</p>
              </div>
              <button type="button" aria-label="ปิด" onClick={() => setEditingJob(null)} className="icon-btn">
                <X className="w-5 h-5" />
              </button>
            </div>
            <input
              type="date"
              aria-label="วันที่ใหม่"
              value={editDate}
              onChange={(e) => setEditDate(e.target.value)}
              className="field"
            />
            <input
              type="time"
              aria-label="เวลาใหม่"
              value={editTime}
              onChange={(e) => setEditTime(e.target.value)}
              className="field"
            />
            <button type="button" onClick={handleSaveReschedule} className="btn btn-go w-full">
              บันทึกเวลาใหม่
            </button>
          </div>
        </div>
      )}

      {uncertainRetryJob && (
        <div
          className="backdrop fixed inset-0 z-50 grid place-items-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="ยืนยันการลองโพสต์ซ้ำ"
        >
          <div className="sheet pop max-w-md w-full p-6 space-y-4">
            <h2 className="text-xl">เช็กก่อนว่าโพสต์ไปแล้วหรือยัง</h2>
            <p className="leading-relaxed text-muted">
              สัญญาณขาดตอนส่ง <b className="text-ink">{uncertainRetryJob.videoFileName}</b> ไป{' '}
              {PLATFORM_LABELS[uncertainRetryJob.platform]} เลยไม่แน่ใจว่าขึ้นแล้วหรือยัง
              เปิดบัญชีดูก่อน จะได้ไม่โพสต์ซ้ำ
            </p>
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={() => setUncertainRetryJob(null)} className="btn btn-soft">
                ไว้ก่อน
              </button>
              <button
                type="button"
                onClick={() => executeRetryJob(uncertainRetryJob)}
                className="btn btn-go flex-1"
              >
                เช็กแล้ว โพสต์ใหม่
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
