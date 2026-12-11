import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  deleteDoc,
} from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Film,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { db, handleFirestoreError, storage } from '../lib/firebase';
import {
  PLATFORM_LABELS,
  PLATFORM_ORDER,
  type IntervalUnit,
  type PerVideoPlatformContent,
  type PlatformConnectionDoc,
  type PlatformId,
  type PlatformOptions,
  type ScheduleMode,
  type TikTokPrivacy,
  type VideoAssetDoc,
  type WorkspaceDoc,
  type YouTubePrivacy,
} from '../types/autoport';
import { formatDuration, formatFileSize } from '../utils/validation';

const DAYS_TH = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];

export interface ComposerSubmission {
  videos: VideoAssetDoc[];
  useSameCaption: boolean;
  globalContent: PerVideoPlatformContent;
  perVideoPlatformContent: Record<string, Record<PlatformId, PerVideoPlatformContent>>;
  platformOptions: PlatformOptions;
  scheduleMode: ScheduleMode;
  scheduledDate: string;
  scheduledTime: string;
  staggerInterval: number;
  staggerUnit: IntervalUnit;
  recurringSlots: WorkspaceDoc['recurringSlots'];
}

function readVideoFileMetadata(file: File): Promise<{
  durationSec: number;
  width: number;
  height: number;
}> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const vid = document.createElement('video');
    vid.preload = 'metadata';
    vid.onloadedmetadata = () => {
      const durationSec = Number.isFinite(vid.duration) ? vid.duration : 0;
      const width = vid.videoWidth || 0;
      const height = vid.videoHeight || 0;
      URL.revokeObjectURL(url);
      resolve({ durationSec, width, height });
    };
    vid.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ durationSec: 0, width: 0, height: 0 });
    };
    vid.src = url;
  });
}

export function VideoComposerPanel({
  uid,
  videos,
  setVideos,
  activePlatforms,
  connections,
  recurringSlots,
  onChangeRecurringSlots,
  onRefreshTikTokCreatorInfo,
  onStartPublish,
}: {
  uid: string;
  videos: VideoAssetDoc[];
  setVideos: React.Dispatch<React.SetStateAction<VideoAssetDoc[]>>;
  activePlatforms: PlatformId[];
  connections: Partial<Record<PlatformId, PlatformConnectionDoc>>;
  recurringSlots: WorkspaceDoc['recurringSlots'];
  onChangeRecurringSlots: (next: WorkspaceDoc['recurringSlots']) => void;
  onRefreshTikTokCreatorInfo: () => void;
  onStartPublish: (payload: ComposerSubmission) => void;
}) {
  const [composerMode, setComposerMode] = useState<'single' | 'batch'>('single');
  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [useSameCaption, setUseSameCaption] = useState(true);

  const [globalContent, setGlobalContent] = useState<PerVideoPlatformContent>({
    caption: '',
    hashtags: '',
    youtubeTitle: '',
  });
  const [perVideoPlatformContent, setPerVideoPlatformContent] = useState<
    Record<string, Record<PlatformId, PerVideoPlatformContent>>
  >({});

  const [activeCustomVideoId, setActiveCustomVideoId] = useState<string>('');
  const [activeCustomPlatform, setActiveCustomPlatform] = useState<PlatformId>('facebook');

  const [youtubePrivacy, setYoutubePrivacy] = useState<YouTubePrivacy>('public');
  const [youtubeMadeForKids, setYoutubeMadeForKids] = useState(false);

  // TikTok MUST NOT have a default privacy_level
  const [tiktokPrivacyLevel, setTiktokPrivacyLevel] = useState<TikTokPrivacy>('');
  const [tiktokAllowComment, setTiktokAllowComment] = useState(true);
  const [tiktokAllowDuet, setTiktokAllowDuet] = useState(true);
  const [tiktokAllowStitch, setTiktokAllowStitch] = useState(true);
  const [tiktokCommercialContent, setTiktokCommercialContent] = useState(false);
  const [tiktokBrandOrganic, setTiktokBrandOrganic] = useState(false);
  const [tiktokBrandedContent, setTiktokBrandedContent] = useState(false);
  const [tiktokTermsAccepted, setTiktokTermsAccepted] = useState(false);

  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>('now');
  const [scheduledDate, setScheduledDate] = useState(() => {
    const nowBkk = new Date(Date.now() + 7 * 60 * 60 * 1000);
    return nowBkk.toISOString().slice(0, 10);
  });
  const [scheduledTime, setScheduledTime] = useState('18:00');
  const [staggerInterval, setStaggerInterval] = useState(60);
  const [staggerUnit, setStaggerUnit] = useState<IntervalUnit>('minutes');
  const [selectedRecurringDay, setSelectedRecurringDay] = useState<'0' | '1' | '2' | '3' | '4' | '5' | '6'>('1');
  const [newSlotTime, setNewSlotTime] = useState('18:00');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const displayedVideos = composerMode === 'single' ? videos.slice(0, 1) : videos;

  const uploadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadError('');

    const files = Array.from(fileList);
    const targetFiles = composerMode === 'single' ? [files[0]] : files;

    for (let i = 0; i < targetFiles.length; i += 1) {
      const file = targetFiles[i];
      if (!file.type.startsWith('video/')) {
        setUploadError(`ไฟล์ ${file.name} ไม่ใช่วิดีโอที่รองรับ`);
        continue;
      }

      const videoId = `vid_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storagePath = `users/${uid}/videos/${videoId}/${safeName}`;
      const localPreviewUrl = URL.createObjectURL(file);
      const meta = await readVideoFileMetadata(file);

      const newEntry: VideoAssetDoc = {
        id: videoId,
        ownerId: uid,
        fileName: file.name,
        storagePath,
        mimeType: (file.type as VideoAssetDoc['mimeType']) || 'video/mp4',
        sizeBytes: file.size,
        durationSec: meta.durationSec,
        width: meta.width,
        height: meta.height,
        sortOrder: videos.length + i,
        status: 'ready',
        previewUrl: localPreviewUrl,
        uploadProgress: 0,
      };

      setVideos((prev) =>
        composerMode === 'single' ? [newEntry] : [...prev, newEntry],
      );

      if (!activeCustomVideoId) {
        setActiveCustomVideoId(videoId);
      }

      const storageRef = ref(storage, storagePath);
      const task = uploadBytesResumable(storageRef, file, {
        contentType: file.type || 'video/mp4',
      });

      task.on(
        'state_changed',
        (snapshot) => {
          const pct = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
          setVideos((prev) =>
            prev.map((v) => (v.id === videoId ? { ...v, uploadProgress: pct } : v)),
          );
        },
        (err) => {
          setUploadError(`อัปโหลด ${file.name} ไม่สำเร็จ: ${err.message}`);
          setVideos((prev) => prev.filter((v) => v.id !== videoId));
        },
        async () => {
          try {
            const dlUrl = await getDownloadURL(task.snapshot.ref);
            await setDoc(doc(db, 'videos', videoId), {
              ownerId: uid,
              fileName: file.name.slice(0, 255),
              storagePath,
              mimeType: newEntry.mimeType,
              sizeBytes: file.size,
              durationSec: meta.durationSec,
              width: meta.width,
              height: meta.height,
              sortOrder: newEntry.sortOrder,
              status: 'ready',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            setVideos((prev) =>
              prev.map((v) =>
                v.id === videoId ? { ...v, uploadProgress: 100, previewUrl: dlUrl } : v,
              ),
            );
          } catch (fsErr) {
            handleFirestoreError(fsErr, 'create', `videos/${videoId}`);
          }
        },
      );
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    void uploadFiles(e.dataTransfer.files);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    void uploadFiles(e.target.files);
    e.target.value = '';
  };

  const handleMoveVideo = async (idx: number, delta: -1 | 1) => {
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= videos.length) return;
    const next = [...videos];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    const reindexed = next.map((v, index) => ({ ...v, sortOrder: index }));
    setVideos(reindexed);
    try {
      await Promise.all(
        reindexed.map((v) =>
          updateDoc(doc(db, 'videos', v.id), {
            sortOrder: v.sortOrder,
            updatedAt: serverTimestamp(),
          }),
        ),
      );
    } catch (err) {
      handleFirestoreError(err, 'update', 'videos');
    }
  };

  const handleDeleteVideo = async (video: VideoAssetDoc) => {
    setVideos((prev) => prev.filter((v) => v.id !== video.id));
    try {
      await deleteDoc(doc(db, 'videos', video.id));
      await deleteObject(ref(storage, video.storagePath)).catch(() => {});
    } catch (err) {
      handleFirestoreError(err, 'delete', `videos/${video.id}`);
    }
  };

  const currentCustomVideoId =
    displayedVideos.find((v) => v.id === activeCustomVideoId)?.id ||
    displayedVideos[0]?.id ||
    '';

  const getCustomContent = (vidId: string, plat: PlatformId): PerVideoPlatformContent => {
    return (
      perVideoPlatformContent[vidId]?.[plat] || {
        caption: globalContent.caption,
        hashtags: globalContent.hashtags,
        youtubeTitle: globalContent.youtubeTitle,
      }
    );
  };

  const updateCustomContent = (
    vidId: string,
    plat: PlatformId,
    patch: Partial<PerVideoPlatformContent>,
  ) => {
    setPerVideoPlatformContent((prev) => {
      const existingVid = prev[vidId] || ({} as Record<PlatformId, PerVideoPlatformContent>);
      const base = existingVid[plat] || {
        caption: globalContent.caption,
        hashtags: globalContent.hashtags,
        youtubeTitle: globalContent.youtubeTitle,
      };
      return {
        ...prev,
        [vidId]: {
          ...existingVid,
          [plat]: { ...base, ...patch },
        },
      };
    });
  };

  const addRecurringSlot = () => {
    if (!/^\d{2}:\d{2}$/.test(newSlotTime)) return;
    const current = recurringSlots[selectedRecurringDay] || [];
    if (current.includes(newSlotTime)) return;
    const next = {
      ...recurringSlots,
      [selectedRecurringDay]: [...current, newSlotTime].sort(),
    };
    onChangeRecurringSlots(next);
  };

  const removeRecurringSlot = (dayKey: keyof WorkspaceDoc['recurringSlots'], timeStr: string) => {
    const next = {
      ...recurringSlots,
      [dayKey]: (recurringSlots[dayKey] || []).filter((t: string) => t !== timeStr),
    };
    onChangeRecurringSlots(next);
  };

  const tiktokConn = connections.tiktok;
  const tiktokCreator = tiktokConn?.creatorInfo;
  const youtubeActive = activePlatforms.includes('youtube');
  const tiktokActive = activePlatforms.includes('tiktok');

  const isUploadingAny = displayedVideos.some(
    (v) => typeof v.uploadProgress === 'number' && v.uploadProgress < 100,
  );

  const currentCharCount = useSameCaption
    ? [globalContent.caption.trim(), globalContent.hashtags.trim()].filter(Boolean).join('\n\n').length
    : [
        getCustomContent(currentCustomVideoId, activeCustomPlatform).caption.trim(),
        getCustomContent(currentCustomVideoId, activeCustomPlatform).hashtags.trim(),
      ]
        .filter(Boolean)
        .join('\n\n').length;

  const handleSubmit = () => {
    const fbConn = connections.facebook;
    const selectedFbPage = fbConn?.pages?.find((p) => p.id === fbConn.selectedPageId);

    onStartPublish({
      videos: displayedVideos,
      useSameCaption,
      globalContent,
      perVideoPlatformContent,
      platformOptions: {
        youtubePrivacy,
        youtubeMadeForKids,
        facebookPageId: fbConn?.selectedPageId || '',
        facebookPageName: selectedFbPage?.name || '',
        tiktokPrivacyLevel,
        tiktokAllowComment: tiktokCreator?.commentDisabled ? false : tiktokAllowComment,
        tiktokAllowDuet: tiktokCreator?.duetDisabled ? false : tiktokAllowDuet,
        tiktokAllowStitch: tiktokCreator?.stitchDisabled ? false : tiktokAllowStitch,
        tiktokCommercialContent,
        tiktokBrandOrganic,
        tiktokBrandedContent,
        tiktokTermsAccepted,
      },
      scheduleMode,
      scheduledDate,
      scheduledTime,
      staggerInterval,
      staggerUnit,
      recurringSlots,
    });
  };

  return (
    <div className="nodrag nopan space-y-4">
      {/* Mode Switch: Single vs Batch */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-slate-100">
          <Film className="w-4 h-4 text-sky-400" />
          <span className="text-sm font-semibold">วิดีโอและกำหนดการโพสต์</span>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-950 border border-slate-800">
          <button
            type="button"
            onClick={() => setComposerMode('single')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              composerMode === 'single'
                ? 'bg-slate-800 text-slate-50'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            วิดีโอเดี่ยว
          </button>
          <button
            type="button"
            onClick={() => setComposerMode('batch')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              composerMode === 'batch'
                ? 'bg-slate-800 text-slate-50'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            วิดีโอหมู่
          </button>
        </div>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`rounded-xl border border-dashed p-4 text-center transition-colors ${
          isDragging
            ? 'border-sky-400 bg-sky-950/20'
            : 'border-slate-700 bg-slate-950/60 hover:border-slate-600'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,video/x-msvideo"
          multiple={composerMode === 'batch'}
          onChange={handleFileChange}
          className="hidden"
        />
        <div className="flex flex-col items-center gap-2">
          <UploadCloud className="w-6 h-6 text-sky-400" />
          <p className="text-xs text-slate-300">
            ลากไฟล์วิดีโอมาวางที่นี่ หรือ{' '}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="text-sky-400 hover:text-sky-300 font-semibold underline underline-offset-2"
            >
              เลือกไฟล์จากเครื่อง
            </button>
          </p>
          <p className="text-[11px] text-slate-500">
            อัปโหลดตรงไป Firebase Storage แบบ Resumable (รองรับ MP4, MOV, WebM)
          </p>
        </div>
      </div>

      {uploadError && (
        <div
          role="alert"
          className="p-2.5 rounded-lg bg-rose-950/60 border border-rose-800/80 text-rose-200 text-xs"
        >
          {uploadError}
        </div>
      )}

      {/* Uploaded Video List */}
      {displayedVideos.length > 0 && (
        <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
          {displayedVideos.map((vid, idx) => (
            <div
              key={vid.id}
              className="flex items-center gap-3 p-2.5 rounded-lg bg-slate-950/90 border border-slate-800"
            >
              <video
                src={vid.previewUrl}
                muted
                playsInline
                className="w-16 h-12 rounded-md object-cover bg-slate-900 shrink-0"
              />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-xs font-medium text-slate-100 truncate">{vid.fileName}</p>
                <div className="flex items-center gap-2 text-[11px] text-slate-400 font-mono tabular-nums">
                  <span>{formatDuration(vid.durationSec)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatFileSize(vid.sizeBytes)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-sky-400">{vid.uploadProgress ?? 100}%</span>
                </div>
                {typeof vid.uploadProgress === 'number' && vid.uploadProgress < 100 && (
                  <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-sky-400 transition-all"
                      style={{ width: `${vid.uploadProgress}%` }}
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {composerMode === 'batch' && (
                  <>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveVideo(idx, -1)}
                      aria-label={`เลื่อน ${vid.fileName} ขึ้น`}
                      className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 disabled:opacity-30"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === displayedVideos.length - 1}
                      onClick={() => handleMoveVideo(idx, 1)}
                      aria-label={`เลื่อน ${vid.fileName} ลง`}
                      className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 disabled:opacity-30"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => handleDeleteVideo(vid)}
                  aria-label={`ลบ ${vid.fileName}`}
                  className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-950/50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Caption & Hashtags Section */}
      <div className="border-t border-slate-800 pt-3 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="same-caption-toggle" className="text-xs font-medium text-slate-200">
            ใช้แคปชั่นเดียวกันทั้งหมด
          </label>
          <button
            id="same-caption-toggle"
            type="button"
            role="switch"
            aria-checked={useSameCaption}
            onClick={() => setUseSameCaption((prev) => !prev)}
            className={`w-10 h-5 rounded-full transition-colors p-0.5 ${
              useSameCaption ? 'bg-sky-500' : 'bg-slate-700'
            }`}
          >
            <span
              className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                useSameCaption ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {!useSameCaption && displayedVideos.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="เลือกวิดีโอสำหรับตั้งค่าแคปชั่นแยก"
              value={currentCustomVideoId}
              onChange={(e) => setActiveCustomVideoId(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100"
            >
              {displayedVideos.map((v, i) => (
                <option key={v.id} value={v.id}>
                  {i + 1}. {v.fileName}
                </option>
              ))}
            </select>
            <select
              aria-label="เลือกแพลตฟอร์มสำหรับตั้งค่าแคปชั่นแยก"
              value={activeCustomPlatform}
              onChange={(e) => setActiveCustomPlatform(e.target.value as PlatformId)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100"
            >
              {PLATFORM_ORDER.map((p) => (
                <option key={p} value={p}>
                  {PLATFORM_LABELS[p]}
                </option>
              ))}
            </select>
          </div>
        )}

        {(useSameCaption ? youtubeActive : activeCustomPlatform === 'youtube') && (
          <div className="space-y-1">
            <label htmlFor="youtube-title-input" className="block text-[11px] text-slate-400">
              ชื่อคลิป YouTube (สูงสุด 100 ตัวอักษร)
            </label>
            <input
              id="youtube-title-input"
              type="text"
              maxLength={100}
              value={
                useSameCaption
                  ? globalContent.youtubeTitle
                  : getCustomContent(currentCustomVideoId, activeCustomPlatform).youtubeTitle
              }
              onChange={(e) =>
                useSameCaption
                  ? setGlobalContent((p: PerVideoPlatformContent) => ({ ...p, youtubeTitle: e.target.value }))
                  : updateCustomContent(currentCustomVideoId, activeCustomPlatform, {
                      youtubeTitle: e.target.value,
                    })
              }
              placeholder="กรอกหัวข้อคลิป YouTube"
              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
            />
          </div>
        )}

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <label htmlFor="caption-textarea">แคปชั่น / คำอธิบาย</label>
            <span className="font-mono tabular-nums">{currentCharCount} ตัวอักษร</span>
          </div>
          <textarea
            id="caption-textarea"
            rows={3}
            value={
              useSameCaption
                ? globalContent.caption
                : getCustomContent(currentCustomVideoId, activeCustomPlatform).caption
            }
            onChange={(e) =>
              useSameCaption
                ? setGlobalContent((p: PerVideoPlatformContent) => ({ ...p, caption: e.target.value }))
                : updateCustomContent(currentCustomVideoId, activeCustomPlatform, {
                    caption: e.target.value,
                  })
            }
            placeholder="เขียนคำบรรยายวิดีโอของคุณ..."
            className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500 resize-none"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="hashtags-input" className="block text-[11px] text-slate-400">
            แฮชแท็ก
          </label>
          <input
            id="hashtags-input"
            type="text"
            value={
              useSameCaption
                ? globalContent.hashtags
                : getCustomContent(currentCustomVideoId, activeCustomPlatform).hashtags
            }
            onChange={(e) =>
              useSameCaption
                ? setGlobalContent((p: PerVideoPlatformContent) => ({ ...p, hashtags: e.target.value }))
                : updateCustomContent(currentCustomVideoId, activeCustomPlatform, {
                    hashtags: e.target.value,
                  })
            }
            placeholder="#reels #autoport #วิดีโอสั้น"
            className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
          />
        </div>
      </div>

      {/* Platform-Specific Required Options */}
      {youtubeActive && (
        <div className="border-t border-slate-800 pt-3 space-y-2">
          <p className="text-xs font-medium text-slate-200">ตั้งค่า YouTube</p>
          <div className="grid grid-cols-2 gap-2 items-center">
            <select
              aria-label="ระดับความเป็นส่วนตัว YouTube"
              value={youtubePrivacy}
              onChange={(e) => setYoutubePrivacy(e.target.value as YouTubePrivacy)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100"
            >
              <option value="public">สาธารณะ (Public)</option>
              <option value="unlisted">ไม่แสดงรายการ (Unlisted)</option>
              <option value="private">ส่วนตัว (Private)</option>
            </select>
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={youtubeMadeForKids}
                onChange={(e) => setYoutubeMadeForKids(e.target.checked)}
                className="rounded border-slate-700 bg-slate-950 text-sky-500"
              />
              <span>สร้างมาเพื่อเด็ก</span>
            </label>
          </div>
        </div>
      )}

      {tiktokActive && (
        <div className="border-t border-slate-800 pt-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-200">
              ข้อกำหนด TikTok Direct Post
              {tiktokCreator?.creatorNickname ? ` (${tiktokCreator.creatorNickname})` : ''}
            </span>
            <button
              type="button"
              onClick={onRefreshTikTokCreatorInfo}
              className="inline-flex items-center gap-1 text-[11px] text-sky-400 hover:text-sky-300"
            >
              <RefreshCw className="w-3 h-3" />
              <span>อัปเดตสิทธิ์</span>
            </button>
          </div>

          <select
            aria-label="ความเป็นส่วนตัว TikTok"
            value={tiktokPrivacyLevel}
            onChange={(e) => setTiktokPrivacyLevel(e.target.value as TikTokPrivacy)}
            className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100"
          >
            <option value="">-- กรุณาเลือกความเป็นส่วนตัว (ไม่มีค่าเริ่มต้น) --</option>
            {(
              tiktokCreator?.privacyLevelOptions || [
                'PUBLIC_TO_EVERYONE',
                'MUTUAL_FOLLOW_FRIENDS',
                'SELF_ONLY',
              ]
            ).map((opt: string) => (
              <option key={opt} value={opt}>
                {opt === 'PUBLIC_TO_EVERYONE'
                  ? 'ทุกคน (Public)'
                  : opt === 'MUTUAL_FOLLOW_FRIENDS'
                    ? 'เพื่อนที่ติดตามกัน'
                    : opt === 'FOLLOWER_OF_CREATOR'
                      ? 'ผู้ติดตาม'
                      : 'เฉพาะฉัน (Private)'}
              </option>
            ))}
          </select>

          <div className="flex flex-wrap gap-3 text-xs text-slate-300">
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                disabled={Boolean(tiktokCreator?.commentDisabled)}
                checked={!tiktokCreator?.commentDisabled && tiktokAllowComment}
                onChange={(e) => setTiktokAllowComment(e.target.checked)}
              />
              <span>อนุญาตแสดงความคิดเห็น</span>
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                disabled={Boolean(tiktokCreator?.duetDisabled)}
                checked={!tiktokCreator?.duetDisabled && tiktokAllowDuet}
                onChange={(e) => setTiktokAllowDuet(e.target.checked)}
              />
              <span>Duet</span>
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                disabled={Boolean(tiktokCreator?.stitchDisabled)}
                checked={!tiktokCreator?.stitchDisabled && tiktokAllowStitch}
                onChange={(e) => setTiktokAllowStitch(e.target.checked)}
              />
              <span>Stitch</span>
            </label>
          </div>

          <div className="space-y-1.5">
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={tiktokCommercialContent}
                onChange={(e) => setTiktokCommercialContent(e.target.checked)}
              />
              <span>เปิดเผยเนื้อหาเชิงพาณิชย์</span>
            </label>
            {tiktokCommercialContent && (
              <div className="pl-5 flex flex-wrap gap-3 text-[11px] text-slate-300">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={tiktokBrandOrganic}
                    onChange={(e) => setTiktokBrandOrganic(e.target.checked)}
                  />
                  <span>แบรนด์ของตัวเอง (Your brand)</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={tiktokBrandedContent}
                    onChange={(e) => setTiktokBrandedContent(e.target.checked)}
                  />
                  <span>เนื้อหาที่มีผู้สนับสนุน (Branded content)</span>
                </label>
              </div>
            )}
          </div>

          <label className="flex items-start gap-2 text-[11px] text-slate-300 leading-relaxed">
            <input
              type="checkbox"
              checked={tiktokTermsAccepted}
              onChange={(e) => setTiktokTermsAccepted(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              ฉันยินยอมตามข้อกำหนดการใช้งานและนโยบายเพลงของ TikTok สำหรับการเผยแพร่วิดีโอโดยตรง
            </span>
          </label>
        </div>
      )}

      {/* 4 Schedule Modes */}
      <div className="border-t border-slate-800 pt-3 space-y-3">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-200">
          <CalendarClock className="w-4 h-4 text-sky-400" />
          <span>เวลาโพสต์ (เวลาไทย Asia/Bangkok)</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          {(
            [
              ['now', 'โพสต์เลย'],
              ['scheduled', 'กำหนดวันเวลา'],
              ['staggered', 'ทยอยโพสต์'],
              ['recurring', 'คิวประจำ'],
            ] as const
          ).map(([modeKey, label]) => (
            <button
              key={modeKey}
              type="button"
              onClick={() => setScheduleMode(modeKey)}
              className={`py-1.5 px-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                scheduleMode === modeKey
                  ? 'bg-sky-500/15 border-sky-500 text-sky-300'
                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {(scheduleMode === 'scheduled' || scheduleMode === 'staggered') && (
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              aria-label="วันที่โพสต์"
              value={scheduledDate}
              onChange={(e) => setScheduledDate(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 font-mono"
            />
            <input
              type="time"
              aria-label="เวลาโพสต์"
              value={scheduledTime}
              onChange={(e) => setScheduledTime(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 font-mono"
            />
          </div>
        )}

        {scheduleMode === 'staggered' && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400 whitespace-nowrap">เว้นห่างคลิปละ</span>
            <input
              type="number"
              min={1}
              value={staggerInterval}
              onChange={(e) => setStaggerInterval(Math.max(1, Number(e.target.value) || 1))}
              className="w-20 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 font-mono"
            />
            <select
              aria-label="หน่วยเวลาทยอยโพสต์"
              value={staggerUnit}
              onChange={(e) => setStaggerUnit(e.target.value as IntervalUnit)}
              className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100"
            >
              <option value="minutes">นาที</option>
              <option value="hours">ชั่วโมง</option>
              <option value="days">วัน</option>
            </select>
          </div>
        )}

        {scheduleMode === 'recurring' && (
          <div className="space-y-2 p-3 rounded-lg bg-slate-950 border border-slate-800">
            <div className="grid grid-cols-7 gap-1">
              {DAYS_TH.map((dLabel, idx) => {
                const k = String(idx) as '0' | '1' | '2' | '3' | '4' | '5' | '6';
                const count = recurringSlots[k]?.length || 0;
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setSelectedRecurringDay(k)}
                    className={`py-1 rounded text-[11px] font-medium transition-colors ${
                      selectedRecurringDay === k
                        ? 'bg-sky-500 text-slate-950'
                        : count > 0
                          ? 'bg-slate-800 text-sky-300'
                          : 'bg-slate-900 text-slate-400'
                    }`}
                  >
                    {dLabel}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="time"
                aria-label="เพิ่มเวลาคิวประจำ"
                value={newSlotTime}
                onChange={(e) => setNewSlotTime(e.target.value)}
                className="flex-1 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-xs font-mono text-slate-100"
              />
              <button
                type="button"
                onClick={addRecurringSlot}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-100"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>เพิ่มเวลา</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(recurringSlots[selectedRecurringDay] || []).length === 0 ? (
                <span className="text-[11px] text-slate-500">
                  ยังไม่มีเวลาในวัน{DAYS_TH[Number(selectedRecurringDay)]}
                </span>
              ) : (
                (recurringSlots[selectedRecurringDay] || []).map((t: string) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => removeRecurringSlot(selectedRecurringDay, t)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-rose-950 text-[11px] font-mono text-slate-200"
                    title="คลิกเพื่อลบเวลานี้"
                  >
                    <span>{t}</span>
                    <span>×</span>
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Primary Publish Button */}
      <button
        type="button"
        disabled={displayedVideos.length === 0 || activePlatforms.length === 0 || isUploadingAny}
        onClick={handleSubmit}
        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-sm transition-colors"
      >
        <Send className="w-4 h-4" />
        <span>
          {isUploadingAny
            ? 'กำลังอัปโหลดวิดีโอ...'
            : displayedVideos.length === 0
              ? 'กรุณาอัปโหลดวิดีโอก่อน'
              : activePlatforms.length === 0
                ? 'ลากเส้นเชื่อมแพลตฟอร์มปลายทางก่อน'
                : `เริ่มโพสต์ (${displayedVideos.length} วิดีโอ → ${activePlatforms.length} แพลตฟอร์ม)`}
        </span>
      </button>
    </div>
  );
}
