import { useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  List,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { db, handleFirestoreError } from '../lib/firebase';
import { PLATFORM_LABELS, type JobStatus, type PostJobDoc } from '../types/autoport';
import { bangkokLocalToUtcIso, utcIsoToBangkokParts } from '../utils/scheduling';
import { PlatformLogo } from './PlatformLogos';

const STATUS_META: Record<JobStatus, { label: string; color: string }> = {
  scheduled: { label: 'รอโพสต์', color: 'text-slate-300' },
  processing: { label: 'กำลังโพสต์', color: 'text-sky-400' },
  published: { label: 'สำเร็จ', color: 'text-emerald-400' },
  failed: { label: 'ผิดพลาด', color: 'text-rose-400' },
  cancelled: { label: 'ยกเลิกแล้ว', color: 'text-slate-500' },
};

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
  onNotify,
}: {
  jobs: PostJobDoc[];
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
      if (err instanceof Error && !err.message.includes('รูปแบบ')) {
        handleFirestoreError(err, 'update', `post_jobs/${editingJob.id}`);
      }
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
      handleFirestoreError(err, 'update', `post_jobs/${job.id}`);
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
      handleFirestoreError(err, 'update', `post_jobs/${job.id}`);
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

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-6xl w-full mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-50">คิวและประวัติการโพสต์</h1>
          <p className="text-xs text-slate-400">
            แสดงเวลาตามเขตเวลาไทย (Asia/Bangkok) · บันทึกข้อมูลและประมวลผลจริงบนเซิร์ฟเวอร์ด้วย UTC
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#111827] border border-slate-800">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === 'table'
                  ? 'bg-slate-800 text-slate-50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>ตาราง</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === 'calendar'
                  ? 'bg-slate-800 text-slate-50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <CalendarIcon className="w-3.5 h-3.5" />
              <span>ปฏิทิน</span>
            </button>
          </div>
        </div>
      </div>

      {/* Status Filter Segmented Controls */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#111827] border border-slate-800 rounded-lg w-fit">
        {(
          [
            ['all', 'ทั้งหมด'],
            ['scheduled', 'รอโพสต์'],
            ['processing', 'กำลังโพสต์'],
            ['published', 'สำเร็จ'],
            ['failed', 'ผิดพลาด'],
            ['cancelled', 'ยกเลิกแล้ว'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setStatusFilter(key)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              statusFilter === key
                ? 'bg-sky-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Empty State */}
      {filteredJobs.length === 0 ? (
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-10 text-center space-y-2">
          <Clock className="w-8 h-8 text-slate-500 mx-auto" />
          <p className="text-sm font-medium text-slate-200">ยังไม่มีรายการโพสต์ในสถานะนี้</p>
          <p className="text-xs text-slate-400">
            กลับไปที่หน้าหลัก (Node) เพื่ออัปโหลดวิดีโอ ลากเส้นเชื่อมแพลตฟอร์ม และเริ่มตั้งเวลาโพสต์
          </p>
        </div>
      ) : viewMode === 'table' ? (
        <div className="bg-[#111827] border border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                <th className="py-3 px-4 font-medium">วิดีโอ</th>
                <th className="py-3 px-4 font-medium">แพลตฟอร์ม</th>
                <th className="py-3 px-4 font-medium">เวลาโพสต์ (ICT)</th>
                <th className="py-3 px-4 font-medium">สถานะ</th>
                <th className="py-3 px-4 font-medium">รายละเอียด / ลิงก์</th>
                <th className="py-3 px-4 font-medium text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 text-xs">
              {filteredJobs.map((job) => {
                const statusInfo = STATUS_META[job.status];
                const bkk = utcIsoToBangkokParts(job.scheduledAt);
                return (
                  <tr key={job.id} className="hover:bg-slate-900/40 transition-colors">
                    <td className="py-3 px-4 max-w-[200px]">
                      <p className="font-medium text-slate-100 truncate">{job.videoFileName}</p>
                      <p className="text-[11px] text-slate-500 truncate">{job.caption || '-'}</p>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <PlatformLogo platform={job.platform} className="w-5 h-5" />
                        <span className="text-slate-200">{PLATFORM_LABELS[job.platform]}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      {bkk.display}
                    </td>
                    <td className={`py-3 px-4 font-medium whitespace-nowrap ${statusInfo.color}`}>
                      {statusInfo.label}
                      {job.attempts > 0 && job.status !== 'published' ? ` (ลอง ${job.attempts}/3)` : ''}
                    </td>
                    <td className="py-3 px-4 max-w-[260px]">
                      {job.publishedUrl ? (
                        <a
                          href={job.publishedUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 underline underline-offset-2"
                        >
                          <span>เปิดโพสต์จริง</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      ) : job.errorMessage ? (
                        <p className="text-rose-300 leading-relaxed break-words">{job.errorMessage}</p>
                      ) : (
                        <span className="text-slate-500">-</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {job.status === 'scheduled' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleOpenReschedule(job)}
                              className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px]"
                            >
                              แก้เวลา
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCancelJob(job)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-900 border border-slate-700 hover:text-rose-300 text-slate-300 text-[11px]"
                            >
                              <XCircle className="w-3 h-3" />
                              <span>ยกเลิก</span>
                            </button>
                          </>
                        )}
                        {job.status === 'failed' && (
                          <button
                            type="button"
                            onClick={() => handleRetryClick(job)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-[11px]"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>ลองใหม่</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-100">
              {THAI_MONTHS_FULL[calMonth.month]} {calMonth.year + 543}
            </h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                aria-label="เดือนก่อนหน้า"
                className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-200"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                aria-label="เดือนถัดไป"
                className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-200"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] text-slate-400">
            {['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'].map((d) => (
              <div key={d} className="py-1 font-medium">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {calendarDays.map((cell) => (
              <div
                key={cell.dateKey}
                className={`min-h-[96px] rounded-lg border p-1.5 space-y-1 ${
                  cell.day
                    ? 'bg-slate-950/80 border-slate-800'
                    : 'bg-slate-950/20 border-transparent'
                }`}
              >
                {cell.day && (
                  <>
                    <div className="text-[11px] font-mono tabular-nums text-slate-400">
                      {cell.day}
                    </div>
                    <div className="space-y-1">
                      {cell.dayJobs.slice(0, 3).map((j) => {
                        const parts = utcIsoToBangkokParts(j.scheduledAt);
                        return (
                          <div
                            key={j.id}
                            className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-[10px]"
                            title={`${j.videoFileName} (${PLATFORM_LABELS[j.platform]}) - ${STATUS_META[j.status].label}`}
                          >
                            <PlatformLogo platform={j.platform} className="w-3 h-3 shrink-0" />
                            <span className="font-mono tabular-nums text-slate-300 shrink-0">
                              {parts.time}
                            </span>
                            <span className={`truncate ${STATUS_META[j.status].color}`}>
                              {j.videoFileName}
                            </span>
                          </div>
                        );
                      })}
                      {cell.dayJobs.length > 3 && (
                        <div className="text-[10px] text-slate-500 pl-1">
                          +{cell.dayJobs.length - 3} รายการ
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Reschedule Modal */}
      {editingJob && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="แก้ไขเวลาโพสต์"
        >
          <div className="max-w-sm w-full bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-100">
              แก้ไขเวลาโพสต์ · {PLATFORM_LABELS[editingJob.platform]}
            </h3>
            <p className="text-xs text-slate-400 truncate">{editingJob.videoFileName}</p>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                aria-label="วันที่ใหม่"
                value={editDate}
                onChange={(e) => setEditDate(e.target.value)}
                className="px-2.5 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100"
              />
              <input
                type="time"
                aria-label="เวลาใหม่"
                value={editTime}
                onChange={(e) => setEditTime(e.target.value)}
                className="px-2.5 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingJob(null)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-200"
              >
                ปิด
              </button>
              <button
                type="button"
                onClick={handleSaveReschedule}
                className="px-3.5 py-1.5 rounded-lg bg-sky-500 text-slate-950 text-xs font-semibold"
              >
                บันทึกเวลาใหม่
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Uncertain Publish Confirmation Modal */}
      {uncertainRetryJob && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="ยืนยันการลองโพสต์ซ้ำ"
        >
          <div className="max-w-md w-full bg-[#111827] border border-amber-800/80 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2.5 text-amber-400">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="text-sm font-semibold">ตรวจสอบก่อนลองโพสต์ใหม่</h3>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              เกิดข้อผิดพลาดระหว่างขั้นตอนยืนยันการเผยแพร่บน {PLATFORM_LABELS[uncertainRetryJob.platform]}{' '}
              ทำให้ระบบไม่แน่ใจว่าวิดีโอ <span className="font-semibold">{uncertainRetryJob.videoFileName}</span>{' '}
              ถูกโพสต์ไปแล้วหรือยัง กรุณาเข้าไปตรวจสอบในบัญชีของคุณก่อนกดยืนยันเพื่อป้องกันการโพสต์ซ้ำ
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setUncertainRetryJob(null)}
                className="px-3.5 py-2 rounded-lg bg-slate-800 text-xs text-slate-200"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={() => executeRetryJob(uncertainRetryJob)}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold"
              >
                ฉันตรวจสอบแล้ว ลองโพสต์ใหม่
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
