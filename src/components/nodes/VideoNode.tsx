import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import type {
  PlatformConnectionDoc,
  PlatformId,
  VideoAssetDoc,
  WorkspaceDoc,
} from '../../types/autoport';
import { VideoComposerPanel, type ComposerSubmission } from '../VideoComposerPanel';

export interface VideoNodeData extends Record<string, unknown> {
  uid: string;
  videos: VideoAssetDoc[];
  setVideos: React.Dispatch<React.SetStateAction<VideoAssetDoc[]>>;
  activePlatforms: PlatformId[];
  connections: Partial<Record<PlatformId, PlatformConnectionDoc>>;
  recurringSlots: WorkspaceDoc['recurringSlots'];
  onChangeRecurringSlots: (next: WorkspaceDoc['recurringSlots']) => void;
  onRefreshTikTokCreatorInfo: () => void;
  onStartPublish: (payload: ComposerSubmission) => void;
}

export type VideoFlowNode = Node<VideoNodeData, 'videoNode'>;

export function VideoNode({ data }: NodeProps<VideoFlowNode>) {
  return (
    <div
      data-testid="video-center-node"
      className="w-[460px] rounded-2xl bg-[#111827] border border-slate-700 p-5 shadow-2xl"
    >
      <Handle
        type="source"
        position={Position.Left}
        id="source-left"
        className="!w-4 !h-4 !bg-sky-400 !border-2 !border-[#090D16]"
      />
      <Handle
        type="source"
        position={Position.Right}
        id="source-right"
        className="!w-4 !h-4 !bg-sky-400 !border-2 !border-[#090D16]"
      />

      <div className="mb-3 pb-2.5 border-b border-slate-800 flex items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-bold text-slate-50">วิดีโอ (จุดเริ่มต้น)</h2>
          <p className="text-[11px] text-slate-400">
            ลากเส้นจากจุดซ้ายหรือขวาไปยังแพลตฟอร์มที่เชื่อมต่อแล้ว
          </p>
        </div>
        <span className="text-xs font-mono text-sky-400 tabular-nums">
          {data.activePlatforms.length}/4 ปลายทาง
        </span>
      </div>

      <VideoComposerPanel
        uid={data.uid}
        videos={data.videos}
        setVideos={data.setVideos}
        activePlatforms={data.activePlatforms}
        connections={data.connections}
        recurringSlots={data.recurringSlots}
        onChangeRecurringSlots={data.onChangeRecurringSlots}
        onRefreshTikTokCreatorInfo={data.onRefreshTikTokCreatorInfo}
        onStartPublish={data.onStartPublish}
      />
    </div>
  );
}
