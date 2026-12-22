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
import { authorizeChannel, prepareGoogle } from '../lib/youtubeAuth';
import { type Channel, YouTubeError } from '../lib/youtube';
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
import { connectSocial } from '../lib/socialConnect';
import { renewSocial, type SocialSession } from '../lib/socialPost';
import { loadAccounts, saveAccounts } from '../lib/accountStore';
import { PlatformSettingsDrawer } from './PlatformSettingsDrawer';
import { PublishConfirmModal } from './PublishConfirmModal';
import { Sky, PlaneShape, bangkokMinutes, minutesOf, useNow } from './Sky';
import { VideoComposerPanel } from './VideoComposerPanel';
import { useAutoQueue } from '../hooks/useAutoQueue';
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
  onUploaded,
  videos,
  setVideos,
  jobs,
  onNotify,
  onJobUpdate,
  onQueueControls,
  onNavigateQueue,
}: {
  uid: string;
  workspace: WorkspaceDoc;
  onSaveWorkspace: (patch: Partial<WorkspaceDoc>) => void;
  onUploaded: (job: PostJobDoc) => void;
  videos: VideoAssetDoc[];
  setVideos: React.Dispatch<React.SetStateAction<VideoAssetDoc[]>>;
  jobs: PostJobDoc[];
  onNotify: (msg: { type: 'info' | 'error' | 'success'; text: string }) => void;
  onJobUpdate: (id: string, patch: Partial<PostJobDoc>) => void;
  onQueueControls: (cancel: (jobId: string) => void) => void;
  onNavigateQueue: () => void;
}) {
  const [settingsPlatform, setSettingsPlatform] = useState<PlatformId | null>(null);
  const [connectingPlatform, setConnectingPlatform] = useState<PlatformId | null>(null);
  const [pendingSubmission, setPendingSubmission] = useState<ComposerSubmission | null>(null);

  const [saved] = useState(() => loadAccounts(uid));
  const [positions, setPositions] = useState(workspace.nodePositions);
  const [activePlatforms, setActivePlatforms] = useState<PlatformId[]>(() => [
    ...(Object.keys(saved.social) as PlatformId[]), ...(saved.youtube ? ['youtube' as const] : []),
  ]);
  const [recurringSlots, setRecurringSlots] = useState(workspace.recurringSlots);

  const [remaining, setRemaining] = useState(0);
  const [launched, setLaunched] = useState<{ text: string; platforms: PlatformId[] } | null>(null);
  const isDesktop = useIsDesktop();
  const now = useNow();

  const [social, setSocial] = useState<Partial<Record<PlatformId, SocialSession>>>(saved.social);
  const [channel, setChannel] = useState<Channel | null>(saved.youtube);
  useEffect(() => saveAccounts(uid, { youtube: channel, social }), [uid, channel, social]);
  // Keep renewable accounts (TikTok) fresh, so a long queue does not stop when the day-long token ends.
  const socialNow = useRef(social);
  socialNow.current = social;
  useEffect(() => {
    let busy = false;
    const renew = async () => {
      if (busy) return;
      busy = true;
      try {
        for (const [platform, account] of Object.entries(socialNow.current) as [PlatformId, SocialSession][]) {
          if (!account.renewUntil || account.renewUntil <= Date.now() || account.expires > Date.now() + 30 * 60000) continue;
          const fresh = await renewSocial(account);
          if (fresh) setSocial(prev => prev[platform]?.session === account.session ? { ...prev, [platform]: fresh } : prev);
        }
      } finally { busy = false; }
    };
    void renew();
    const timer = window.setInterval(() => void renew(), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const [connectError, setConnectError] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    prepareGoogle();
    return () => request.current?.abort();
  }, []);
  const connections = useMemo<Partial<Record<PlatformId, PlatformConnectionDoc>>>(() => ({
    ...Object.fromEntries(Object.entries(social).filter(([, s]) => s && s.expires > Date.now()).map(([platform, s]) => [platform, {
      ownerId: uid, platform: platform as PlatformId, status: 'connected', hasCredentials: true,
      accountId: s!.accountId, accountName: s!.accountName, accountAvatar: s!.accountAvatar,
      maskedClientId: '', pages: s!.pages, selectedPageId: s!.selectedPageId, creatorInfo: s!.creatorInfo,
      tokenExpiresAt: new Date(s!.expires).toISOString(), lastError: '',
    } satisfies PlatformConnectionDoc])),
    ...(channel ? { youtube: {
      ownerId: uid, platform: 'youtube', status: 'connected', hasCredentials: true,
      accountId: channel.id, accountName: channel.name, accountAvatar: channel.avatar,
      maskedClientId: '', pages: [], selectedPageId: '', creatorInfo: {},
      tokenExpiresAt: new Date(channel.expires).toISOString(), lastError: '',
    } satisfies PlatformConnectionDoc } : {}),
  }), [channel, social, uid]);

  const queue = useAutoQueue({ uid, social, onJob: onUploaded, onJobUpdate, onNotify });
  useEffect(() => onQueueControls(queue.cancel), [onQueueControls, queue.cancel]);

  const composer = useComposer({
    uid,
    videos,
    setVideos,
    jobs,
    activePlatforms,
    connections,
    recurringSlots,
  });

  const handleConnect = async (platform: PlatformId) => {
    if (platform !== 'youtube') {
      request.current?.abort();
      const controller = request.current = new AbortController();
      setConnectingPlatform(platform);
      setConnectError('');
      try {
        const session = await connectSocial(platform, controller.signal);
        if (controller.signal.aborted) return;
        saveSocial(platform, session);
        setSettingsPlatform(null);
        onNotify({ type: 'success', text: 'เชื่อม ' + session.accountName + ' แล้ว' });
      } catch (err) {
        if (controller.signal.aborted) return;
        setConnectError(err instanceof Error ? err.message : 'เชื่อมไม่สำเร็จ');
        setSettingsPlatform(platform);
      } finally {
        if (!controller.signal.aborted) setConnectingPlatform(null);
      }
      return;
    }
    if (connectingPlatform === 'youtube') return;
    request.current?.abort();
    setChannel(null);
    const others = activePlatforms.filter((p) => p !== 'youtube' && connections[p]);
    setActivePlatforms(others);
    onSaveWorkspace({ activePlatforms: others });
    const controller = request.current = new AbortController();
    setConnectingPlatform(platform);
    setConnectError('');
    try {
      const next = await authorizeChannel(controller.signal);
      if (controller.signal.aborted) return;
      setChannel(next);
      setActivePlatforms([...others, 'youtube']);
      onSaveWorkspace({ activePlatforms: [...others, 'youtube'] });
      setSettingsPlatform(null);
      onNotify({ type: 'success', text: 'เชื่อมช่อง ' + next.name + ' แล้ว' });
    } catch (err) {
      if (controller.signal.aborted) return;
      const text = err instanceof YouTubeError ? err.message : 'เชื่อม YouTube ไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่';
      setConnectError(text);
      setSettingsPlatform('youtube');
    } finally {
      if (!controller.signal.aborted) setConnectingPlatform(null);
    }
  };

  const removeActive = (platform: PlatformId) => setActivePlatforms((prev) => {
    const next = prev.filter((p) => p !== platform);
    onSaveWorkspace({ activePlatforms: next });
    return next;
  });

  const saveSocial = (platform: PlatformId, session?: SocialSession) => {
    setSocial((prev) => ({ ...prev, [platform]: session }));
    if (!session) return removeActive(platform);
    const next = [...activePlatforms.filter((p) => p !== platform), platform];
    setActivePlatforms(next);
    onSaveWorkspace({ activePlatforms: next });
  };

  const disconnect = () => {
    request.current?.abort();
    setChannel(null);
    setConnectingPlatform(null);
    setConnectError('');
    removeActive('youtube');
    setSettingsPlatform(null);
  };
  useEffect(() => {
    if (!channel) return;
    const timer = setTimeout(() => {
      if (!pendingSubmission) {
        disconnect();
        setConnectError('สิทธิ์หมดอายุ กรุณาเชื่อมช่องอีกครั้ง');
        setSettingsPlatform('youtube');
      }
    }, Math.max(0, channel.expires - Date.now()));
    return () => clearTimeout(timer);
  }, [channel, pendingSubmission]);

  const badge = remaining || composer.selected.length || queue.waiting;
  useEffect(() => {
    document.title = badge ? '(' + badge + ') zautoport' : 'zautoport';
    return () => { document.title = 'zautoport'; };
  }, [badge]);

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
      void handleConnect(platform);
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
      const ready = PLATFORM_ORDER.find((p) => connections[p]);
      if (ready) handleTogglePlatform(ready);
      else void handleConnect('youtube');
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
    onOpenSettings: (p: PlatformId) => { setConnectError(''); setSettingsPlatform(p); },
    onSelectFacebookPage: (pageId: string) =>
      setSocial((prev) => prev.facebook ? { ...prev, facebook: { ...prev.facebook, selectedPageId: pageId } } : prev),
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
      onRefreshTikTokCreatorInfo={() => setSettingsPlatform('tiktok')}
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

      {settingsPlatform && (
        <PlatformSettingsDrawer
          platform={settingsPlatform}
          connection={connections[settingsPlatform]}
          error={connectError}
          busy={!!connectingPlatform}
          onClose={() => { setSettingsPlatform(null); setConnectError(''); }}
          onConnect={handleConnect}
          onDisconnect={disconnect}
          session={social[settingsPlatform]} onRemoveSocial={() => saveSocial(settingsPlatform, undefined)}
          caption={composer.globalContent.caption}
          video={composer.selected[0]}
        />
      )}

      {/* Pre-Publish Confirmation Summary Modal */}
      {pendingSubmission && <PublishConfirmModal
        channel={channel}
        social={social}
        targets={activePlatforms.filter((p) => connections[p])}
        onRemaining={setRemaining}
        onUploaded={onUploaded}
        onEnqueue={queue.enqueue}
        onSent={composer.clearSent}
        onReconnect={() => { setPendingSubmission(null); disconnect(); setSettingsPlatform("youtube"); }}
        submission={pendingSubmission}
        uid={uid}
        onClose={() => setPendingSubmission(null)}
        onSuccess={(msg) => {
          setPendingSubmission(null);
          composer.resetAfterPublish();
          setLaunched({ text: msg, platforms: activePlatforms });
        }}
      />}
    </Sky>
  );
}
