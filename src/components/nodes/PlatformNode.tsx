import { memo } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { Copy, Settings, Trash2 } from 'lucide-react';
import { PLATFORM_LABELS, type PlatformConnectionDoc, type PlatformId } from '../../types/autoport';
import { PlatformLogo } from '../PlatformLogos';

export interface PlatformCardProps {
  platform: PlatformId;
  /** 'youtube' for the original card, 'youtube#2' for a copy. */
  nodeKey: string;
  connection?: PlatformConnectionDoc;
  connecting?: boolean;
  active: boolean;
  onConnect: (key: string) => void;
  onToggle: (key: string) => void;
  onOpenSettings: (key: string) => void;
  onSelectFacebookPage: (pageId: string) => void;
  onDuplicate: (key: string) => void;
  onRemoveNode: (key: string) => void;
}

export interface PlatformNodeData extends PlatformCardProps, Record<string, unknown> {
  side: 'left' | 'right';
}

export type PlatformFlowNode = Node<PlatformNodeData, 'platformNode'>;

export function getPlatformStatusMeta(connection?: PlatformConnectionDoc) {
  if (connection?.status === 'connected') return { label: 'เชื่อมแล้ว', lamp: 'bg-[#17b57f]' };
  if (connection?.status === 'needs_reconnect')
    return { label: 'ต้องเชื่อมใหม่', lamp: 'bg-sun lamp-live' };
  return { label: 'ยังไม่ได้เชื่อม', lamp: 'bg-[#aab2cd]' };
}

export function PlatformCard({
  platform,
  nodeKey,
  onDuplicate,
  onRemoveNode,
  connection,
  connecting,
  active,
  onConnect,
  onToggle,
  onOpenSettings,
  onSelectFacebookPage,
}: PlatformCardProps) {
  const meta = getPlatformStatusMeta(connection);
  const isConnected = connection?.status === 'connected';
  const copyNo = nodeKey.split('#')[1];
  const name = PLATFORM_LABELS[platform] + (copyNo ? ' ' + copyNo : '');

  return (
    <>
      <div className="flex items-center gap-3 p-4">
        <span className="relative shrink-0">
          {isConnected && connection?.accountAvatar ? (
            <>
              <img
                src={connection.accountAvatar}
                alt=""
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-full object-cover bg-mist"
              />
              <PlatformLogo
                platform={platform}
                className="absolute -bottom-1 -right-1 w-6 h-6 bg-white rounded-full"
              />
            </>
          ) : (
            <PlatformLogo platform={platform} className="w-12 h-12" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-lg leading-tight truncate">
            {(isConnected && connection?.accountName) || name}
          </h3>
          <p className="flex items-center gap-2 text-sm text-muted">
            <span className={`lamp ${meta.lamp}`} />
            {isConnected ? name + ' · เชื่อมแล้ว' : platform === 'youtube' ? meta.label : 'โพสต์ด้วยตนเอง'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onOpenSettings(nodeKey)}
          aria-label={`ตั้งค่า ${name}`}
          className="nodrag icon-btn"
        >
          <Settings className="w-5 h-5" />
        </button>
      </div>

      {connection?.lastError && (
        <p className="note note-bad mx-4 mb-3 line-clamp-3">{connection.lastError}</p>
      )}

      <div className="perf" />

      <div className="nodrag p-4 space-y-3">
        {isConnected ? (
          <>
            {platform === 'facebook' && (
              <select
                aria-label="เพจที่จะโพสต์"
                value={connection?.selectedPageId || ''}
                onChange={(e) => onSelectFacebookPage(e.target.value)}
                className="field"
              >
                {!connection?.pages?.length && <option value="">ไม่พบเพจในบัญชีนี้</option>}
                {connection?.pages?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
            <div className="flex items-center justify-between gap-3">
              <span className="font-semibold">{active ? 'ส่งคลิปไปที่นี่' : 'ไม่ส่งไปที่นี่'}</span>
              <button
                type="button"
                role="switch"
                aria-checked={active}
                aria-label={`ส่งคลิปไป ${name}`}
                onClick={() => onToggle(nodeKey)}
                className="switch"
              />
            </div>
          </>
        ) : (
          <button
            type="button"
            disabled={connecting && platform === 'youtube'}
            onClick={() => onConnect(nodeKey)}
            className="btn btn-ink w-full"
          >
            {connecting ? 'กำลังเชื่อม...' : platform === 'youtube' ? 'เชื่อมผ่าน Google' : 'เชื่อมบัญชี'}
          </button>
        )}
        <div className="flex items-center gap-4 text-sm text-muted">
          <button type="button" onClick={() => onDuplicate(nodeKey)} aria-label={`คัดลอกการ์ด ${name}`}
            title="คัดลอกการ์ด หรือกด Ctrl+C แล้ว Ctrl+V" className="flex items-center gap-1 underline">
            <Copy className="w-4 h-4" />คัดลอกการ์ด
          </button>
          {copyNo && (
            <button type="button" onClick={() => onRemoveNode(nodeKey)} aria-label={`ลบการ์ด ${name}`}
              title="ลบการ์ดนี้" className="flex items-center gap-1 underline text-coral">
              <Trash2 className="w-4 h-4" />ลบการ์ด
            </button>
          )}
        </div>
      </div>
    </>
  );
}

export const PlatformNode = memo(function PlatformNode({ data }: NodeProps<PlatformFlowNode>) {
  return (
    <div
      data-testid={`platform-node-${data.nodeKey}`}
      className={`sheet w-[270px] transition-transform duration-300 ${data.active ? '' : 'scale-[0.97]'}`}
    >
      <Handle
        type="target"
        position={data.side === 'left' ? Position.Right : Position.Left}
        id={`target-${data.nodeKey}`}
        className={data.connection?.status === 'connected' ? '' : 'is-off'}
      />
      <PlatformCard {...data} />
    </div>
  );
});
