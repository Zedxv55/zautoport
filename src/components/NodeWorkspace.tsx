import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  NodeChangeset,
  ReactFlow,
  getBezierPath,
  type Connection,
  type Edge,
  type EdgeProps,
  type NodeTypes,
  type Viewport,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { X } from 'lucide-react';
import { auth } from '../lib/firebase';
import {
  PLATFORM_LABELS,
  PLATFORM_ORDER,
  type PlatformConnectionDoc,
  type PlatformId,
  type PostJobDoc,
  type VideoAssetDoc,
  type WorkspaceDoc,
} from '../types/autoport';
import { PlatformLogo } from './PlatformLogos';
import { PlatformSettingsDrawer } from './PlatformSettingsDrawer';
import { PublishConfirmModal } from './PublishConfirmModal';
import { VideoComposerPanel, type ComposerSubmission } from './VideoComposerPanel';
import {
  PlatformNode,
  getPlatformStatusMeta,
  type PlatformFlowNode,
} from './nodes/PlatformNode';
import { VideoNode, type VideoFlowNode } from './nodes/VideoNode';

type AnyFlowNode = VideoFlowNode | PlatformFlowNode;

function AutoportEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style,
  data,
}: EdgeProps) {
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const onRemove = (data as { onRemove?: (edgeId: string) => void } | undefined)?.onRemove;

  return (
    <>
      <BaseEdge id={id} path={edgePath} style={style} />
      <EdgeLabelRenderer>
        <div
          style={{
            position: 'absolute',
            transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            pointerEvents: 'all',
          }}
          className="nodrag nopan"
        >
          {onRemove && (
            <button
              type="button"
              onClick={() => onRemove(id)}
              aria-label="ลบเส้นเชื่อม"
              title="ลบเส้นเชื่อม"
              className="w-6 h-6 rounded-full bg-slate-900 border border-slate-700 hover:border-rose-500 hover:text-rose-400 text-slate-300 flex items-center justify-center shadow transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

const nodeTypes: NodeTypes = {
  videoNode: VideoNode,
  platformNode: PlatformNode,
};

const edgeTypes = {
  autoportEdge: AutoportEdge,
};

export function NodeWorkspace({
  uid,
  workspace,
  onSaveWorkspace,
  connections,
  videos,
  setVideos,
  jobs,
  onNotify,
  onNavigateQueue,
}: {
  uid: string;
  workspace: WorkspaceDoc;
  onSaveWorkspace: (patch: Partial<WorkspaceDoc>) => void;
  connections: Partial<Record<PlatformId, PlatformConnectionDoc>>;
  videos: VideoAssetDoc[];
  setVideos: React.Dispatch<React.SetStateAction<VideoAssetDoc[]>>;
  jobs: PostJobDoc[];
  onNotify: (msg: { type: 'info' | 'error' | 'success'; text: string }) => void;
  onNavigateQueue: () => void;
}) {
  const [settingsPlatform, setSettingsPlatform] = useState<PlatformId | null>(null);
  const [connectingPlatform, setConnectingPlatform] = useState<PlatformId | null>(null);
  const [pendingSubmission, setPendingSubmission] = useState<ComposerSubmission | null>(null);

  const [positions, setPositions] = useState(workspace.nodePositions);
  const [activePlatforms, setActivePlatforms] = useState<PlatformId[]>(workspace.activePlatforms);
  const [viewport, setViewport] = useState<Viewport>(workspace.viewport);
  const [recurringSlots, setRecurringSlots] = useState(workspace.recurringSlots);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setPositions(workspace.nodePositions);
    setActivePlatforms(workspace.activePlatforms);
    setViewport(workspace.viewport);
    setRecurringSlots(workspace.recurringSlots);
  }, [workspace]);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnectingPlatform(null);
        const plat = event.data.platform as PlatformId;
        onNotify({
          type: 'success',
          text: `เชื่อมต่อบัญชี ${PLATFORM_LABELS[plat] || plat} เรียบร้อยแล้ว`,
        });
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnectingPlatform(null);
        onNotify({
          type: 'error',
          text: event.data.error || 'เชื่อมต่อบัญชีไม่สำเร็จ',
        });
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [onNotify]);

  const handleConnect = useCallback(
    async (platform: PlatformId) => {
      const user = auth.currentUser;
      if (!user) return;
      setConnectingPlatform(platform);
      try {
        const idToken = await user.getIdToken();
        const res = await fetch(`/api/platforms/${platform}/auth-url`, {
          headers: { Authorization: `Bearer ${idToken}` },
          credentials: 'include',
        });
        const json = (await res.json()) as { url?: string; error?: string };
        if (!res.ok || !json.url) {
          throw new Error(json.error || 'ไม่สามารถสร้างลิงก์เชื่อมต่อ OAuth ได้');
        }

        const popup = window.open(json.url, `autoport_oauth_${platform}`, 'width=600,height=720');
        if (!popup) {
          setConnectingPlatform(null);
          onNotify({
            type: 'error',
            text: 'เบราว์เซอร์บล็อกหน้าต่างป๊อปอัป กรุณาอนุญาตป๊อปอัปสำหรับเว็บไซต์นี้แล้วลองอีกครั้ง',
          });
          return;
        }

        popupRef.current = popup;
        stopPolling();
        pollTimerRef.current = window.setInterval(() => {
          if (!popup.closed) return;
          stopPolling();
          popupRef.current = null;
          setConnectingPlatform(null);
        }, 500);
      } catch (err) {
        setConnectingPlatform(null);
        onNotify({
          type: 'error',
          text: err instanceof Error ? err.message : 'เกิดข้อผิดพลาดระหว่างเชื่อมต่อ',
        });
      }
    },
    [onNotify],
  );

  const handleDisconnect = useCallback(
    async (platform: PlatformId) => {
      const user = auth.currentUser;
      if (!user) return;
      try {
        const idToken = await user.getIdToken();
        const res = await fetch(`/api/platforms/${platform}/disconnect`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${idToken}` },
        });
        const json = (await res.json()) as { ok?: boolean; error?: string };
        if (!res.ok || !json.ok) {
          throw new Error(json.error || 'ยกเลิกการเชื่อมต่อไม่สำเร็จ');
        }
        setActivePlatforms((prev) => {
          const next = prev.filter((p) => p !== platform);
          onSaveWorkspace({ activePlatforms: next });
          return next;
        });
        onNotify({
          type: 'info',
          text: `ยกเลิกการเชื่อมต่อ ${PLATFORM_LABELS[platform]} แล้ว`,
        });
      } catch (err) {
        onNotify({
          type: 'error',
          text: err instanceof Error ? err.message : 'เกิดข้อผิดพลาด',
        });
      }
    },
    [onNotify, onSaveWorkspace],
  );

  const handleSelectFacebookPage = useCallback(
    async (pageId: string) => {
      const user = auth.currentUser;
      if (!user) return;
      try {
        const idToken = await user.getIdToken();
        const res = await fetch('/api/platforms/facebook/select-page', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ pageId }),
        });
        if (!res.ok) {
          const j = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(j.error || 'เลือกเพจไม่สำเร็จ');
        }
      } catch (err) {
        onNotify({
          type: 'error',
          text: err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการเลือกเพจ',
        });
      }
    },
    [onNotify],
  );

  const handleRefreshTikTokCreatorInfo = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) return;
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/platforms/tiktok/creator-info', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'อัปเดตข้อมูลบัญชี TikTok ไม่สำเร็จ');
      }
      onNotify({ type: 'success', text: 'อัปเดตสิทธิ์และข้อกำหนด TikTok ล่าสุดแล้ว' });
    } catch (err) {
      onNotify({
        type: 'error',
        text: err instanceof Error ? err.message : 'ไม่สามารถดึง creator_info จาก TikTok ได้',
      });
    }
  }, [onNotify]);

  const handleChangeRecurringSlots = useCallback(
    (nextSlots: WorkspaceDoc['recurringSlots']) => {
      setRecurringSlots(nextSlots);
      onSaveWorkspace({ recurringSlots: nextSlots });
    },
    [onSaveWorkspace],
  );

  const handleTogglePlatform = (platform: PlatformId) => {
    const conn = connections[platform];
    if (conn?.status !== 'connected') {
      onNotify({
        type: 'error',
        text: `กรุณาเชื่อมต่อบัญชี ${PLATFORM_LABELS[platform]} ก่อนเปิดใช้งานปลายทางนี้`,
      });
      return;
    }
    setActivePlatforms((prev) => {
      const next = prev.includes(platform)
        ? prev.filter((p) => p !== platform)
        : [...prev, platform];
      onSaveWorkspace({ activePlatforms: next });
      return next;
    });
  };

  // Determine edge status color from latest active/recent job per platform
  const edgeStateByPlatform = useMemo(() => {
    const map: Partial<Record<PlatformId, { stroke: string; animated: boolean }>> = {};
    for (const p of PLATFORM_ORDER) {
      const latest = jobs.find((j) => j.platform === p);
      if (!latest || latest.status === 'scheduled' || latest.status === 'cancelled') {
        map[p] = { stroke: '#64748B', animated: false };
      } else if (latest.status === 'processing') {
        map[p] = { stroke: '#38BDF8', animated: true };
      } else if (latest.status === 'published') {
        map[p] = { stroke: '#16A34A', animated: false };
      } else {
        map[p] = { stroke: '#DC2626', animated: false };
      }
    }
    return map;
  }, [jobs]);

  const flowNodes: AnyFlowNode[] = useMemo(
    () => [
      {
        id: 'video',
        type: 'videoNode',
        position: positions.video,
        data: {
          uid,
          videos,
          setVideos,
          activePlatforms,
          connections,
          recurringSlots,
          onChangeRecurringSlots: handleChangeRecurringSlots,
          onRefreshTikTokCreatorInfo: handleRefreshTikTokCreatorInfo,
          onStartPublish: setPendingSubmission,
        },
      },
      {
        id: 'facebook',
        type: 'platformNode',
        position: positions.facebook,
        data: {
          platform: 'facebook',
          side: 'left',
          connection: connections.facebook,
          connecting: connectingPlatform === 'facebook',
          onConnect: handleConnect,
          onDisconnect: handleDisconnect,
          onOpenSettings: setSettingsPlatform,
          onSelectFacebookPage: handleSelectFacebookPage,
        },
      },
      {
        id: 'instagram',
        type: 'platformNode',
        position: positions.instagram,
        data: {
          platform: 'instagram',
          side: 'left',
          connection: connections.instagram,
          connecting: connectingPlatform === 'instagram',
          onConnect: handleConnect,
          onDisconnect: handleDisconnect,
          onOpenSettings: setSettingsPlatform,
          onSelectFacebookPage: handleSelectFacebookPage,
        },
      },
      {
        id: 'youtube',
        type: 'platformNode',
        position: positions.youtube,
        data: {
          platform: 'youtube',
          side: 'right',
          connection: connections.youtube,
          connecting: connectingPlatform === 'youtube',
          onConnect: handleConnect,
          onDisconnect: handleDisconnect,
          onOpenSettings: setSettingsPlatform,
          onSelectFacebookPage: handleSelectFacebookPage,
        },
      },
      {
        id: 'tiktok',
        type: 'platformNode',
        position: positions.tiktok,
        data: {
          platform: 'tiktok',
          side: 'right',
          connection: connections.tiktok,
          connecting: connectingPlatform === 'tiktok',
          onConnect: handleConnect,
          onDisconnect: handleDisconnect,
          onOpenSettings: setSettingsPlatform,
          onSelectFacebookPage: handleSelectFacebookPage,
        },
      },
    ],
    [
      positions,
      uid,
      videos,
      setVideos,
      activePlatforms,
      connections,
      recurringSlots,
      handleChangeRecurringSlots,
      handleRefreshTikTokCreatorInfo,
      connectingPlatform,
      handleConnect,
      handleDisconnect,
      handleSelectFacebookPage,
    ],
  );

  const handleRemoveEdge = useCallback(
    (edgeId: string) => {
      const plat = edgeId.replace('edge-', '') as PlatformId;
      setActivePlatforms((prev) => {
        const next = prev.filter((p) => p !== plat);
        onSaveWorkspace({ activePlatforms: next });
        return next;
      });
    },
    [onSaveWorkspace],
  );

  const flowEdges: Edge[] = useMemo(() => {
    return activePlatforms.map((plat) => {
      const sideHandle = plat === 'facebook' || plat === 'instagram' ? 'source-left' : 'source-right';
      const visuals = edgeStateByPlatform[plat] || { stroke: '#64748B', animated: false };
      return {
        id: `edge-${plat}`,
        source: 'video',
        sourceHandle: sideHandle,
        target: plat,
        targetHandle: `target-${plat}`,
        type: 'autoportEdge',
        animated: visuals.animated,
        style: {
          stroke: visuals.stroke,
          strokeWidth: 2.5,
        },
        data: {
          onRemove: handleRemoveEdge,
        },
      };
    });
  }, [activePlatforms, edgeStateByPlatform, handleRemoveEdge]);

  const handleNodesChange = useCallback(
    (changes: NodeChangeset<AnyFlowNode>) => {
      const updated = changes.applyTo(flowNodes);
      const nextPositions = { ...positions };
      let changed = false;
      for (const n of updated) {
        const key = n.id as keyof WorkspaceDoc['nodePositions'];
        if (
          nextPositions[key] &&
          (nextPositions[key].x !== n.position.x || nextPositions[key].y !== n.position.y)
        ) {
          nextPositions[key] = { x: Math.round(n.position.x), y: Math.round(n.position.y) };
          changed = true;
        }
      }
      if (changed) {
        setPositions(nextPositions);
        onSaveWorkspace({ nodePositions: nextPositions });
      }
    },
    [flowNodes, positions, onSaveWorkspace],
  );

  const handleConnectEdge = useCallback(
    (connection: Connection) => {
      const target = connection.target as PlatformId;
      if (!PLATFORM_ORDER.includes(target)) return;
      if (connections[target]?.status !== 'connected') {
        onNotify({
          type: 'error',
          text: `เชื่อมต่อบัญชี ${PLATFORM_LABELS[target]} ก่อน จึงจะลากเส้นเชื่อมได้`,
        });
        return;
      }
      setActivePlatforms((prev) => {
        if (prev.includes(target)) return prev;
        const next = [...prev, target];
        onSaveWorkspace({ activePlatforms: next });
        return next;
      });
    },
    [connections, onNotify, onSaveWorkspace],
  );

  const handleEdgesDelete = useCallback(
    (deleted: Edge[]) => {
      const removedPlatforms = new Set(deleted.map((e) => e.target as PlatformId));
      setActivePlatforms((prev) => {
        const next = prev.filter((p) => !removedPlatforms.has(p));
        onSaveWorkspace({ activePlatforms: next });
        return next;
      });
    },
    [onSaveWorkspace],
  );

  return (
    <div className="relative flex-1 flex flex-col min-h-0">
      {/* Desktop Interactive Node Canvas */}
      <div
        data-testid="desktop-node-canvas"
        className="hidden md:block flex-1 w-full h-full min-h-[680px]"
      >
        <ReactFlow
          nodes={flowNodes}
          edges={flowEdges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          defaultViewport={viewport}
          onMoveEnd={(_evt, vp) => {
            setViewport(vp);
            onSaveWorkspace({ viewport: vp });
          }}
          onNodesChange={handleNodesChange}
          onConnect={handleConnectEdge}
          onEdgesDelete={handleEdgesDelete}
          isValidConnection={(conn) => {
            const target = conn.target as PlatformId;
            return conn.source === 'video' && connections[target]?.status === 'connected';
          }}
          fitView
          fitViewOptions={{ padding: 0.16 }}
          minZoom={0.45}
          maxZoom={1.5}
          proOptions={{ hideAttribution: true }}
        >
          <Background color="#1E293B" gap={24} size={1} />
          <Controls />
        </ReactFlow>

        {/* Legend Strip (Bottom-Left) */}
        <div className="pointer-events-none absolute bottom-4 left-16 z-10 flex items-center gap-4 px-3.5 py-2 rounded-lg bg-[#111827]/95 border border-slate-800 text-[11px] text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-slate-500 inline-block" /> พร้อม
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-sky-400 inline-block" /> กำลังโพสต์
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-emerald-500 inline-block" /> สำเร็จ
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-rose-500 inline-block" /> ผิดพลาด
          </span>
        </div>
      </div>

      {/* Mobile Stacked Card Layout */}
      <div
        data-testid="mobile-card-workspace"
        className="md:hidden flex-1 overflow-y-auto p-4 space-y-5"
      >
        <section className="space-y-3">
          <h2 className="font-display text-sm font-semibold text-slate-200">
            1. เลือกแพลตฟอร์มปลายทาง
          </h2>
          <div className="space-y-2.5">
            {PLATFORM_ORDER.map((plat) => {
              const conn = connections[plat];
              const isConnected = conn?.status === 'connected';
              const isEnabled = activePlatforms.includes(plat);
              const meta = getPlatformStatusMeta(conn);
              const StatusIcon = meta.icon;

              return (
                <div
                  key={plat}
                  className="bg-[#111827] border border-slate-800 rounded-xl p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <PlatformLogo platform={plat} className="w-6 h-6 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-100">
                          {PLATFORM_LABELS[plat]}
                        </p>
                        <p className={`text-xs flex items-center gap-1 ${meta.tone}`}>
                          <StatusIcon className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">
                            {isConnected ? conn?.accountName || meta.label : meta.label}
                          </span>
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={isEnabled}
                      aria-label={`เปิดหรือปิดการโพสต์ไป ${PLATFORM_LABELS[plat]}`}
                      onClick={() => handleTogglePlatform(plat)}
                      className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                        isEnabled ? 'bg-sky-500' : 'bg-slate-700'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                          isEnabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {plat === 'facebook' && isConnected && (
                    <select
                      aria-label="เลือกเพจ Facebook"
                      value={conn?.selectedPageId || ''}
                      onChange={(e) => handleSelectFacebookPage(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100"
                    >
                      {conn?.pages?.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  )}

                  <div className="flex items-center gap-2">
                    {isConnected ? (
                      <button
                        type="button"
                        onClick={() => handleDisconnect(plat)}
                        className="flex-1 py-2 rounded-lg bg-slate-800 text-xs font-medium text-slate-200"
                      >
                        ยกเลิกเชื่อมต่อ
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!conn?.hasCredentials || connectingPlatform === plat}
                        onClick={() => handleConnect(plat)}
                        className="flex-1 py-2 rounded-lg bg-sky-500 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 text-xs font-semibold"
                      >
                        {connectingPlatform === plat ? 'กำลังเชื่อมต่อ...' : 'เชื่อมต่อบัญชี'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSettingsPlatform(plat)}
                      className="px-3.5 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs font-medium text-slate-200"
                    >
                      ตั้งค่า
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="bg-[#111827] border border-slate-800 rounded-xl p-4">
          <VideoComposerPanel
            uid={uid}
            videos={videos}
            setVideos={setVideos}
            activePlatforms={activePlatforms}
            connections={connections}
            recurringSlots={recurringSlots}
            onChangeRecurringSlots={handleChangeRecurringSlots}
            onRefreshTikTokCreatorInfo={handleRefreshTikTokCreatorInfo}
            onStartPublish={setPendingSubmission}
          />
        </section>
      </div>

      {/* Platform API Settings Drawer */}
      <PlatformSettingsDrawer
        platform={settingsPlatform}
        connection={settingsPlatform ? connections[settingsPlatform] : undefined}
        onClose={() => setSettingsPlatform(null)}
        onSaved={(plat) => {
          onNotify({
            type: 'success',
            text: `บันทึกคีย์ API ของ ${PLATFORM_LABELS[plat]} แล้ว ตอนนี้สามารถกดปุ่มเชื่อมต่อได้เลย`,
          });
        }}
      />

      {/* Pre-Publish Confirmation Summary Modal */}
      <PublishConfirmModal
        submission={pendingSubmission}
        activePlatforms={activePlatforms}
        connections={connections}
        uid={uid}
        onClose={() => setPendingSubmission(null)}
        onSuccess={(msg) => {
          setPendingSubmission(null);
          onNotify({ type: 'success', text: msg });
          onNavigateQueue();
        }}
      />
    </div>
  );
}
