import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { getDownloadURL, ref } from 'firebase/storage';
import { AlertTriangle, CalendarClock, CheckCircle2, Clapperboard, Info, LogOut, X } from 'lucide-react';
import { auth, db, handleFirestoreError, storage } from './lib/firebase';
import { AuthScreen, EmailVerificationGate, type LegalPageKind } from './components/AuthScreen';
import { AutoportLogo } from './components/AutoportLogo';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LegalPage } from './components/LegalPages';
import { NodeWorkspace } from './components/NodeWorkspace';
import { QueueHistoryView } from './components/QueueHistoryView';
import { PlaneIcon, Sky, bangkokMinutes } from './components/Sky';
import type {
  PlatformConnectionDoc,
  PlatformId,
  PostJobDoc,
  VideoAssetDoc,
  WorkspaceDoc,
} from './types/autoport';

function createDefaultWorkspace(uid: string): WorkspaceDoc {
  return {
    ownerId: uid,
    nodePositions: {
      video: { x: 410, y: 40 },
      facebook: { x: 0, y: 40 },
      instagram: { x: 0, y: 320 },
      youtube: { x: 1020, y: 40 },
      tiktok: { x: 1020, y: 320 },
    },
    activePlatforms: [],
    viewport: { x: 0, y: 0, zoom: 0.85 },
    recurringSlots: {
      '0': [],
      '1': ['18:00'],
      '2': [],
      '3': ['18:00'],
      '4': [],
      '5': ['18:00'],
      '6': [],
    },
  };
}

function getInitialLegalRoute(): LegalPageKind | null {
  const path = window.location.pathname;
  if (path === '/privacy') return 'privacy';
  if (path === '/terms') return 'terms';
  if (path === '/data-deletion') return 'data-deletion';
  return null;
}

function LoadingSky() {
  return (
    <Sky minutes={bangkokMinutes()} className="relative h-dvh grid place-items-center">
      <div className="relative text-white text-center" role="status">
        <PlaneIcon className="nudge w-14 h-14 mx-auto -rotate-45" />
        <p className="font-display text-xl mt-4">กำลังเตรียมขึ้นบิน</p>
      </div>
    </Sky>
  );
}

function AutoportApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [emailVerifiedTick, setEmailVerifiedTick] = useState(0);

  const [activeTab, setActiveTab] = useState<'canvas' | 'queue'>('canvas');
  const [legalPage, setLegalPage] = useState<LegalPageKind | null>(getInitialLegalRoute);

  const [workspace, setWorkspace] = useState<WorkspaceDoc | null>(null);
  const [connections, setConnections] = useState<Partial<Record<PlatformId, PlatformConnectionDoc>>>(
    {},
  );
  const [videos, setVideos] = useState<VideoAssetDoc[]>([]);
  const [jobs, setJobs] = useState<PostJobDoc[]>([]);
  const [toast, setToast] = useState<{ type: 'info' | 'error' | 'success'; text: string } | null>(
    null,
  );

  const saveTimerRef = useRef<number | null>(null);
  const pendingPatchRef = useRef<Partial<WorkspaceDoc>>({});

  const showToast = useCallback((msg: { type: 'info' | 'error' | 'success'; text: string }) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const clearAccountState = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    pendingPatchRef.current = {};
    setWorkspace(null);
    setConnections({});
    setVideos([]);
    setJobs([]);
  }, []);

  useEffect(() => {
    let prevUid: string | null = null;
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      const nextUid = fbUser?.uid ?? null;
      if (prevUid !== nextUid) {
        clearAccountState();
        prevUid = nextUid;
      }
      setUser(fbUser);
      setAuthReady(true);
    });
    return unsub;
  }, [clearAccountState]);

  const uid = user?.uid;
  const isVerified = Boolean(user?.emailVerified);

  // Subscribe to workspace, connections, videos, and jobs when authenticated & verified
  useEffect(() => {
    if (!authReady || !uid || !isVerified) {
      clearAccountState();
      return;
    }

    const wsRef = doc(db, 'workspaces', uid);
    const unsubWs = onSnapshot(
      wsRef,
      async (snap) => {
        if (snap.exists()) {
          setWorkspace(snap.data() as WorkspaceDoc);
        } else {
          const initial = createDefaultWorkspace(uid);
          setWorkspace(initial);
          try {
            await setDoc(wsRef, {
              ...initial,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            handleFirestoreError(err, 'create', `workspaces/${uid}`);
          }
        }
      },
      (err) => handleFirestoreError(err, 'get', `workspaces/${uid}`),
    );

    const connQuery = query(
      collection(db, 'platform_connections'),
      where('ownerId', '==', uid),
      limit(10),
    );
    const unsubConn = onSnapshot(
      connQuery,
      (snap) => {
        const next: Partial<Record<PlatformId, PlatformConnectionDoc>> = {};
        for (const d of snap.docs) {
          const data = d.data() as PlatformConnectionDoc;
          next[data.platform] = data;
        }
        setConnections(next);
      },
      (err) => handleFirestoreError(err, 'list', 'platform_connections'),
    );

    const videoQuery = query(
      collection(db, 'videos'),
      where('ownerId', '==', uid),
      orderBy('sortOrder', 'asc'),
      limit(50),
    );
    const unsubVideos = onSnapshot(
      videoQuery,
      (snap) => {
        const docsList = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<VideoAssetDoc, 'id'>),
        }));
        setVideos((prev) => {
          const previewMap = new Map(prev.map((v) => [v.id, v]));
          const known = new Set(docsList.map((d) => d.id));
          // คลิปที่ยังอัปโหลดไม่เสร็จยังไม่มีในฐานข้อมูล ต้องเก็บไว้ไม่ให้หายจากจอ
          const uploading = prev.filter((v) => !known.has(v.id) && (v.uploadProgress ?? 100) < 100);
          const saved = docsList.map((d) => {
            const existingLocal = previewMap.get(d.id);
            return {
              ...d,
              previewUrl: existingLocal?.previewUrl || '',
              uploadProgress: existingLocal?.uploadProgress ?? 100,
            };
          });
          return [...saved, ...uploading];
        });

        for (const item of docsList) {
          if (item.storagePath) {
            void getDownloadURL(ref(storage, item.storagePath))
              .then((url) => {
                setVideos((prev) =>
                  prev.map((v) =>
                    v.id === item.id && !v.previewUrl ? { ...v, previewUrl: url } : v,
                  ),
                );
              })
              .catch(() => {});
          }
        }
      },
      (err) => handleFirestoreError(err, 'list', 'videos'),
    );

    const jobsQuery = query(
      collection(db, 'post_jobs'),
      where('ownerId', '==', uid),
      orderBy('scheduledAt', 'desc'),
      limit(100),
    );
    const unsubJobs = onSnapshot(
      jobsQuery,
      (snap) => {
        setJobs(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<PostJobDoc, 'id'>),
          })),
        );
      },
      (err) => handleFirestoreError(err, 'list', 'post_jobs'),
    );

    return () => {
      unsubWs();
      unsubConn();
      unsubVideos();
      unsubJobs();
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      pendingPatchRef.current = {};
    };
  }, [authReady, uid, isVerified, emailVerifiedTick, clearAccountState]);

  // Debounced auto-save for workspace positions, edges, viewport, and recurring slots
  const handleSaveWorkspace = useCallback(
    (patch: Partial<WorkspaceDoc>) => {
      if (!uid) return;
      pendingPatchRef.current = { ...pendingPatchRef.current, ...patch };
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(async () => {
        const toWrite = pendingPatchRef.current;
        pendingPatchRef.current = {};
        saveTimerRef.current = null;
        if (Object.keys(toWrite).length === 0) return;
        try {
          await updateDoc(doc(db, 'workspaces', uid), {
            ...toWrite,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, 'update', `workspaces/${uid}`);
        }
      }, 1200);
    },
    [uid],
  );

  if (legalPage) {
    return (
      <LegalPage
        kind={legalPage}
        onBack={() => {
          setLegalPage(null);
          if (window.location.pathname !== '/') {
            window.history.pushState({}, '', '/');
          }
        }}
      />
    );
  }

  if (!authReady) {
    return <LoadingSky />;
  }

  if (!user) {
    return <AuthScreen onOpenLegal={setLegalPage} />;
  }

  if (!user.emailVerified) {
    return (
      <EmailVerificationGate
        user={user}
        onVerified={() => setEmailVerifiedTick((n) => n + 1)}
      />
    );
  }

  const waitingCount = jobs.filter((j) => j.status === 'scheduled' || j.status === 'processing').length;
  const ToastIcon =
    toast?.type === 'error' ? AlertTriangle : toast?.type === 'success' ? CheckCircle2 : Info;

  return (
    <div className="relative h-dvh flex flex-col overflow-hidden">
      <header className="absolute top-0 inset-x-0 z-30 p-3 sm:p-4 flex items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto">
          <AutoportLogo size="md" />
        </div>

        <nav className="pointer-events-auto flex p-1 rounded-2xl bg-white shadow-[0_10px_30px_-12px_rgb(20_24_58_/_0.6)]">
          {(
            [
              ['canvas', 'โพสต์', Clapperboard],
              ['queue', 'คิว', CalendarClock],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              aria-current={activeTab === id ? 'page' : undefined}
              onClick={() => setActiveTab(id)}
              className={`inline-flex items-center gap-2 min-h-11 px-3.5 sm:px-5 rounded-xl font-display text-[15px] transition-colors ${
                activeTab === id ? 'bg-ink text-white' : 'text-muted hover:text-ink'
              }`}
            >
              <Icon className="w-5 h-5 hidden sm:block" />
              {label}
              {id === 'queue' && waitingCount > 0 && (
                <span className="min-w-6 px-1.5 rounded-full bg-sun text-ink text-sm leading-6 text-center">
                  {waitingCount}
                </span>
              )}
            </button>
          ))}
        </nav>

        <div className="pointer-events-auto flex items-center gap-1 p-1 rounded-2xl bg-white shadow-[0_10px_30px_-12px_rgb(20_24_58_/_0.6)]">
          {user.photoURL ? (
            <img
              src={user.photoURL}
              alt=""
              referrerPolicy="no-referrer"
              className="hidden sm:block w-9 h-9 ml-1 rounded-full object-cover"
            />
          ) : (
            <span
              aria-hidden="true"
              className="hidden sm:grid w-9 h-9 ml-1 rounded-full bg-sun font-display place-items-center"
            >
              {(user.displayName || user.email || 'A').trim().charAt(0).toUpperCase()}
            </span>
          )}
          <span className="hidden lg:block px-1.5 font-semibold text-[15px] truncate max-w-[150px]">
            {user.displayName || user.email}
          </span>
          <button
            type="button"
            aria-label="ออกจากระบบ"
            title="ออกจากระบบ"
            onClick={() => {
              clearAccountState();
              void signOut(auth);
            }}
            className="icon-btn !w-11 !h-11"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </header>

      {toast && (
        <div
          role={toast.type === 'error' ? 'alert' : 'status'}
          className="pop fixed left-1/2 -translate-x-1/2 bottom-24 lg:bottom-6 z-[70] w-[min(92vw,460px)] sheet !rounded-2xl p-3 pl-4 flex items-center gap-3"
        >
          <ToastIcon
            className={`w-6 h-6 shrink-0 ${
              toast.type === 'error' ? 'text-coral' : toast.type === 'success' ? 'text-mint' : 'text-ink'
            }`}
          />
          <span className="flex-1 text-[15px] leading-snug">{toast.text}</span>
          <button type="button" aria-label="ปิดข้อความ" onClick={() => setToast(null)} className="icon-btn">
            <X className="w-5 h-5" />
          </button>
        </div>
      )}

      {/* คงหน้าโพสต์ไว้ตลอด งานที่กรอกค้างจึงไม่หายตอนสลับไปดูคิว */}
      <div className={activeTab === 'canvas' ? 'flex flex-1 min-h-0' : 'hidden'}>
        {workspace ? (
          <NodeWorkspace
            uid={user.uid}
            workspace={workspace}
            onSaveWorkspace={handleSaveWorkspace}
            connections={connections}
            videos={videos}
            setVideos={setVideos}
            jobs={jobs}
            onNotify={showToast}
            onNavigateQueue={() => setActiveTab('queue')}
          />
        ) : (
          <div className="flex-1">
            <LoadingSky />
          </div>
        )}
      </div>
      {activeTab === 'queue' && (
        <QueueHistoryView
          jobs={jobs}
          videos={videos}
          onNotify={showToast}
          onCompose={() => setActiveTab('canvas')}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AutoportApp />
    </ErrorBoundary>
  );
}
