import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
  type UploadTask,
} from 'firebase/storage';
import { useZbackup } from './useZbackup';
import { db, storage } from '../lib/firebase';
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
  const [globalContent, setGlobalContent] = useState<PerVideoPlatformContent>(EMPTY_CONTENT);
  const [perContent, setPerContent] = useState<ComposerSubmission['perVideoPlatformContent']>({});

  // TikTok: ห้ามมีค่าเริ่มต้นของความเป็นส่วนตัว
  const [options, setOptions] = useState<PlatformOptions>({
    youtubePrivacy: 'public',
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
  const tasksRef = useRef(new Map<string, UploadTask>());

  useEffect(() => {
    const tasks = tasksRef.current;
    return () => tasks.forEach((t) => t.cancel());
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
      if (file.size > MAX_BYTES) {
        setUploadError(`ไฟล์ ${file.name} ใหญ่เกิน 4 GB`);
        continue;
      }
      const videoId = `vid_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storagePath = `users/${uid}/videos/${videoId}/${safeName}`;
      const meta = await readVideoFileMetadata(file);
      importing?.signal.throwIfAborted();
      const entry: VideoAssetDoc = {
        id: videoId,
        ownerId: uid,
        fileName: file.name,
        storagePath,
        mimeType: file.type as VideoAssetDoc['mimeType'],
        sizeBytes: file.size,
        ...meta,
        sortOrder: Math.min(1000, baseOrder + i),
        status: 'ready',
        previewUrl: URL.createObjectURL(file),
        uploadProgress: 0,
      };
      setVideos((prev) => [...prev, entry]);
      setSelectedIds((ids) => (batch ? [...ids, videoId] : [videoId]));

      const drop = (msg: string) => {
        URL.revokeObjectURL(entry.previewUrl!);
        setUploadError(msg);
        setVideos((prev) => prev.filter((v) => v.id !== videoId));
        setSelectedIds((ids) => ids.filter((x) => x !== videoId));
      };
      const task = uploadBytesResumable(ref(storage, storagePath), file, {
        contentType: file.type,
      });
      tasksRef.current.set(videoId, task);
      task.on(
        'state_changed',
        (s) => {
          // ค้างไว้ที่ 99 จนกว่าจะบันทึกลงฐานข้อมูลเสร็จ
          const pct = Math.min(99, Math.round((s.bytesTransferred / s.totalBytes) * 100));
          setVideos((prev) =>
            prev.map((v) => (v.id === videoId ? { ...v, uploadProgress: pct } : v)),
          );
        },
        (err) => {
          tasksRef.current.delete(videoId);
          if (err.code === 'storage/canceled') URL.revokeObjectURL(entry.previewUrl!);
          else {
            drop(`อัปโหลด ${file.name} ไม่สำเร็จ: ${err.message}`);
          }
        },
        async () => {
          tasksRef.current.delete(videoId);
          try {
            const url = await getDownloadURL(task.snapshot.ref);
            await setDoc(doc(db, 'videos', videoId), {
              ownerId: uid,
              fileName: file.name.slice(0, 255),
              storagePath,
              mimeType: entry.mimeType,
              sizeBytes: file.size,
              ...meta,
              sortOrder: entry.sortOrder,
              status: 'ready',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            URL.revokeObjectURL(entry.previewUrl!);
            setVideos((prev) =>
              prev.map((v) =>
                v.id === videoId ? { ...v, uploadProgress: 100, previewUrl: url } : v,
              ),
            );
          } catch (err) {
            drop(
              `บันทึก ${file.name} ไม่สำเร็จ: ${err instanceof Error ? err.message : 'ลองใหม่อีกครั้ง'}`,
            );
          }
        },
      );
    }
  };

  const zbackup = useZbackup(uid, async (file, batch, signal) => {
    setStep('clip');
    await uploadFiles([file], { batch, signal });
  }, setUploadError);

  const removeVideo = async (video: VideoAssetDoc) => {
    setUploadError('');
    const waiting = jobs.some(
      (j) => j.videoId === video.id && (j.status === 'scheduled' || j.status === 'processing'),
    );
    if (waiting) {
      setUploadError(`ลบ ${video.fileName} ไม่ได้ เพราะยังมีคิวรอโพสต์อยู่ ยกเลิกคิวก่อน`);
      return;
    }
    const task = tasksRef.current.get(video.id);
    setSelectedIds((ids) => ids.filter((x) => x !== video.id));
    setVideos((prev) => prev.filter((v) => v.id !== video.id));
    if (task) {
      task.cancel();
      return;
    }
    try {
      await deleteDoc(doc(db, 'videos', video.id));
      await deleteObject(ref(storage, video.storagePath)).catch(() => {});
    } catch {
      setVideos((prev) => (prev.some((v) => v.id === video.id) ? prev : [...prev, video]));
      setUploadError(`ลบ ${video.fileName} ไม่สำเร็จ ลองใหม่อีกครั้ง`);
    }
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
          ? { step: 'platform', text: 'เลือกปลายทางก่อน' }
          : missingTitle
            ? { step: 'caption', text: 'ใส่ชื่อคลิป YouTube' }
            : plan.error || isPast
              ? { step: 'time', text: isPast ? 'เวลานี้ผ่านไปแล้ว' : 'ตั้งเวลาโพสต์' }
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
    resetAfterPublish,
  };
}

export type Composer = ReturnType<typeof useComposer>;
