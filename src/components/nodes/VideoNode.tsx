import { useRef, useState, type DragEvent } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { ChevronLeft, ChevronRight, Pencil, UploadCloud } from 'lucide-react';
import type { Composer } from '../../hooks/useComposer';
import { PLATFORM_LABELS, PLATFORM_ORDER, type PlatformId } from '../../types/autoport';
import { utcIsoToBangkokParts } from '../../utils/scheduling';
import { PlatformLogo } from '../PlatformLogos';
import { Flaps, PlaneIcon } from '../Sky';

export interface VideoNodeData extends Record<string, unknown> {
  c: Composer;
  onTogglePlatform: (p: PlatformId) => void;
  onLaunch: () => void;
}

export type VideoFlowNode = Node<VideoNodeData, 'videoNode'>;

/** ปุ่มโพสต์: ถ้ายังไม่พร้อม จะพาไปขั้นที่ขาดแทนการกดไม่ได้ */
export function LaunchButton({ c, onLaunch }: { c: Composer; onLaunch: () => void }) {
  const ready = c.next === null;
  return (
    <button
      type="button"
      onClick={onLaunch}
      className={`btn w-full !min-h-14 !text-lg ${ready ? 'btn-go' : 'btn-soft'}`}
    >
      {ready ? (
        <>
          <PlaneIcon className="w-6 h-6 -rotate-45" />
          {c.scheduleMode === 'now' ? 'โพสต์เลย' : 'ตั้งเวลาโพสต์'}
        </>
      ) : (
        <>
          {c.next?.text}
          <ChevronRight className="w-5 h-5" />
        </>
      )}
    </button>
  );
}

function ClipStage({ c }: { c: Composer }) {
  const [index, setIndex] = useState(0);
  const [over, setOver] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const i = Math.min(index, Math.max(0, c.selected.length - 1));
  const clip = c.selected[i];
  const pct = clip?.uploadProgress ?? 100;

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void c.uploadFiles(e.dataTransfer.files);
  };

  return (
    <div
      className="relative w-full aspect-[9/16]"
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      {c.selected.length > 1 && (
        <>
          <div className="absolute inset-0 rounded-3xl bg-[#c5cfea] rotate-6" />
          <div className="absolute inset-0 rounded-3xl bg-[#9fadd6] rotate-3" />
        </>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="video/mp4,video/quicktime,video/webm,video/x-msvideo"
        multiple
        className="hidden"
        onChange={(e) => {
          void c.uploadFiles(e.target.files);
          e.target.value = '';
        }}
      />
      {clip ? (
        <div
          key={clip.id}
          className={`pop absolute inset-0 rounded-3xl overflow-hidden bg-ink ${over ? 'ring-4 ring-sun' : ''}`}
        >
          {clip.previewUrl && (
            <video
              src={clip.previewUrl}
              muted
              loop
              autoPlay
              playsInline
              controls
              className="nodrag w-full h-full object-cover"
            />
          )}
          {pct < 100 && (
            <div className="absolute inset-x-3 top-3 rounded-full bg-white p-1">
              <div
                className="h-5 rounded-full bg-sun text-xs font-bold text-right pr-2 leading-5 transition-[width]"
                style={{ width: `${Math.max(26, pct)}%` }}
              >
                {pct}%
              </div>
            </div>
          )}
          {c.selected.length > 1 && (
            <div className="nodrag absolute top-2 inset-x-2 flex items-center justify-between">
              <button
                type="button"
                aria-label="คลิปก่อนหน้า"
                disabled={i === 0}
                onClick={() => setIndex(i - 1)}
                className="w-9 h-9 rounded-full bg-white grid place-items-center disabled:opacity-40"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <span className="px-2.5 rounded-full bg-white text-sm font-bold leading-7">
                {i + 1}/{c.selected.length}
              </span>
              <button
                type="button"
                aria-label="คลิปถัดไป"
                disabled={i === c.selected.length - 1}
                onClick={() => setIndex(i + 1)}
                className="w-9 h-9 rounded-full bg-white grid place-items-center disabled:opacity-40"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className={`nodrag absolute inset-0 rounded-3xl border-[3px] border-dashed flex flex-col items-center justify-center gap-2 px-3 text-center transition-all ${
            over ? 'border-ink bg-sun scale-105' : 'border-[#9aa5c8] bg-mist hover:border-ink'
          }`}
        >
          <UploadCloud className="nudge w-10 h-10" />
          <span className="font-display text-base lg:text-lg leading-tight whitespace-nowrap">
            {over ? 'ปล่อยได้เลย!' : 'วางคลิปตรงนี้'}
          </span>
          <span className="text-sm text-muted">วางทีเดียวหลายคลิปก็ได้</span>
        </button>
      )}
    </div>
  );
}

/** การ์ดกลาง: คลิป เวลา แคปชั่น ปลายทาง และปุ่มโพสต์ */
export function VideoCard({ c, onTogglePlatform, onLaunch }: VideoNodeData) {
  const first = utcIsoToBangkokParts(c.plan.times[0] || '');
  return (
    <div className="grid grid-cols-[minmax(0,10fr)_minmax(0,12fr)] gap-4 p-4">
      <ClipStage c={c} />
      <div className="flex flex-col min-w-0">
        <button
          type="button"
          onClick={() => c.setStep('time')}
          className="nodrag text-left rounded-2xl p-2.5 -m-1 hover:bg-mist transition-colors"
        >
          <span className="text-sm text-muted block mb-1">
            {c.scheduleMode === 'now'
              ? 'โพสต์ทันที'
              : c.plan.error
                ? 'ยังไม่ได้ตั้งเวลา'
                : `เริ่ม ${first.display.split(' · ')[0]}`}
          </span>
          {c.scheduleMode === 'now' ? (
            <span className="font-display text-3xl leading-[44px]">ตอนนี้เลย</span>
          ) : (
            <Flaps text={first.time || '--:--'} />
          )}
        </button>

        <button
          type="button"
          onClick={() => c.setStep('caption')}
          className="nodrag flex-1 min-h-0 mt-3 text-left rounded-2xl bg-mist hover:bg-line p-3 overflow-hidden transition-colors"
        >
          <span className="flex items-center gap-1.5 text-sm text-muted">
            <Pencil className="w-3.5 h-3.5" /> แคปชั่น
          </span>
          <span
            className={`line-clamp-3 mt-1 text-[15px] leading-snug break-words ${
              c.globalContent.caption ? '' : 'text-muted'
            }`}
          >
            {c.globalContent.caption || 'แตะเพื่อเขียน'}
          </span>
        </button>

        <div className="flex justify-between gap-1 my-3" role="group" aria-label="ปลายทาง">
          {PLATFORM_ORDER.map((p) => {
            const on = c.activePlatforms.includes(p);
            return (
              <button
                key={p}
                type="button"
                aria-pressed={on}
                aria-label={`ส่งไป ${PLATFORM_LABELS[p]}`}
                title={PLATFORM_LABELS[p]}
                onClick={() => onTogglePlatform(p)}
                className={`nodrag flex-1 max-w-11 aspect-square rounded-full grid place-items-center transition-all ${
                  on ? 'bg-sun scale-105' : 'bg-mist grayscale opacity-60 hover:opacity-100'
                }`}
              >
                <PlatformLogo platform={p} className="w-[58%] h-[58%]" />
              </button>
            );
          })}
        </div>

        <div className="nodrag pb-1.5 hidden lg:block">
          <LaunchButton c={c} onLaunch={onLaunch} />
        </div>
      </div>
    </div>
  );
}

export function VideoNode({ data }: NodeProps<VideoFlowNode>) {
  return (
    <div data-testid="video-center-node" className="sheet w-[470px]">
      <Handle type="source" position={Position.Left} id="source-left" />
      <Handle type="source" position={Position.Right} id="source-right" />
      <VideoCard {...data} />
    </div>
  );
}
