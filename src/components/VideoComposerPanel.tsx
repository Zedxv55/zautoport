import { useRef, useState, type DragEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  CloudDownload,
  Check,
  Film,
  ListVideo,
  MessageSquareText,
  Plus,
  RefreshCw,
  Repeat,
  SlidersHorizontal,
  Trash2,
  UploadCloud,
  X,
  Zap,
} from 'lucide-react';
import type { Composer, StepId } from '../hooks/useComposer';
import {
  PLATFORM_LABELS,
  PLATFORM_ORDER,
  type IntervalUnit,
  type PerVideoPlatformContent,
  type PlatformId,
  type ScheduleMode,
  type TikTokPrivacy,
  type VideoAssetDoc,
  type WorkspaceDoc,
  type YouTubePrivacy,
} from '../types/autoport';
import { getBangkokNowDateAndTime, utcIsoToBangkokParts } from '../utils/scheduling';
import { PLATFORM_SPECS, formatDuration, formatFileSize } from '../utils/validation';
import { PlatformLogo } from './PlatformLogos';
import { Flaps, SkyDial, minutesOf, timeOf } from './Sky';

type DayKey = keyof WorkspaceDoc['recurringSlots'];
export const DAYS_TH = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];

function Segments<T extends string>({
  value,
  items,
  onChange,
  label,
}: {
  value: T;
  items: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex p-1 rounded-2xl bg-mist">
      {items.map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={`flex-1 min-h-10 px-3 rounded-xl text-[15px] font-semibold transition-colors ${
            value === key ? 'bg-ink text-white' : 'text-muted hover:text-ink'
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function Thumb({ video, className }: { video: VideoAssetDoc; className: string }) {
  return video.previewUrl ? (
    <video
      src={video.previewUrl}
      muted
      playsInline
      preload="metadata"
      className={`object-cover bg-ink ${className}`}
    />
  ) : (
    <span className={`grid place-items-center bg-mist text-muted ${className}`}>
      <Film className="w-5 h-5" />
    </span>
  );
}

/* ---------- 1. คลิป ---------- */
function ClipStep({ c }: { c: Composer }) {
  const [over, setOver] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const library = c.videos.filter((v) => !c.selectedIds.includes(v.id));

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void c.uploadFiles(e.dataTransfer.files);
  };

  return (
    <div className="space-y-4">
      <Segments
        label="จำนวนคลิป"
        value={c.mode}
        onChange={c.setMode}
        items={[
          ['single', 'คลิปเดียว'],
          ['batch', 'หลายคลิป'],
        ]}
      />

      <input
        ref={inputRef}
        type="file"
        accept="video/mp4,video/quicktime,video/webm,video/x-msvideo"
        multiple={c.mode === 'batch'}
        className="hidden"
        onChange={(e) => {
          void c.uploadFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={`w-full rounded-3xl border-2 border-dashed px-4 py-6 text-center transition-all ${
          over ? 'border-ink bg-sun scale-[1.02]' : 'border-[#9aa5c8] bg-mist hover:border-ink'
        }`}
      >
        <UploadCloud className={`w-8 h-8 mx-auto mb-2 ${over ? 'nudge' : ''}`} />
        <span className="block font-semibold">
          {over ? 'ปล่อยได้เลย!' : 'ลากคลิปมาวาง หรือแตะเพื่อเลือก'}
        </span>
        <span className="block text-sm text-muted mt-0.5">MP4, MOV, WebM หรือ AVI ไม่เกิน 4 GB</span>
      </button>

      {c.zbackup.enabled && (
        c.zbackup.status ? (
          <div className="flex gap-2 items-center rounded-2xl bg-mist p-3 text-sm">
            <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
            <span role="status" className="flex-1 min-w-0 break-words">{c.zbackup.status}</span>
            <button type="button" className="font-semibold px-2 py-1" onClick={c.zbackup.cancel}>ยกเลิก</button>
          </div>
        ) : (
          <button type="button" className="btn btn-soft w-full" onClick={c.zbackup.pick}>
            <CloudDownload className="w-5 h-5" /> เลือกจาก Zbackup
          </button>
        )
      )}

      <p className="text-sm text-muted leading-relaxed">
        คลิปอยู่ในแท็บนี้จนกว่าจะปิดหรือรีเฟรช ส่งตรงไป YouTube เมื่อคุณยืนยัน
      </p>
      {c.uploadError && (
        <p role="alert" className="note note-bad">
          {c.uploadError}
        </p>
      )}

      {c.selected.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-[15px]">
            {c.mode === 'batch' ? `จะโพสต์ ${c.selected.length} คลิป ตามลำดับนี้` : 'คลิปที่จะโพสต์'}
          </h3>
          {c.selected.map((v, i) => {
            const pct = v.uploadProgress ?? 100;
            return (
              <div key={v.id} className="pop flex items-center gap-3 p-2 rounded-2xl bg-mist">
                <div className="relative shrink-0">
                  <Thumb video={v} className="w-12 h-16 rounded-xl" />
                  {c.mode === 'batch' && (
                    <span className="absolute -top-1.5 -left-1.5 w-6 h-6 rounded-full bg-sun grid place-items-center text-[13px] font-bold">
                      {i + 1}
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-[15px] truncate">{v.fileName}</p>
                  <p className="text-sm text-muted">
                    {pct < 100
                      ? `กำลังอัปโหลด ${pct}%`
                      : `${formatDuration(v.durationSec)} · ${formatFileSize(v.sizeBytes)}`}
                  </p>
                  {pct < 100 && (
                    <div className="h-2 mt-1 rounded-full bg-white overflow-hidden">
                      <div
                        className="h-full rounded-full bg-sun transition-[width]"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  )}
                </div>
                {c.mode === 'batch' && (
                  <div className="flex flex-col">
                    <button
                      type="button"
                      className="icon-btn !w-8 !h-8"
                      disabled={i === 0}
                      aria-label={`เลื่อน ${v.fileName} ขึ้น`}
                      onClick={() => c.moveSelected(v.id, -1)}
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      className="icon-btn !w-8 !h-8"
                      disabled={i === c.selected.length - 1}
                      aria-label={`เลื่อน ${v.fileName} ลง`}
                      onClick={() => c.moveSelected(v.id, 1)}
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`เอา ${v.fileName} ออกจากรอบนี้`}
                  title="เอาออกจากรอบนี้ (ไม่ลบไฟล์)"
                  onClick={() => (pct < 100 ? void c.removeVideo(v) : c.toggleSelect(v.id))}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {library.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-[15px]">คลิปในแท็บนี้</h3>
          <div className="grid grid-cols-4 gap-2">
            {library.map((v) => (
              <div key={v.id} className="relative group">
                <button
                  type="button"
                  onClick={() => c.toggleSelect(v.id)}
                  aria-label={`เลือก ${v.fileName}`}
                  title={v.fileName}
                  className="block w-full rounded-2xl overflow-hidden transition-transform hover:-translate-y-1"
                >
                  <Thumb video={v} className="w-full aspect-[3/4]" />
                </button>
                <button
                  type="button"
                  onClick={() => void c.removeVideo(v)}
                  aria-label={`ลบ ${v.fileName} ออกจากแท็บนี้`}
                  className="absolute top-1 right-1 w-8 h-8 rounded-full bg-white text-coral grid place-items-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 transition-opacity"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- 2. ข้อความ ---------- */
function CaptionStep({ c }: { c: Composer }) {
  const [vidId, setVidId] = useState('');
  const [platPick, setPlat] = useState<PlatformId>('facebook');
  const choices = c.activePlatforms.length
    ? PLATFORM_ORDER.filter((p) => c.activePlatforms.includes(p))
    : PLATFORM_ORDER;
  const plat = choices.includes(platPick) ? platPick : choices[0];
  const currentId = c.selected.find((v) => v.id === vidId)?.id || c.selected[0]?.id || '';
  const separate = !c.useSameCaption && Boolean(currentId);
  const content = separate ? c.getContent(currentId, plat) : c.globalContent;
  const patch = (p: Partial<PerVideoPlatformContent>) =>
    separate ? c.updateContent(currentId, plat, p) : c.setGlobalContent((g) => ({ ...g, ...p }));

  const count = [content.caption.trim(), content.hashtags.trim()].filter(Boolean).join('\n\n').length;
  const showTitle = separate ? plat === 'youtube' : c.activePlatforms.includes('youtube');

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <span className="font-semibold">ใช้แคปชั่นเดียวกันทุกที่</span>
        <button
          type="button"
          role="switch"
          aria-checked={c.useSameCaption}
          aria-label="ใช้แคปชั่นเดียวกันทุกที่"
          onClick={() => c.setUseSameCaption((p) => !p)}
          className="switch"
        />
      </div>

      {!c.useSameCaption && !currentId && (
        <p className="note note-warn">เลือกคลิปก่อน แล้วจะแยกแคปชั่นทีละคลิปได้</p>
      )}

      {separate && (
        <div className="rise space-y-2">
          {c.selected.length > 1 && (
            <select
              aria-label="เลือกคลิป"
              value={currentId}
              onChange={(e) => setVidId(e.target.value)}
              className="field"
            >
              {c.selected.map((v, i) => (
                <option key={v.id} value={v.id}>
                  {i + 1}. {v.fileName}
                </option>
              ))}
            </select>
          )}
          <div className="flex gap-2">
            {choices.map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={p === plat}
                aria-label={`แคปชั่นสำหรับ ${PLATFORM_LABELS[p]}`}
                onClick={() => setPlat(p)}
                className={`flex-1 h-12 rounded-2xl grid place-items-center border-2 transition-colors ${
                  p === plat ? 'border-ink bg-white' : 'border-transparent bg-mist'
                }`}
              >
                <PlatformLogo platform={p} className="w-6 h-6" />
              </button>
            ))}
          </div>
        </div>
      )}

      {showTitle && (
        <div>
          <div className="flex items-center justify-between gap-1">
            <label htmlFor="yt-title" className="field-label">ชื่อคลิปบน YouTube</label>
            {currentId && (separate || c.selected.length === 1) && (
              <button type="button" className="text-sm font-semibold underline"
                onClick={() => {
                  const name = c.selected.find(v => v.id === currentId)?.fileName || '';
                  patch({ youtubeTitle: name.replace(/\.[^.]+$/, '').replace(/[<>]/g, '').slice(0, 100) });
                }}>ใช้ชื่อไฟล์</button>
            )}
          </div>
          <input
            id="yt-title"
            type="text"
            maxLength={100}
            value={content.youtubeTitle}
            onChange={(e) => patch({ youtubeTitle: e.target.value })}
            placeholder="จำเป็นต้องใส่ ไม่เกิน 100 ตัว"
            className="field"
          />
        </div>
      )}

      <div>
        <label htmlFor="caption" className="field-label">
          แคปชั่น
        </label>
        <textarea
          id="caption"
          rows={5}
          value={content.caption}
          onChange={(e) => patch({ caption: e.target.value })}
          placeholder="อยากบอกอะไรคนดู"
          className="field resize-none leading-relaxed"
        />
      </div>

      <div>
        <label htmlFor="hashtags" className="field-label">
          แฮชแท็ก
        </label>
        <input
          id="hashtags"
          type="text"
          value={content.hashtags}
          onChange={(e) => patch({ hashtags: e.target.value })}
          placeholder="#คลิปสั้น #ของอร่อย"
          className="field"
        />
      </div>

      {(() => {
        const file = (c.selected.find(v => v.id === currentId) || c.selected[0])?.file;
        return file && <ShareToApp file={file}
          text={[content.caption.trim(), content.hashtags.trim()].filter(Boolean).join('\n\n')} />;
      })()}

      <div className="space-y-2" aria-label="จำนวนตัวอักษรต่อแพลตฟอร์ม">
        {(separate ? [plat] : choices).map((p) => {
          const max = PLATFORM_SPECS[p].maxCaptionChars;
          const bad = count > max;
          return (
            <div key={p} className="flex items-center gap-3">
              <PlatformLogo platform={p} className="w-5 h-5 shrink-0" />
              <div className="flex-1 h-2 rounded-full bg-mist overflow-hidden">
                <div
                  className={`h-full rounded-full transition-[width] ${bad ? 'bg-coral' : 'bg-mint'}`}
                  style={{ width: `${Math.min(100, (count / max) * 100)}%` }}
                />
              </div>
              <span
                className={`text-sm tabular-nums ${bad ? 'text-coral font-bold' : 'text-muted'}`}
              >
                {count.toLocaleString()}/{max.toLocaleString()}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// The phone's share sheet opens the clip inside TikTok, where a shop basket can be attached.
function ShareToApp({ file, text }: { file: File; text: string }) {
  const [note, setNote] = useState('');
  const phone = matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [file] });
  const share = () => {
    // Both calls need the tap, so neither is awaited first. TikTok drops shared text.
    const copied = text ? navigator.clipboard?.writeText(text).then(() => true, () => false) : undefined;
    navigator.share({ files: [file] }).then(async () => {
      setNote((await copied) ? 'คัดลอกแคปชั่นแล้ว วางในแอปได้เลย' : '');
    }, (e) => { if (e.name !== 'AbortError') setNote('แชร์ไฟล์นี้ไม่ได้ ให้อัปโหลดจากในแอปแทน'); });
  };
  return (
    <div className="space-y-2">
      <p className="field-label !mb-0">ปักตะกร้า TikTok</p>
      {phone ? (
        <button type="button" onClick={share} className="btn btn-ink w-full">ส่งคลิปเข้าแอปในมือถือ</button>
      ) : (
        <p className="text-sm text-muted">เปิดเว็บนี้ในมือถือ แล้วจะมีปุ่มส่งคลิปเข้าแอป</p>
      )}
      <p className="text-sm text-muted">เลือก TikTok แล้วกดเพิ่มลิงก์สินค้าและโพสต์ในแอป การปักตะกร้าจากเว็บโดยตรงทำไม่ได้</p>
      {note && <p className="note note-warn">{note}</p>}
    </div>
  );
}

/* ---------- 3. เวลา ---------- */
const MODES: { id: ScheduleMode; icon: typeof Zap; title: string; hint: string }[] = [
  { id: 'now', icon: Zap, title: 'โพสต์เลย', hint: 'ส่งทันที' },
  { id: 'scheduled', icon: CalendarClock, title: 'เลือกเวลา', hint: 'วันและเวลาที่ต้องการ' },
  { id: 'staggered', icon: ListVideo, title: 'ทยอยโพสต์', hint: 'เว้นห่างทีละคลิป' },
  { id: 'recurring', icon: Repeat, title: 'คิวประจำ', hint: 'วันเดิม เวลาเดิม' },
];

function nextDays(): { date: string; label: string; day: string }[] {
  return Array.from({ length: 7 }, (_, i) => {
    const p = utcIsoToBangkokParts(new Date(Date.now() + i * 86400000).toISOString());
    return {
      date: p.date,
      label: i === 0 ? 'วันนี้' : i === 1 ? 'พรุ่งนี้' : DAYS_TH[p.dayOfWeek],
      day: String(Number(p.date.slice(8))),
    };
  });
}

function TimeStep({
  c,
  onChangeSlots,
}: {
  c: Composer;
  onChangeSlots: (next: WorkspaceDoc['recurringSlots']) => void;
}) {
  const [day, setDay] = useState<DayKey>('1');
  const [slot, setSlot] = useState('18:00');
  const days = nextDays();
  const picksTime = c.scheduleMode === 'scheduled' || c.scheduleMode === 'staggered';

  const addSlot = () => {
    const current = c.recurringSlots[day] || [];
    if (!/^\d{2}:\d{2}$/.test(slot) || current.includes(slot)) return;
    onChangeSlots({ ...c.recurringSlots, [day]: [...current, slot].sort() });
  };

  return (
    <div className="space-y-4">
      <div role="group" aria-label="รูปแบบเวลาโพสต์" className="grid grid-cols-2 gap-2">
        {MODES.map(({ id, icon: Icon, title, hint }) => {
          const on = c.scheduleMode === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={on}
              onClick={() => c.setScheduleMode(id)}
              className={`p-3 rounded-2xl text-left transition-all ${
                on ? 'bg-sun' : 'bg-mist hover:bg-line'
              }`}
            >
              <Icon className="w-5 h-5 mb-1" />
              <span className="block font-semibold">{title}</span>
              <span className={`block text-sm ${on ? 'text-ink' : 'text-muted'}`}>{hint}</span>
            </button>
          );
        })}
      </div>

      {picksTime && (
        <div className="rise space-y-4">
          <div className="grid grid-cols-7 gap-1">
            {days.map((d) => {
              const on = c.scheduledDate === d.date;
              return (
                <button
                  key={d.date}
                  type="button"
                  aria-pressed={on}
                  onClick={() => c.setScheduledDate(d.date)}
                  className={`py-2 rounded-xl text-center transition-colors ${
                    on ? 'bg-ink text-white' : 'bg-mist hover:bg-line'
                  }`}
                >
                  <span className="block text-[11px] leading-tight whitespace-nowrap">{d.label}</span>
                  <span className="block font-display text-lg leading-tight">{d.day}</span>
                </button>
              );
            })}
          </div>

          <div className="text-center">
            <Flaps text={c.scheduledTime || '--:--'} size="lg" />
          </div>
          <SkyDial
            label="เลื่อนเลือกเวลาโพสต์"
            value={minutesOf(c.scheduledTime)}
            onChange={(m) => c.setScheduledTime(timeOf(m))}
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              aria-label="วันที่โพสต์"
              value={c.scheduledDate}
              onChange={(e) => c.setScheduledDate(e.target.value)}
              className="field"
            />
            <input
              type="time"
              aria-label="เวลาโพสต์"
              value={c.scheduledTime}
              onChange={(e) => c.setScheduledTime(e.target.value)}
              className="field"
            />
          </div>
          {c.isPast && (
            <p role="alert" className="note note-warn">
              เวลานี้ผ่านไปแล้ว เลื่อนไปข้างหน้าอีกนิด
            </p>
          )}
        </div>
      )}

      {c.scheduleMode === 'staggered' && (
        <div className="rise space-y-2">
        <div className="flex items-center gap-2">
          <span className="font-semibold whitespace-nowrap">เว้นคลิปละ</span>
          <input
            type="number"
            min={1}
            aria-label="ระยะห่าง"
            value={c.staggerInterval}
            onChange={(e) => c.setStaggerInterval(Math.max(1, Number(e.target.value) || 1))}
            className="field !w-24"
          />
          <select
            aria-label="หน่วยเวลา"
            value={c.staggerUnit}
            onChange={(e) => c.setStaggerUnit(e.target.value as IntervalUnit)}
            className="field"
          >
            <option value="minutes">นาที</option>
            <option value="hours">ชั่วโมง</option>
            <option value="days">วัน</option>
          </select>
        </div>
        <button type="button" className="btn btn-soft btn-sm" onClick={() => {
          const start = getBangkokNowDateAndTime(new Date(Date.now() + 5 * 60000));
          c.setScheduledDate(start.date);
          c.setScheduledTime(start.time);
        }}>เริ่มคลิปแรกในอีก 5 นาที</button>
        <p className="text-sm text-muted">{c.selected.length} คลิป · คลิปสุดท้ายออก {c.plan.times.length ? utcIsoToBangkokParts(c.plan.times[c.plan.times.length - 1]).display : '-'}</p>
        </div>
      )}

      {c.scheduleMode === 'recurring' && (
        <div className="rise space-y-3">
          <div className="grid grid-cols-7 gap-1">
            {DAYS_TH.map((label, i) => {
              const k = String(i) as DayKey;
              const n = c.recurringSlots[k]?.length || 0;
              const on = day === k;
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={on}
                  aria-label={`${label} มี ${n} เวลา`}
                  onClick={() => setDay(k)}
                  className={`py-2 rounded-xl transition-colors ${
                    on ? 'bg-ink text-white' : 'bg-mist hover:bg-line'
                  }`}
                >
                  <span className="block font-semibold text-sm">{label}</span>
                  <span className="flex justify-center gap-0.5 h-2 mt-1">
                    {Array.from({ length: Math.min(3, n) }, (_, j) => (
                      <i key={j} className={`w-1.5 h-1.5 rounded-full ${on ? 'bg-sun' : 'bg-mint'}`} />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="flex gap-2">
            <input
              type="time"
              aria-label="เวลาใหม่"
              value={slot}
              onChange={(e) => setSlot(e.target.value)}
              className="field"
            />
            <button type="button" onClick={addSlot} className="btn btn-ink">
              <Plus className="w-4 h-4" /> เพิ่ม
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {(c.recurringSlots[day] || []).length === 0 ? (
              <p className="text-sm text-muted">วันนี้ยังว่าง เพิ่มเวลาที่อยากโพสต์ได้เลย</p>
            ) : (
              (c.recurringSlots[day] || []).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-label={`ลบเวลา ${t}`}
                  onClick={() =>
                    onChangeSlots({
                      ...c.recurringSlots,
                      [day]: c.recurringSlots[day].filter((x) => x !== t),
                    })
                  }
                  className="pop btn btn-soft btn-sm tabular-nums"
                >
                  {t} <X className="w-4 h-4" />
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {c.plan.error ? (
        <p className="note note-warn">{c.plan.error}</p>
      ) : (
        c.scheduleMode !== 'now' &&
        c.selected.length > 0 && (
          <ol className="space-y-1">
            {c.selected.slice(0, 6).map((v, i) => (
              <li key={v.id} className="flex items-baseline gap-2 text-sm">
                <span className="truncate flex-1 text-muted">{v.fileName}</span>
                <span className="font-semibold whitespace-nowrap">
                  {utcIsoToBangkokParts(c.plan.times[i] || '').shortDisplay} น.
                </span>
              </li>
            ))}
            {c.selected.length > 6 && (
              <li className="text-sm text-muted">และอีก {c.selected.length - 6} คลิป</li>
            )}
          </ol>
        )
      )}
      <p className="text-sm text-muted">ทุกเวลาเป็นเวลาไทย</p>
    </div>
  );
}

/* ---------- 4. ตัวเลือกเฉพาะแพลตฟอร์ม ---------- */
function Tick({
  checked,
  disabled,
  onChange,
  children,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="flex items-start gap-3 py-1.5 cursor-pointer leading-snug">
      <input
        type="checkbox"
        className="check"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{children}</span>
    </label>
  );
}

const TIKTOK_PRIVACY: Record<string, string> = {
  PUBLIC_TO_EVERYONE: 'ทุกคน',
  MUTUAL_FOLLOW_FRIENDS: 'เพื่อนที่ติดตามกัน',
  FOLLOWER_OF_CREATOR: 'ผู้ติดตาม',
  SELF_ONLY: 'เฉพาะฉัน',
};

function OptionsStep({ c, onRefreshTikTok }: { c: Composer; onRefreshTikTok: () => void }) {
  const yt = c.activePlatforms.includes('youtube');
  const tt = c.activePlatforms.includes('tiktok');
  const info = c.connections.tiktok?.creatorInfo;
  const o = c.options;

  if (!yt && !tt) {
    return (
      <p className="text-muted leading-relaxed">
        ปลายทางที่เลือกไว้ไม่มีอะไรต้องตั้งเพิ่ม ถ้าเลือก YouTube หรือ TikTok ตัวเลือกจะขึ้นที่นี่
      </p>
    );
  }
  return (
    <div className="space-y-6">
      {yt && (
        <section className="space-y-3">
          <h3 className="flex items-center gap-2 text-lg">
            <PlatformLogo platform="youtube" className="w-6 h-6" /> YouTube
          </h3>
          <Segments
            label="ใครเห็นคลิปบน YouTube"
            value={(o.youtubePrivacy || 'private') as YouTubePrivacy}
            onChange={(v) => c.patchOptions({ youtubePrivacy: v })}
            items={[
              ['public', 'สาธารณะ'],
              ['unlisted', 'ไม่แสดง'],
              ['private', 'ส่วนตัว'],
            ]}
          />
          {c.scheduleMode !== 'now' && (
            <p className="note note-warn">ตั้งเวลาต้องเลือกสาธารณะ YouTube จะเก็บเป็นส่วนตัวจนถึงเวลาเผยแพร่</p>
          )}
          <Tick
            checked={Boolean(o.youtubeMadeForKids)}
            onChange={(v) => c.patchOptions({ youtubeMadeForKids: v })}
          >
            คลิปนี้ทำมาเพื่อเด็ก
          </Tick>
        </section>
      )}

      {tt && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-lg">
              <PlatformLogo platform="tiktok" className="w-6 h-6" /> TikTok
            </h3>
            <button type="button" onClick={onRefreshTikTok} className="btn btn-soft btn-sm">
              <RefreshCw className="w-4 h-4" /> อัปเดตสิทธิ์
            </button>
          </div>
          <p className="note note-warn">แอปยังไม่ผ่านการตรวจของ TikTok: ตั้งบัญชีเป็น "ส่วนตัว" ก่อน และเลือก "เฉพาะฉัน" ถ้าต้องการให้คนอื่นเห็นหรือปักตะกร้า ใช้ปุ่มส่งเข้าแอปในขั้น "ข้อความ"</p>
          {info?.creatorNickname && (
            <p className="text-sm text-muted">โพสต์ในชื่อ {info.creatorNickname}</p>
          )}
          <div>
            <label htmlFor="tt-privacy" className="field-label">
              ใครเห็นคลิปนี้
            </label>
            <select
              id="tt-privacy"
              value={o.tiktokPrivacyLevel}
              onChange={(e) =>
                c.patchOptions({ tiktokPrivacyLevel: e.target.value as TikTokPrivacy })
              }
              className="field"
            >
              <option value="">กรุณาเลือก</option>
              {(
                info?.privacyLevelOptions || [
                  'PUBLIC_TO_EVERYONE',
                  'MUTUAL_FOLLOW_FRIENDS',
                  'SELF_ONLY',
                ]
              ).map((p) => (
                <option key={p} value={p}>
                  {TIKTOK_PRIVACY[p] || p}
                </option>
              ))}
            </select>
          </div>
          <div>
            <p className="field-label !mb-0">ให้คนดูทำอะไรได้บ้าง</p>
            <Tick
              disabled={info?.commentDisabled}
              checked={!info?.commentDisabled && Boolean(o.tiktokAllowComment)}
              onChange={(v) => c.patchOptions({ tiktokAllowComment: v })}
            >
              แสดงความคิดเห็น
            </Tick>
            <Tick
              disabled={info?.duetDisabled}
              checked={!info?.duetDisabled && Boolean(o.tiktokAllowDuet)}
              onChange={(v) => c.patchOptions({ tiktokAllowDuet: v })}
            >
              Duet
            </Tick>
            <Tick
              disabled={info?.stitchDisabled}
              checked={!info?.stitchDisabled && Boolean(o.tiktokAllowStitch)}
              onChange={(v) => c.patchOptions({ tiktokAllowStitch: v })}
            >
              Stitch
            </Tick>
          </div>
          <div>
            <Tick
              checked={Boolean(o.tiktokCommercialContent)}
              onChange={(v) => c.patchOptions({ tiktokCommercialContent: v })}
            >
              คลิปนี้เป็นเนื้อหาเชิงพาณิชย์
            </Tick>
            {o.tiktokCommercialContent && (
              <div className="rise pl-8">
                <Tick
                  checked={Boolean(o.tiktokBrandOrganic)}
                  onChange={(v) => c.patchOptions({ tiktokBrandOrganic: v })}
                >
                  แบรนด์ของตัวเอง
                </Tick>
                <Tick
                  checked={Boolean(o.tiktokBrandedContent)}
                  onChange={(v) => c.patchOptions({ tiktokBrandedContent: v })}
                >
                  มีผู้สนับสนุน
                </Tick>
              </div>
            )}
            <Tick
              checked={Boolean(o.tiktokTermsAccepted)}
              onChange={(v) => c.patchOptions({ tiktokTermsAccepted: v })}
            >
              ยินยอมตามข้อกำหนดการใช้งานและนโยบายเพลงของ TikTok
            </Tick>
          </div>
        </section>
      )}
    </div>
  );
}

/* ---------- แผงรวม ---------- */
export function VideoComposerPanel({
  c,
  onChangeRecurringSlots,
  onRefreshTikTokCreatorInfo,
}: {
  c: Composer;
  onChangeRecurringSlots: (next: WorkspaceDoc['recurringSlots']) => void;
  onRefreshTikTokCreatorInfo: () => void;
}) {
  const needsOptions = c.activePlatforms.includes('youtube') || c.activePlatforms.includes('tiktok');
  const steps: { id: StepId; label: string; icon: typeof Film; done: boolean }[] = [
    { id: 'clip', label: 'คลิป', icon: Film, done: c.selected.length > 0 && !c.isUploading },
    {
      id: 'caption',
      label: 'ข้อความ',
      icon: MessageSquareText,
      done: Boolean(c.globalContent.caption.trim()) && !c.missingTitle,
    },
    { id: 'time', label: 'เวลา', icon: CalendarClock, done: !c.plan.error && !c.isPast },
    {
      id: 'options',
      label: 'ตัวเลือก',
      icon: SlidersHorizontal,
      done: needsOptions && !c.missingTikTok,
    },
  ];

  return (
    <div className="flex flex-col min-h-0 h-full">
      <div role="tablist" aria-label="ขั้นตอนเตรียมโพสต์" className="grid grid-cols-4 gap-1 p-3 pb-0">
        {steps.map(({ id, label, icon: Icon, done }) => {
          const on = c.step === id;
          return (
            <button
              key={id}
              id={`tab-${id}`}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls="composer-panel"
              onClick={() => c.setStep(id)}
              className={`relative py-2.5 rounded-2xl text-center transition-colors ${
                on ? 'bg-ink text-white' : 'text-muted hover:bg-mist hover:text-ink'
              }`}
            >
              <Icon className="w-5 h-5 mx-auto" />
              <span className="block text-sm font-semibold mt-0.5">{label}</span>
              {done && (
                <span className="pop absolute top-1 right-1.5 w-5 h-5 rounded-full bg-mint text-white grid place-items-center">
                  <Check className="w-3 h-3" strokeWidth={4} />
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div
        key={c.step}
        id="composer-panel"
        role="tabpanel"
        aria-labelledby={`tab-${c.step}`}
        className="rise flex-1 min-h-0 overflow-y-auto p-5"
      >
        {c.step === 'clip' && <ClipStep c={c} />}
        {c.step === 'caption' && <CaptionStep c={c} />}
        {c.step === 'time' && <TimeStep c={c} onChangeSlots={onChangeRecurringSlots} />}
        {c.step === 'options' && <OptionsStep c={c} onRefreshTikTok={onRefreshTikTokCreatorInfo} />}
      </div>
    </div>
  );
}
