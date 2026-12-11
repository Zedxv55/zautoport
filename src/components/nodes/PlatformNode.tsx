import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { AlertCircle, CheckCircle2, Link2, Link2Off, Settings, Unplug } from 'lucide-react';
import { PLATFORM_LABELS, type PlatformConnectionDoc, type PlatformId } from '../../types/autoport';
import { PlatformLogo } from '../PlatformLogos';

export interface PlatformNodeData extends Record<string, unknown> {
  platform: PlatformId;
  side: 'left' | 'right';
  connection?: PlatformConnectionDoc;
  connecting?: boolean;
  onConnect: (platform: PlatformId) => void;
  onDisconnect: (platform: PlatformId) => void;
  onOpenSettings: (platform: PlatformId) => void;
  onSelectFacebookPage: (pageId: string) => void;
}

export type PlatformFlowNode = Node<PlatformNodeData, 'platformNode'>;

export function getPlatformStatusMeta(connection?: PlatformConnectionDoc) {
  if (!connection || (!connection.hasCredentials && connection.status === 'unconfigured')) {
    return {
      label: 'ยังไม่ได้เชื่อมต่อ',
      tone: 'text-slate-400',
      icon: Unplug,
    };
  }
  if (connection.status === 'needs_reconnect') {
    return {
      label: 'กรุณาเชื่อมต่อใหม่',
      tone: 'text-amber-400',
      icon: AlertCircle,
    };
  }
  if (connection.status === 'connected') {
    return {
      label: 'เชื่อมต่อแล้ว',
      tone: 'text-emerald-400',
      icon: CheckCircle2,
    };
  }
  return {
    label: 'ยังไม่ได้เชื่อมต่อ',
    tone: 'text-sky-300',
    icon: Link2,
  };
}

export function PlatformNode({ data }: NodeProps<PlatformFlowNode>) {
  const {
    platform,
    side,
    connection,
    connecting,
    onConnect,
    onDisconnect,
    onOpenSettings,
    onSelectFacebookPage,
  } = data;

  const statusMeta = getPlatformStatusMeta(connection);
  const StatusIcon = statusMeta.icon;
  const isConnected = connection?.status === 'connected';
  const hasCredentials = Boolean(connection?.hasCredentials);

  return (
    <div
      data-testid={`platform-node-${platform}`}
      className={`w-[270px] rounded-xl bg-[#111827] border p-4 space-y-3 transition-colors ${
        isConnected ? 'border-slate-700' : 'border-slate-800'
      }`}
    >
      <Handle
        type="target"
        position={side === 'left' ? Position.Right : Position.Left}
        id={`target-${platform}`}
        className="!w-3.5 !h-3.5 !bg-sky-400 !border-2 !border-[#090D16]"
      />

      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <PlatformLogo platform={platform} className="w-7 h-7 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-100 truncate">
              {PLATFORM_LABELS[platform]}
            </h3>
            <div className={`flex items-center gap-1.5 text-xs ${statusMeta.tone}`}>
              <StatusIcon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{statusMeta.label}</span>
            </div>
          </div>
        </div>
      </div>

      {isConnected && (
        <div className="flex items-center gap-2.5 p-2 rounded-lg bg-slate-900/80 border border-slate-800/80">
          {connection?.accountAvatar ? (
            <img
              src={connection.accountAvatar}
              alt={connection.accountName || PLATFORM_LABELS[platform]}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-full object-cover shrink-0 bg-slate-800"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center text-xs font-semibold text-slate-300 shrink-0">
              {(connection?.accountName || PLATFORM_LABELS[platform]).slice(0, 1).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-slate-100 truncate">
              {connection?.accountName || 'บัญชีที่เชื่อมต่อแล้ว'}
            </p>
            {connection?.lastError && (
              <p className="text-[11px] text-rose-400 truncate">{connection.lastError}</p>
            )}
          </div>
        </div>
      )}

      {platform === 'facebook' && isConnected && (
        <div className="nodrag nopan space-y-1">
          <label
            htmlFor="fb-page-select-node"
            className="block text-[11px] text-slate-400"
          >
            เพจที่ต้องการโพสต์
          </label>
          <select
            id="fb-page-select-node"
            value={connection?.selectedPageId || ''}
            onChange={(e) => onSelectFacebookPage(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
          >
            {(!connection?.pages || connection.pages.length === 0) && (
              <option value="">ไม่พบเพจในบัญชีนี้</option>
            )}
            {connection?.pages?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="nodrag nopan flex items-center gap-2 pt-1">
        {isConnected ? (
          <button
            type="button"
            onClick={() => onDisconnect(platform)}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/80 hover:text-rose-200 border border-slate-700 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
          >
            <Link2Off className="w-3.5 h-3.5" />
            <span>ยกเลิก</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={!hasCredentials || connecting}
            onClick={() => onConnect(platform)}
            title={
              hasCredentials
                ? `เชื่อมต่อบัญชี ${PLATFORM_LABELS[platform]}`
                : 'กรุณากดตั้งค่าเพื่อกรอก Client ID และ Client Secret ก่อน'
            }
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>{connecting ? 'กำลังเชื่อม...' : 'เชื่อมต่อ'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => onOpenSettings(platform)}
          aria-label={`ตั้งค่า ${PLATFORM_LABELS[platform]}`}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
        >
          <Settings className="w-3.5 h-3.5" />
          <span>ตั้งค่า</span>
        </button>
      </div>
    </div>
  );
}
