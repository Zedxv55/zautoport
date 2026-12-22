import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  NodeChangeset,
  ReactFlow,
  SelectionMode,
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
  platformOf,
  type NodePosition,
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
import { serverJobDoc, useServerQueue } from '../hooks/useServerQueue';
import { cancelServerJob, forgetServerAccount } from '../lib/serverQueue';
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
  const [settingsPlatform, setSettingsPlatform] = useState<string | null>(null);
  const [connectingPlatform, setConnectingPlatform] = useState<string | null>(null);
  const [pendingSubmission, setPendingSubmission] = useState<ComposerSubmission | null>(null);

  const [saved] = useState(() => loadAccounts(uid));
  const [positions, setPositions] = useState<Record<string, NodePosition>>({ ...workspace.nodePositions, ...saved.layout.positions });
  // Copies of platform cards ('youtube#2'). Each copy holds its own account.
  const [extras, setExtras] = useState<string[]>(saved.layout.extras);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activePlatforms, setActivePlatforms] = useState<string[]>(() => [
    ...Object.keys(saved.social), ...Object.keys(saved.channels),
  ]);
  const [recurringSlots, setRecurringSlots] = useState(workspace.recurringSlots);

  const [remaining, setRemaining] = useState(0);
  const [launched, setLaunched] = useState<{ text: string; platforms: PlatformId[] } | null>(null);
  const isDesktop = useIsDesktop();
  const now = useNow();

  const [social, setSocial] = useState<Record<string, SocialSession>>(saved.social);
  const [channels, setChannels] = useState<Record<string, Channel>>(saved.channels);
  // Writing to storage on every pixel of a drag is wasteful: wait for a short pause, and save at once if the page is leaving.
  const toSave = useRef({ channels, social, extras, positions });
  toSave.current = { channels, social, extras, positions };
  useEffect(() => {
    const write = () => {
      const v = toSave.current;
      saveAccounts(uid, { channels: v.channels, social: v.social, layout: { extras: v.extras, positions: v.positions } });
    };
    const timer = window.setTimeout(write, 400);
    const leave = () => { if (document.visibilityState === 'hidden') write(); };
    document.addEventListener('visibilitychange', leave);
    window.addEventListener('pagehide', write);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', leave);
      window.removeEventListener('pagehide', write);
    };
  }, [uid, channels, social, extras, positions]);
  // Keep renewable accounts (TikTok) fresh, so a long queue does not stop when the day-long token ends.
  const socialNow = useRef(social);
  socialNow.current = social;
  useEffect(() => {
    let busy = false;
    const renew = async () => {
      if (busy) return;
      busy = true;
      try {
        for (const [platform, account] of Object.entries(socialNow.current)) {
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
  const connections = useMemo<Record<string, PlatformConnectionDoc>>(() => ({
    ...Object.fromEntries(Object.entries(social).filter(([, s]) => s && s.expires > Date.now()).map(([key, s]) => [key, {
      ownerId: uid, platform: platformOf(key), status: 'connected', hasCredentials: true,
      accountId: s!.accountId, accountName: s!.accountName, accountAvatar: s!.accountAvatar,
      maskedClientId: '', pages: s!.pages, selectedPageId: s!.selectedPageId, creatorInfo: s!.creatorInfo,
      tokenExpiresAt: new Date(s!.expires).toISOString(), lastError: '',
    } satisfies PlatformConnectionDoc])),
    ...Object.fromEntries(Object.entries(channels).map(([key, channel]) => [key, {
      ownerId: uid, platform: 'youtube', status: 'connected', hasCredentials: true,
      accountId: channel.id, accountName: channel.name, accountAvatar: channel.avatar,
      maskedClientId: '', pages: [], selectedPageId: '', creatorInfo: {},
      tokenExpiresAt: new Date(channel.expires).toISOString(), lastError: '',
    } satisfies PlatformConnectionDoc])),
  }), [channels, social, uid]);

  const nodeKeys = useMemo(() => [...PLATFORM_ORDER as string[], ...extras], [extras]);
  // The composer thinks per platform: a platform is on when any of its cards is on.
  const activeKinds = useMemo(
    () => PLATFORM_ORDER.filter(p => activePlatforms.some(k => platformOf(k) === p)),
    [activePlatforms],
  );
  const kindConnections = useMemo(() => {
    const out: Partial<Record<PlatformId, PlatformConnectionDoc>> = {};
    for (const p of PLATFORM_ORDER) {
      const keys = nodeKeys.filter(k => platformOf(k) === p);
      const pick = keys.find(k => activePlatforms.includes(k) && connections[k]) ?? keys.find(k => connections[k]);
      if (pick) out[p] = connections[pick];
    }
    return out;
  }, [nodeKeys, activePlatforms, connections]);

  const queue = useAutoQueue({ uid, social, onJob: onUploaded, onJobUpdate, onNotify });
  const jobsNow = useRef(jobs);
  jobsNow.current = jobs;
  const serverQueue = useServerQueue(uid, onUploaded, onJobUpdate);
  useEffect(() => onQueueControls((jobId: string) => {
    if (!jobId.startsWith('s-')) return queue.cancel(jobId);
    // Show it cancelled at once, and put it back if the server says no.
    const before = jobsNow.current.find(j => j.id === jobId);
    onJobUpdate(jobId, { status: 'cancelled', errorMessage: '' });
    void cancelServerJob(jobId.slice(2)).catch((e) => {
      if (before) onJobUpdate(jobId, { status: before.status, errorMessage: before.errorMessage });
      onNotify({ type: 'error', text: (e as Error).message });
    });
  }), [onQueueControls, queue.cancel, onJobUpdate, onNotify]);

  const composer = useComposer({
    uid,
    videos,
    setVideos,
    jobs,
    activePlatforms: activeKinds,
    connections: kindConnections,
    recurringSlots,
  });

  const handleConnect = async (key: string) => {
    const platform = platformOf(key);
    if (platform !== 'youtube') {
      request.current?.abort();
      const controller = request.current = new AbortController();
      setConnectingPlatform(key);
      setConnectError('');
      try {
        const session = await connectSocial(platform, controller.signal);
        if (controller.signal.aborted) return;
        saveSocial(key, session);
        setSettingsPlatform(null);
        onNotify({ type: 'success', text: 'เชื่อม ' + session.accountName + ' แล้ว' });
      } catch (err) {
        if (controller.signal.aborted) return;
        setConnectError(err instanceof Error ? err.message : 'เชื่อมไม่สำเร็จ');
        setSettingsPlatform(key);
      } finally {
        if (!controller.signal.aborted) setConnectingPlatform(null);
      }
      return;
    }
    if (connectingPlatform && platformOf(connectingPlatform) === 'youtube') return;
    request.current?.abort();
    setChannels(prev => Object.fromEntries(Object.entries(prev).filter(([k]) => k !== key)));
    const others = activePlatforms.filter((k) => k !== key && connections[k]);
    setActivePlatforms(others);
    onSaveWorkspace({ activePlatforms: others });
    const controller = request.current = new AbortController();
    setConnectingPlatform(key);
    setConnectError('');
    try {
      const next = await authorizeChannel(controller.signal);
      if (controller.signal.aborted) return;
      setChannels(prev => ({ ...prev, [key]: next }));
      setActivePlatforms([...others, key]);
      onSaveWorkspace({ activePlatforms: [...others, key] });
      setSettingsPlatform(null);
      onNotify({ type: 'success', text: 'เชื่อมช่อง ' + next.name + ' แล้ว' });
    } catch (err) {
      if (controller.signal.aborted) return;
      const text = err instanceof YouTubeError ? err.message : 'เชื่อม YouTube ไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่';
      setConnectError(text);
      setSettingsPlatform(key);
    } finally {
      if (!controller.signal.aborted) setConnectingPlatform(null);
    }
  };

  const removeActive = (key: string) => setActivePlatforms((prev) => {
    const next = prev.filter((p) => p !== key);
    onSaveWorkspace({ activePlatforms: next });
    return next;
  });

  const saveSocial = (key: string, session?: SocialSession) => {
    setSocial((prev) => session ? { ...prev, [key]: session } : Object.fromEntries(Object.entries(prev).filter(([k]) => k !== key)));
    if (!session) {
      if (serverQueue.enabled) void forgetServerAccount(key);
      return removeActive(key);
    }
    const next = [...activePlatforms.filter((p) => p !== key), key];
    setActivePlatforms(next);
    onSaveWorkspace({ activePlatforms: next });
  };

  const disconnect = (key = 'youtube') => {
    request.current?.abort();
    setChannels(prev => Object.fromEntries(Object.entries(prev).filter(([k]) => k !== key)));
    setConnectingPlatform(null);
    setConnectError('');
    removeActive(key);
    setSettingsPlatform(null);
  };
  useEffect(() => {
    const timers = Object.entries(channels).map(([key, channel]) => setTimeout(() => {
      if (!pendingSubmission) {
        disconnect(key);
        setConnectError('สิทธิ์หมดอายุ กรุณาเชื่อมช่องอีกครั้ง');
        setSettingsPlatform(key);
      }
    }, Math.max(0, channel.expires - Date.now())));
    return () => timers.forEach(clearTimeout);
  }, [channels, pendingSubmission]);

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

  const handleTogglePlatform = (key: string) => {
    const conn = connections[key];
    if (conn?.status !== 'connected') {
      void handleConnect(key);
      return;
    }
    const next = activePlatforms.includes(key)
      ? activePlatforms.filter((p) => p !== key)
      : [...activePlatforms, key];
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
      const ready = nodeKeys.find((k) => connections[k]);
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

  const offsetFrom = (key: string, step: number): NodePosition => {
    const base = positions[key] || positions[platformOf(key)] || { x: 0, y: 0 };
    return { x: base.x + 40 * step, y: base.y + 60 * step };
  };

  /** Makes a new card of the same platform. It starts without an account. */
  const duplicateNodes = (keys: string[], step = 1) => {
    const taken = new Set(extras);
    const made: string[] = [];
    const newPositions: Record<string, NodePosition> = {};
    keys.forEach((key) => {
      const platform = platformOf(key);
      let n = 2;
      while (taken.has(platform + '#' + n)) n += 1;
      const next = platform + '#' + n;
      taken.add(next);
      made.push(next);
      newPositions[next] = offsetFrom(key, step);
    });
    if (!made.length) return;
    setExtras(prev => [...prev, ...made]);
    setPositions(prev => ({ ...prev, ...newPositions }));
    setSelectedIds(made);
  };

  const removeNodes = (keys: string[]) => {
    const gone = keys.filter(k => extras.includes(k));
    if (!gone.length) return;
    setExtras(prev => prev.filter(k => !gone.includes(k)));
    setPositions(prev => Object.fromEntries(Object.entries(prev).filter(([k]) => !gone.includes(k))));
    setSocial(prev => Object.fromEntries(Object.entries(prev).filter(([k]) => !gone.includes(k))));
    setChannels(prev => Object.fromEntries(Object.entries(prev).filter(([k]) => !gone.includes(k))));
    setActivePlatforms(prev => {
      const next = prev.filter(k => !gone.includes(k));
      onSaveWorkspace({ activePlatforms: next });
      return next;
    });
    setSelectedIds(prev => prev.filter(k => !gone.includes(k)));
    setSettingsPlatform(prev => prev && gone.includes(prev) ? null : prev);
  };

  // Ctrl+C / Ctrl+V on the canvas copy the selected platform cards (not while typing).
  const copied = useRef<string[]>([]);
  const pastes = useRef(0);
  const selectedNow = useRef<string[]>([]);
  selectedNow.current = selectedIds;
  const duplicateRef = useRef(duplicateNodes);
  duplicateRef.current = duplicateNodes;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.closest('input, textarea, select, [contenteditable="true"]') || window.getSelection()?.toString())) return;
      const key = e.key.toLowerCase();
      if (key === 'c') {
        const cards = selectedNow.current.filter(k => k !== 'video');
        if (cards.length) { copied.current = cards; pastes.current = 0; }
      } else if (key === 'v') {
        if (copied.current.length) { e.preventDefault(); pastes.current += 1; duplicateRef.current(copied.current, pastes.current); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The cards get handlers that never change, so a card only redraws when its own data changes.
  // The handlers read the newest functions through this ref.
  const act = useRef({ connect: handleConnect, toggle: handleTogglePlatform, duplicate: duplicateNodes, remove: removeNodes });
  act.current = { connect: handleConnect, toggle: handleTogglePlatform, duplicate: duplicateNodes, remove: removeNodes };
  const stable = useMemo(() => ({
    onConnect: (k: string) => { void act.current.connect(k); },
    onToggle: (k: string) => act.current.toggle(k),
    onOpenSettings: (k: string) => { setConnectError(''); setSettingsPlatform(k); },
    onDuplicate: (k: string) => act.current.duplicate([k]),
    onRemoveNode: (k: string) => act.current.remove([k]),
  }), []);
  const pageSelectors = useMemo(() => Object.fromEntries(nodeKeys.map((key) => [key, (pageId: string) =>
    setSocial((prev) => prev[key] ? { ...prev, [key]: { ...prev[key], selectedPageId: pageId } } : prev)])), [nodeKeys]);

  const platformProps = (key: string) => ({
    platform: platformOf(key),
    nodeKey: key,
    connection: connections[key],
    connecting: connectingPlatform === key,
    active: activePlatforms.includes(key),
    ...stable,
    onSelectFacebookPage: pageSelectors[key],
  });

  const platformData = useMemo(() => Object.fromEntries(nodeKeys.map((key) => [key, {
    ...platformProps(key),
    side: platformOf(key) === 'facebook' || platformOf(key) === 'instagram' ? 'left' as const : 'right' as const,
  }])), [nodeKeys, connections, activePlatforms, connectingPlatform, pageSelectors, stable]);
  // Card nodes are rebuilt only when something about a card changes. The clip node changes on every keystroke, so it is built apart.
  const platformNodes = useMemo(() => nodeKeys.map(
    (key): PlatformFlowNode => ({
      id: key,
      type: 'platformNode',
      width: 270,
      initialHeight: 200,
      position: positions[key] || offsetFrom(key, 1),
      deletable: extras.includes(key),
      selected: selectedIds.includes(key),
      data: platformData[key],
    }),
  ), [nodeKeys, positions, extras, selectedIds, platformData]);
  const flowNodes: AnyFlowNode[] = [
    {
      id: 'video',
      type: 'videoNode',
      width: 470,
      initialHeight: 420,
      position: positions.video,
      deletable: false,
      selected: selectedIds.includes('video'),
      data: { c: composer, onTogglePlatform: handleTogglePlatform, onLaunch: handleLaunch },
    },
    ...platformNodes,
  ];

  const handleRemoveEdge = useCallback(
    (edgeId: string) => {
      const plat = edgeId.replace('edge-', '');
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
      const sideHandle = ['facebook', 'instagram'].includes(platformOf(plat)) ? 'source-left' : 'source-right';
      const visuals = edgeStateByPlatform[platformOf(plat)] || { color: '#FFFFFF', speed: 6 };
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
      const chosen = updated.filter((n) => n.selected).map((n) => n.id);
      setSelectedIds((prev) => prev.length === chosen.length && prev.every((id, i) => id === chosen[i]) ? prev : chosen);
      removeNodes(flowNodes.filter((n) => !updated.some((u) => u.id === n.id)).map((n) => n.id));
      for (const n of updated) {
        const key = n.id;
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
      const target = connection.target;
      if (!nodeKeys.includes(target)) return;
      if (connections[target]?.status !== 'connected') {
        onNotify({
          type: 'error',
          text: `เชื่อมต่อบัญชี ${PLATFORM_LABELS[platformOf(target)]} ก่อน จึงจะลากเส้นเชื่อมได้`,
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
    [connections, nodeKeys, onNotify, onSaveWorkspace],
  );

  const handleEdgesDelete = useCallback(
    (deleted: Edge[]) => {
      const removedPlatforms = new Set(deleted.map((e) => e.target));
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
      onRefreshTikTokCreatorInfo={() => setSettingsPlatform(nodeKeys.find((k) => platformOf(k) === 'tiktok' && activePlatforms.includes(k)) || 'tiktok')}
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
                connections[conn.target]?.status === 'connected'
              }
              selectionOnDrag
              panOnDrag={[1, 2]}
              panActivationKeyCode="Space"
              selectionMode={SelectionMode.Partial}
              multiSelectionKeyCode={['Shift', 'Control', 'Meta']}
              deleteKeyCode={['Delete', 'Backspace']}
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
              {nodeKeys.map((p) => (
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
          platform={platformOf(settingsPlatform)}
          nodeKey={settingsPlatform}
          connection={connections[settingsPlatform]}
          error={connectError}
          busy={!!connectingPlatform}
          onClose={() => { setSettingsPlatform(null); setConnectError(''); }}
          onConnect={handleConnect}
          onDisconnect={() => disconnect(settingsPlatform)}
          session={social[settingsPlatform]} onRemoveSocial={() => saveSocial(settingsPlatform, undefined)}
          caption={composer.globalContent.caption}
          video={composer.selected[0]}
        />
      )}

      {/* Pre-Publish Confirmation Summary Modal */}
      {pendingSubmission && <PublishConfirmModal
        channels={channels}
        social={social}
        serverQueue={serverQueue.enabled}
        onServerJob={(j) => { onUploaded(serverJobDoc(uid, j)); serverQueue.watch(); }}
        targets={activePlatforms.filter((p) => connections[p])}
        onRemaining={setRemaining}
        onUploaded={onUploaded}
        onEnqueue={queue.enqueue}
        onSent={composer.clearSent}
        onReconnect={() => { setPendingSubmission(null); const key = activePlatforms.find((k) => platformOf(k) === 'youtube') || 'youtube'; disconnect(key); setSettingsPlatform(key); }}
        submission={pendingSubmission}
        uid={uid}
        onClose={() => setPendingSubmission(null)}
        onSuccess={(msg) => {
          setPendingSubmission(null);
          composer.resetAfterPublish();
          setLaunched({ text: msg, platforms: [...new Set(activePlatforms.map(platformOf))] });
        }}
      />}
    </Sky>
  );
}
