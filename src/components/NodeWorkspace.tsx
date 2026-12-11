import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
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
import { LaunchOverlay } from './LaunchOverlay';
import { PlatformSettingsDrawer } from './PlatformSettingsDrawer';
import { PublishConfirmModal } from './PublishConfirmModal';
import { Sky, PlaneShape, bangkokMinutes, minutesOf, useNow } from './Sky';
import { VideoComposerPanel } from './VideoComposerPanel';
import { useComposer, type ComposerSubmission } from '../hooks/useComposer';
import { utcIsoToBangkokParts } from '../utils/scheduling';
import { PlatformCard, PlatformNode, type PlatformFlowNode } from './nodes/PlatformNode';
import { LaunchButton, VideoCard, VideoNode, type VideoFlowNode } from './nodes/VideoNode';

type AnyFlowNode = VideoFlowNode | PlatformFlowNode;

function AutoportEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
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
  const { onRemove, color, speed } = data as {
    onRemove: (edgeId: string) => void;
    color: string;
    speed: number;
  };
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  return (
    <>
      <path d={edgePath} fill="none" stroke="#14183A" strokeOpacity={0.22} strokeWidth={9} strokeLinecap="round" />
      <BaseEdge
        id={id}
        path={edgePath}
        interactionWidth={28}
        className="contrail"
        style={{ stroke: color, strokeWidth: 5, strokeLinecap: 'round' }}
      />
      {!still && (
        <g key={speed}>
          <PlaneShape scale={1.15} />
          <animateMotion dur={`${speed}s`} repeatCount="indefinite" rotate="auto" path={edgePath} />
        </g>
      )}
      <EdgeLabelRenderer>
        <button
          type="button"
          onClick={() => onRemove(id)}
          aria-label="ลบเส้นเชื่อม"
          title="ลบเส้นเชื่อม"
          style={{
            position: 'absolute',
            transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            pointerEvents: 'all',
          }}
          className="nodrag nopan w-8 h-8 rounded-full bg-white text-muted hover:text-coral grid place-items-center shadow-lg opacity-60 hover:opacity-100 focus-visible:opacity-100 transition-opacity"
        >
          <X className="w-4 h-4" />
        </button>
      </EdgeLabelRenderer>
    </>
  );
}

function useIsDesktop() {
  const query = '(min-width: 1024px)';
  const [is, setIs] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setIs(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return is;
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
  const [recurringSlots, setRecurringSlots] = useState(workspace.recurringSlots);

  const [launched, setLaunched] = useState<{ text: string; platforms: PlatformId[] } | null>(null);
  const isDesktop = useIsDesktop();
  const now = useNow();

  const composer = useComposer({
    uid,
    videos,
    setVideos,
    jobs,
    activePlatforms,
    connections,
    recurringSlots,
  });

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setPositions(workspace.nodePositions);
    setActivePlatforms(workspace.activePlatforms);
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
      // ยังไม่ได้เชื่อม: พาไปเชื่อมเลย
      if (conn?.hasCredentials) void handleConnect(platform);
      else setSettingsPlatform(platform);
      return;
    }
    const next = activePlatforms.includes(platform)
      ? activePlatforms.filter((p) => p !== platform)
      : [...activePlatforms, platform];
    setActivePlatforms(next);
    onSaveWorkspace({ activePlatforms: next });
  };

  const handleLaunch = () => {
    const next = composer.next;
    if (!next) {
      setPendingSubmission(composer.buildSubmission());
      return;
    }
    if (next.step === 'platform') {
      onNotify({ type: 'info', text: 'เปิดสวิตช์ปลายทาง หรือลากเส้นจากคลิปไปหาแพลตฟอร์มที่อยากโพสต์' });
      return;
    }
    composer.setStep(next.step);
    document.getElementById('composer-panel')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  // ท้องฟ้าตามเวลาที่จะโพสต์
  const skyMinutes =
    composer.scheduleMode === 'now' || composer.plan.error
      ? bangkokMinutes(now)
      : minutesOf(utcIsoToBangkokParts(composer.plan.times[0]).time);

  // Determine edge status color from latest active/recent job per platform
  const edgeStateByPlatform = useMemo(() => {
    const map: Partial<Record<PlatformId, { color: string; speed: number }>> = {};
    for (const p of PLATFORM_ORDER) {
      const mine = jobs.filter((j) => j.platform === p);
      const status = mine.some((j) => j.status === 'processing') ? 'processing' : mine[0]?.status;
      map[p] =
        status === 'processing'
          ? { color: '#FFC72C', speed: 1.8 }
          : status === 'published'
            ? { color: '#9BFFCF', speed: 6 }
            : status === 'failed'
              ? { color: '#FF9AA9', speed: 6 }
              : { color: '#FFFFFF', speed: 6 };
    }
    return map;
  }, [jobs]);

  const platformProps = (platform: PlatformId) => ({
    platform,
    connection: connections[platform],
    connecting: connectingPlatform === platform,
    active: activePlatforms.includes(platform),
    onConnect: handleConnect,
    onToggle: handleTogglePlatform,
    onOpenSettings: setSettingsPlatform,
    onSelectFacebookPage: handleSelectFacebookPage,
  });

  const flowNodes: AnyFlowNode[] = [
    {
      id: 'video',
      type: 'videoNode',
      width: 470,
      initialHeight: 420,
      position: positions.video,
      data: { c: composer, onTogglePlatform: handleTogglePlatform, onLaunch: handleLaunch },
    },
    ...PLATFORM_ORDER.map(
      (platform): PlatformFlowNode => ({
        id: platform,
        type: 'platformNode',
        width: 270,
        initialHeight: 200,
        position: positions[platform],
        data: {
          ...platformProps(platform),
          side: platform === 'facebook' || platform === 'instagram' ? 'left' : 'right',
        },
      }),
    ),
  ];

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
      const visuals = edgeStateByPlatform[plat] || { color: '#FFFFFF', speed: 6 };
      return {
        id: `edge-${plat}`,
        source: 'video',
        sourceHandle: sideHandle,
        target: plat,
        targetHandle: `target-${plat}`,
        type: 'autoportEdge',
        data: { onRemove: handleRemoveEdge, ...visuals },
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

  const panel = (
    <VideoComposerPanel
      c={composer}
      onChangeRecurringSlots={handleChangeRecurringSlots}
      onRefreshTikTokCreatorInfo={handleRefreshTikTokCreatorInfo}
    />
  );

  return (
    <Sky minutes={skyMinutes} className="relative flex-1 min-h-0 min-w-0 w-full">
      {isDesktop ? (
        <div className="absolute inset-0 flex pt-[84px]">
          <div data-testid="desktop-node-canvas" className="relative flex-1 min-w-0">
            <ReactFlow
              nodes={flowNodes}
              edges={flowEdges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onMoveEnd={(evt, vp: Viewport) => {
                if (evt) onSaveWorkspace({ viewport: vp });
              }}
              onNodesChange={handleNodesChange}
              onConnect={handleConnectEdge}
              onEdgesDelete={handleEdgesDelete}
              isValidConnection={(conn) =>
                conn.source === 'video' &&
                connections[conn.target as PlatformId]?.status === 'connected'
              }
              fitView
              fitViewOptions={{ padding: '3%', maxZoom: 1.1 }}
              minZoom={0.4}
              maxZoom={1.5}
              proOptions={{ hideAttribution: true }}
            >
              <Controls showInteractive={false} />
            </ReactFlow>
          </div>
          <aside className="sheet w-[350px] xl:w-[392px] shrink-0 mr-4 mb-4 overflow-hidden flex flex-col">
            {panel}
          </aside>
        </div>
      ) : (
        <div data-testid="mobile-card-workspace" className="absolute inset-0 overflow-y-auto pt-[76px]">
          <div className="relative max-w-xl mx-auto px-4 pb-28 space-y-4">
            <section className="sheet">
              <VideoCard c={composer} onTogglePlatform={handleTogglePlatform} onLaunch={handleLaunch} />
            </section>
            <section className="sheet overflow-hidden">{panel}</section>
            <section className="space-y-3">
              {PLATFORM_ORDER.map((p) => (
                <div key={p} className="sheet">
                  <PlatformCard {...platformProps(p)} />
                </div>
              ))}
            </section>
          </div>
          <div className="fixed bottom-0 inset-x-0 z-20 bg-white p-3 pb-4 rounded-t-3xl shadow-[0_-12px_30px_-12px_rgb(20_24_58_/_0.5)]">
            <div className="max-w-xl mx-auto">
              <LaunchButton c={composer} onLaunch={handleLaunch} />
            </div>
          </div>
        </div>
      )}

      {launched && (
        <LaunchOverlay
          text={launched.text}
          platforms={launched.platforms}
          minutes={skyMinutes}
          onDone={() => {
            setLaunched(null);
            onNavigateQueue();
          }}
        />
      )}

      {/* Platform API Settings Drawer */}
      <PlatformSettingsDrawer
        platform={settingsPlatform}
        connection={settingsPlatform ? connections[settingsPlatform] : undefined}
        onClose={() => setSettingsPlatform(null)}
        onConnect={handleConnect}
        onDisconnect={handleDisconnect}
        onSaved={(plat) => {
          onNotify({
            type: 'success',
            text: `บันทึกคีย์ ${PLATFORM_LABELS[plat]} แล้ว กดเชื่อมบัญชีต่อได้เลย`,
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
          composer.resetAfterPublish();
          setLaunched({ text: msg, platforms: activePlatforms });
        }}
      />
    </Sky>
  );
}
