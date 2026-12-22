import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useZbackup } from './useZbackup';
import { deleteDraft, listDrafts, putDraft, putDraftOrder } from '../lib/autoQueue';
import type {
  IntervalUnit,
  PerVideoPlatformContent,
  PlatformConnectionDoc,
  PlatformId,
  PlatformOptions,
  PostJobDoc,
  ScheduleMode,
  VideoAssetDoc,
  WorkspaceDoc,
} from '../types/autoport';
import {
  bangkokLocalToUtcIso,
  computeScheduledTimes,
  getBangkokNowDateAndTime,
} from '../utils/scheduling';

export type StepId = 'clip' | 'caption' | 'time' | 'options';

export interface ComposerSubmission {
  videos: VideoAssetDoc[];
  useSameCaption: boolean;
  globalContent: PerVideoPlatformContent;
  perVideoPlatformContent: Record<string, Partial<Record<PlatformId, PerVideoPlatformContent>>>;
  platformOptions: PlatformOptions;
  scheduleMode: ScheduleMode;
  scheduledDate: string;
  scheduledTime: string;
  staggerInterval: number;
  staggerUnit: IntervalUnit;
  recurringSlots: WorkspaceDoc['recurringSlots'];
}

const ALLOWED_MIME = ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-msvideo'];
const MAX_BYTES = 4 * 1024 * 1024 * 1024;
const EMPTY_CONTENT: PerVideoPlatformContent = { caption: '', hashtags: '', youtubeTitle: '' };

function readVideoFileMetadata(
  file: File,
): Promise<{ durationSec: number; width: number; height: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const vid = document.createElement('video');
    vid.preload = 'metadata';
    vid.onloadedmetadata = () => {
      const durationSec = Number.isFinite(vid.duration) ? vid.duration : 0;
      const meta = { durationSec, width: vid.videoWidth || 0, height: vid.videoHeight || 0 };
      URL.revokeObjectURL(url);
      resolve(meta);
    };
    vid.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ durationSec: 0, width: 0, height: 0 });
    };
    vid.src = url;
  });
}

export function useComposer({
  uid,
  videos,
  setVideos,
  jobs,
  activePlatforms,
  connections,
  recurringSlots,
}: {
  uid: string;
  videos: VideoAssetDoc[];
  setVideos: React.Dispatch<React.SetStateAction<VideoAssetDoc[]>>;
  jobs: PostJobDoc[];
  activePlatforms: PlatformId[];
  connections: Partial<Record<PlatformId, PlatformConnectionDoc>>;
  recurringSlots: WorkspaceDoc['recurringSlots'];
}) {
  const [step, setStep] = useState<StepId>('clip');
  const [mode, setModeState] = useState<'single' | 'batch'>('single');
  // คลิปที่จะโพสต์รอบนี้ตามลำดับ แยกจากคลังคลิปทั้งหมด จึงไม่หยิบคลิปเก่าไปโพสต์ผิดตัว
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [uploadError, setUploadError] = useState('');

  const [useSameCaption, setUseSameCaption] = useState(true);
  // Text survives a refresh. Clips cannot: the browser forgets chosen files.
  const draftKey = 'zautoport:draft:' + uid;
  const [globalContent, setGlobalContent] = useState<PerVideoPlatformContent>(() => {
    try { return { ...EMPTY_CONTENT, ...JSON.parse(localStorage.getItem(draftKey) || '{}') }; }
    catch { return EMPTY_CONTENT; }
  });
  // Save the text after a short pause in typing (and at once when the page is leaving), not on every key.
  const draftNow = useRef(globalContent);
  draftNow.current = globalContent;
  useEffect(() => {
    const write = () => {
      try { localStorage.setItem(draftKey, JSON.stringify(draftNow.current)); } catch { /* storage full or blocked */ }
    };
    const timer = window.setTimeout(write, 500);
    const leave = () => { if (document.visibilityState === 'hidden') write(); };
    document.addEventListener('visibilitychange', leave);
    window.addEventListener('pagehide', write);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', leave);
      window.removeEventListener('pagehide', write);
    };
  }, [draftKey, globalContent]);
  const [perContent, setPerContent] = useState<ComposerSubmission['perVideoPlatformContent']>({});

  // TikTok: ห้ามมีค่าเริ่มต้นของความเป็นส่วนตัว
  const [options, setOptions] = useState<PlatformOptions>({
    youtubePrivacy: 'private',
    youtubeMadeForKids: false,
    tiktokPrivacyLevel: '',
    tiktokAllowComment: true,
    tiktokAllowDuet: true,
    tiktokAllowStitch: true,
    tiktokCommercialContent: false,
    tiktokBrandOrganic: false,
    tiktokBrandedContent: false,
    tiktokTermsAccepted: false,
  });

  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>('now');
  const [nextHour] = useState(() => getBangkokNowDateAndTime(new Date(Date.now() + 3600000)));
  const [scheduledDate, setScheduledDate] = useState(nextHour.date);
  const [scheduledTime, setScheduledTime] = useState(`${nextHour.time.slice(0, 2)}:00`);
  const [staggerInterval, setStaggerInterval] = useState(60);
  const [staggerUnit, setStaggerUnit] = useState<IntervalUnit>('minutes');

  const videosRef = useRef(videos);
  videosRef.current = videos;
  const localUrls = useRef(new Set<string>());
  const lifetime = useRef(new AbortController());
  useEffect(() => {
    const urls = localUrls.current;
    const controller = lifetime.current = new AbortController();
    return () => {
      controller.abort();
      urls.forEach(url => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  const selected = useMemo(
    () =>
      selectedIds
        .map((id) => videos.find((v) => v.id === id))
        .filter((v): v is VideoAssetDoc => Boolean(v)),
    [selectedIds, videos],
  );

  const setMode = (next: 'single' | 'batch') => {
    setModeState(next);
    if (next === 'single') setSelectedIds((ids) => ids.slice(0, 1));
  };

  const toggleSelect = (id: string) =>
    setSelectedIds((ids) =>
      ids.includes(id) ? ids.filter((x) => x !== id) : mode === 'single' ? [id] : [...ids, id],
    );

  const moveSelected = (id: string, delta: -1 | 1) =>
    setSelectedIds((ids) => {
      const from = ids.indexOf(id);
      const to = from + delta;
      if (from < 0 || to < 0 || to >= ids.length) return ids;
      const next = [...ids];
      [next[from], next[to]] = [next[to], next[from]];
      return next;
    });

  const uploadFiles = async (fileList: FileList | File[] | null, importing?: { batch: boolean; signal: AbortSignal }) => {
    if (!fileList || fileList.length === 0) return;
    if (!importing) setUploadError('');
    const all = Array.from(fileList);
    // วางหลายไฟล์พร้อมกัน = เข้าโหมดหมู่ให้เอง
    const batch = mode === 'batch' || all.length > 1 || Boolean(importing?.batch);
    if (batch) setModeState('batch');
    const baseOrder = videosRef.current.reduce((m, v) => Math.max(m, v.sortOrder + 1), 0);

    for (let i = 0; i < all.length; i += 1) {
      const file = all[i];
      if (importing && (!ALLOWED_MIME.includes(file.type) || !file.size || file.size > MAX_BYTES)) {
        throw new Error('ใช้คลิป MP4, MOV, WebM หรือ AVI ขนาดไม่เกิน 4 GB');
      }
      if (!ALLOWED_MIME.includes(file.type)) {
        setUploadError(`ใช้ไฟล์ ${file.name} ไม่ได้ รองรับเฉพาะ MP4, MOV, WebM และ AVI`);
        continue;
      }
      if (!file.size || file.size > MAX_BYTES) {
        setUploadError(`ไฟล์ ${file.name} ต้องไม่ว่างและมีขนาดไม่เกิน 4 GB`);
        continue;
      }
      const videoId = `vid_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const meta = await readVideoFileMetadata(file);
      if (lifetime.current.signal.aborted) return;
      importing?.signal.throwIfAborted();
      const previewUrl = URL.createObjectURL(file);
      localUrls.current.add(previewUrl);
      const entry: VideoAssetDoc = {
        id: videoId, ownerId: uid, fileName: file.name, file, previewUrl,
        storagePath: '', sizeBytes: file.size, mimeType: file.type as VideoAssetDoc['mimeType'],
        ...meta, sortOrder: baseOrder + i, status: 'ready', uploadProgress: 100,
      };
      setVideos(prev => [...prev, entry]);
      setSelectedIds(ids => batch ? [...ids, videoId] : [videoId]);
    }
  };

  // Selected clips are also kept in this browser's storage so a refresh does not lose them.
  const [draftsReady, setDraftsReady] = useState(false);
  // Ask the browser not to clear stored clips when the disk gets tight.
  useEffect(() => { void navigator.storage?.persist?.().catch(() => {}); }, []);
  const stored = useRef(new Set<string>());
  useEffect(() => {
    let dead = false;
    void listDrafts(uid).then(drafts => {
      if (dead) return;
      const entries = drafts.filter(d => !videosRef.current.some(v => v.id === d.id)).map((d, i): VideoAssetDoc => {
        const previewUrl = URL.createObjectURL(d.file);
        localUrls.current.add(previewUrl);
        stored.current.add(d.id);
        return {
          id: d.id, ownerId: uid, fileName: d.fileName, file: d.file, previewUrl, storagePath: '',
          sizeBytes: d.sizeBytes, mimeType: d.mimeType as VideoAssetDoc['mimeType'], durationSec: d.durationSec,
          width: d.width, height: d.height, sortOrder: i, status: 'ready', uploadProgress: 100,
        };
      });
      if (entries.length) {
        setVideos(prev => [...prev, ...entries]);
        setSelectedIds(ids => [...ids, ...entries.map(e => e.id)]);
        if (entries.length > 1) setModeState('batch');
      }
      setDraftsReady(true);
    });
    return () => { dead = true; };
  }, [uid, setVideos]);
  useEffect(() => {
    if (!draftsReady) return;
    const want = new Map(selected.map(v => [v.id, v]));
    for (const v of want.values()) {
      if (stored.current.has(v.id) || !v.file) continue;
      stored.current.add(v.id);
      putDraft({
        id: v.id, uid, file: v.file, fileName: v.fileName, mimeType: v.mimeType, sizeBytes: v.sizeBytes,
        durationSec: v.durationSec, width: v.width, height: v.height,
      }).catch(() => {
        stored.current.delete(v.id);
        setUploadError('เก็บสำเนา ' + v.fileName + ' ในเครื่องไม่ได้ (พื้นที่อาจเต็ม) ถ้ารีหรือปิดเว็บ คลิปนี้จะหาย');
      });
    }
    for (const id of [...stored.current]) {
      if (want.has(id)) continue;
      stored.current.delete(id);
      void deleteDraft(id).catch(() => {});
    }
    void putDraftOrder(uid, selected.map(v => v.id)).catch(() => {});
  }, [draftsReady, selected, uid]);

  const zbackup = useZbackup(uid, async (file, batch, signal) => {
    setStep('clip');
    await uploadFiles([file], { batch, signal });
  }, setUploadError);

  const removeVideo = async (video: VideoAssetDoc) => {
    setUploadError('');
    if (video.previewUrl && localUrls.current.delete(video.previewUrl)) {
      URL.revokeObjectURL(video.previewUrl);
    }
    setSelectedIds(ids => ids.filter(id => id !== video.id));
    setVideos(prev => prev.filter(v => v.id !== video.id));
  };

  const getContent = (vidId: string, plat: PlatformId): PerVideoPlatformContent =>
    (!useSameCaption && perContent[vidId]?.[plat]) || globalContent;

  const updateContent = (
    vidId: string,
    plat: PlatformId,
    patch: Partial<PerVideoPlatformContent>,
  ) =>
    setPerContent((prev) => ({
      ...prev,
      [vidId]: { ...prev[vidId], [plat]: { ...(prev[vidId]?.[plat] || globalContent), ...patch } },
    }));

  const patchOptions = useCallback(
    (patch: Partial<PlatformOptions>) => setOptions((o) => ({ ...o, ...patch })),
    [],
  );

  const isUploading = Boolean(zbackup.status) || selected.some((v) => (v.uploadProgress ?? 100) < 100);

  const plan = useMemo(() => {
    try {
      const times = computeScheduledTimes(Math.max(1, selected.length), {
        mode: scheduleMode,
        scheduledDate,
        scheduledTime,
        staggerInterval,
        staggerUnit,
        recurringSlots,
      });
      return { times, error: '' };
    } catch (err) {
      return {
        times: [] as string[],
        error: err instanceof Error ? err.message : 'เวลาไม่ถูกต้อง',
      };
    }
  }, [
    selected.length,
    scheduleMode,
    scheduledDate,
    scheduledTime,
    staggerInterval,
    staggerUnit,
    recurringSlots,
  ]);

  const isPast = (() => {
    if (scheduleMode !== 'scheduled' && scheduleMode !== 'staggered') return false;
    try {
      const at = new Date(bangkokLocalToUtcIso(scheduledDate, scheduledTime)).getTime();
      return at < Date.now() - 60000;
    } catch {
      return false;
    }
  })();

  const needsPublicSchedule = activePlatforms.includes('youtube') &&
    scheduleMode !== 'now' && options.youtubePrivacy !== 'public';
  const missingTitle =
    activePlatforms.includes('youtube') &&
    (selected.length ? selected.map((v) => v.id) : ['']).some(
      (id) => !getContent(id, 'youtube').youtubeTitle.trim(),
    );
  const missingTikTok =
    activePlatforms.includes('tiktok') &&
    (!options.tiktokPrivacyLevel ||
      !options.tiktokTermsAccepted ||
      Boolean(
        options.tiktokCommercialContent &&
          !options.tiktokBrandOrganic &&
          !options.tiktokBrandedContent,
      ));

  /** สิ่งที่ผู้ใช้ต้องทำต่อ ถ้า null แปลว่าพร้อมโพสต์ */
  const next: { step: StepId | 'platform'; text: string } | null =
    zbackup.status ? { step: 'clip', text: 'กำลังรับคลิปจาก Zbackup' } : selected.length === 0
      ? { step: 'clip', text: 'ใส่คลิปก่อน' }
      : isUploading
        ? { step: 'clip', text: 'กำลังอัปโหลดคลิป' }
        : activePlatforms.length === 0
          ? { step: 'platform', text: Object.keys(connections).length ? 'เลือกปลายทาง' : 'เชื่อมบัญชีปลายทาง' }
          : missingTitle
            ? { step: 'caption', text: 'ใส่ชื่อคลิป YouTube' }
            : plan.error || isPast
              ? { step: 'time', text: isPast ? 'เวลานี้ผ่านไปแล้ว' : 'ตั้งเวลาโพสต์' }
              : needsPublicSchedule ? { step: 'options', text: 'ตั้งค่าเผยแพร่ตามเวลา' }
              : missingTikTok
                ? { step: 'options', text: 'ตั้งค่า TikTok ให้ครบ' }
                : null;

  const buildSubmission = (): ComposerSubmission => {
    const fb = connections.facebook;
    const tk = connections.tiktok?.creatorInfo;
    return {
      videos: selected,
      useSameCaption,
      globalContent,
      perVideoPlatformContent: perContent,
      platformOptions: {
        ...options,
        facebookPageId: fb?.selectedPageId || '',
        facebookPageName: fb?.pages?.find((p) => p.id === fb.selectedPageId)?.name || '',
        tiktokAllowComment: tk?.commentDisabled ? false : options.tiktokAllowComment,
        tiktokAllowDuet: tk?.duetDisabled ? false : options.tiktokAllowDuet,
        tiktokAllowStitch: tk?.stitchDisabled ? false : options.tiktokAllowStitch,
      },
      scheduleMode,
      scheduledDate,
      scheduledTime,
      staggerInterval,
      staggerUnit,
      recurringSlots,
    };
  };

  const resetAfterPublish = () => {
    setSelectedIds([]);
    patchOptions({ youtubePrivacy: 'private', youtubeMadeForKids: false });
    setScheduleMode('now');
    setGlobalContent(EMPTY_CONTENT);
    setPerContent({});
    setStep('clip');
  };

  return {
    step,
    setStep,
    mode,
    setMode,
    videos,
    selected,
    selectedIds,
    toggleSelect,
    moveSelected,
    zbackup,
    uploadFiles,
    uploadError,
    removeVideo,
    isUploading,
    useSameCaption,
    setUseSameCaption,
    globalContent,
    setGlobalContent,
    getContent,
    updateContent,
    options,
    patchOptions,
    activePlatforms,
    connections,
    recurringSlots,
    scheduleMode,
    setScheduleMode,
    scheduledDate,
    setScheduledDate,
    scheduledTime,
    setScheduledTime,
    staggerInterval,
    setStaggerInterval,
    staggerUnit,
    setStaggerUnit,
    plan,
    isPast,
    missingTitle,
    missingTikTok,
    next,
    buildSubmission,
    clearSent: (ids: string[]) => setSelectedIds(prev => prev.filter(id => !ids.includes(id))),
    resetAfterPublish,
  };
}

export type Composer = ReturnType<typeof useComposer>;
