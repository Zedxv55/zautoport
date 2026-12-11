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
import { LogOut, Network, CalendarClock } from 'lucide-react';
import { auth, db, handleFirestoreError, storage } from './lib/firebase';
import { AuthScreen, EmailVerificationGate, type LegalPageKind } from './components/AuthScreen';
import { AutoportLogo } from './components/AutoportLogo';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LegalPage } from './components/LegalPages';
import { NodeWorkspace } from './components/NodeWorkspace';
import { QueueHistoryView } from './components/QueueHistoryView';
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
      facebook: { x: 40, y: 60 },
      instagram: { x: 40, y: 340 },
      youtube: { x: 960, y: 60 },
      tiktok: { x: 960, y: 340 },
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
          return docsList.map((d) => {
            const existingLocal = previewMap.get(d.id);
            return {
              ...d,
              previewUrl: existingLocal?.previewUrl || '',
              uploadProgress: existingLocal?.uploadProgress ?? 100,
            };
          });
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
    return (
      <div className="min-h-screen bg-[#090D16] text-slate-300 flex items-center justify-center text-sm">
        กำลังโหลดระบบ Autoport...
      </div>
    );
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

  return (
    <div className="min-h-screen h-screen bg-[#090D16] text-slate-100 flex flex-col overflow-hidden">
      {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
      <header className="px-4 sm:px-6 py-3 border-b border-slate-800 bg-[#0D1320] flex items-center justify-between gap-4 sm:gap-8 shrink-0">
        <AutoportLogo size="sm" />

        <nav className="flex items-center gap-5 sm:gap-7 text-xs sm:text-sm font-medium text-slate-400 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('canvas')}
            className={`inline-flex items-center gap-1.5 py-1 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'canvas'
                ? 'text-sky-400 border-b-2 border-sky-400'
                : 'hover:text-slate-100'
            }`}
          >
            <Network className="w-4 h-4" />
            <span>หน้าหลัก (Node)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('queue')}
            className={`inline-flex items-center gap-1.5 py-1 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'queue'
                ? 'text-sky-400 border-b-2 border-sky-400'
                : 'hover:text-slate-100'
            }`}
          >
            <CalendarClock className="w-4 h-4" />
            <span>คิวและประวัติ ({jobs.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setLegalPage('privacy')}
            className="hidden md:inline hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            นโยบายความเป็นส่วนตัว
          </button>
          <button
            type="button"
            onClick={() => setLegalPage('data-deletion')}
            className="hidden lg:inline hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            วิธีลบข้อมูล
          </button>
        </nav>

        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || user.email || 'รูปโปรไฟล์ผู้ใช้'}
                referrerPolicy="no-referrer"
                className="w-7 h-7 rounded-full object-cover border border-slate-700 shrink-0"
              />
            ) : (
              <span
                aria-hidden="true"
                className="w-7 h-7 rounded-full bg-gradient-to-br from-[#38BDF8] to-[#8B5CF6] text-slate-950 font-semibold text-xs inline-flex items-center justify-center shrink-0"
              >
                {(user.displayName || user.email || 'A').trim().charAt(0).toUpperCase()}
              </span>
            )}
            <span className="hidden md:inline text-xs font-medium text-slate-200 truncate max-w-[160px]">
              {user.displayName || user.email}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              clearAccountState();
              void signOut(auth);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>ออกจากระบบ</span>
          </button>
        </div>
      </header>

      {toast && (
        <div
          role="status"
          className={`mx-4 mt-3 px-4 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-3 shrink-0 ${
            toast.type === 'error'
              ? 'bg-rose-950/70 border-rose-800 text-rose-200'
              : toast.type === 'success'
                ? 'bg-emerald-950/70 border-emerald-800 text-emerald-200'
                : 'bg-slate-900 border-slate-700 text-slate-200'
          }`}
        >
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-slate-400 hover:text-slate-100 shrink-0"
          >
            ปิด
          </button>
        </div>
      )}

      {activeTab === 'canvas' ? (
        workspace ? (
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
          <div className="flex-1 flex items-center justify-center text-sm text-slate-400">
            กำลังโหลดพื้นที่ทำงาน...
          </div>
        )
      ) : (
        <QueueHistoryView jobs={jobs} onNotify={showToast} />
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
