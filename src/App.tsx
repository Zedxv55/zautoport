import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { AlertTriangle, CalendarClock, CheckCircle2, Clapperboard, Info, LogOut, X } from 'lucide-react';
import { auth } from './lib/firebase';
import { isAdmin as checkAdmin } from './lib/adminApi';
import { AuthScreen, EmailVerificationGate, type LegalPageKind } from './components/AuthScreen';
import { AutoportLogo } from './components/AutoportLogo';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PlaneIcon, Sky, bangkokMinutes } from './components/Sky';
import type {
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

// Big screens load on demand, so the login page does not wait for the node canvas (about a quarter of the code).
const loadWorkspace = () => import('./components/NodeWorkspace');
const NodeWorkspace = lazy(() => loadWorkspace().then(m => ({ default: m.NodeWorkspace })));
const QueueHistoryView = lazy(() => import('./components/QueueHistoryView').then(m => ({ default: m.QueueHistoryView })));
const AdminPage = lazy(() => import('./components/AdminPage').then(m => ({ default: m.AdminPage })));
const LegalPage = lazy(() => import('./components/LegalPages').then(m => ({ default: m.LegalPage })));

function getInitialLegalRoute(): LegalPageKind | null {
  const path = window.location.pathname;
  if (path === '/privacy') return 'privacy';
  if (path === '/terms') return 'terms';
  if (path === '/data-deletion') return 'data-deletion';
  return null;
}

/** Grey shapes where the canvas will appear, so the page does not jump when it loads. */
function WorkspaceSkeleton() {
  const block = 'rounded-3xl bg-white/60 animate-pulse';
  return (
    <Sky minutes={bangkokMinutes()} className="relative flex-1 min-h-0 min-w-0 w-full" >
      <div role="status" aria-label="กำลังโหลด" className="absolute inset-0 flex gap-4 p-4 pt-[100px]">
        <div className="hidden lg:flex flex-1 items-center justify-between gap-6">
          <div className="space-y-6"><div className={block + ' w-[270px] h-36'} /><div className={block + ' w-[270px] h-36'} /></div>
          <div className={block + ' w-[470px] h-[420px]'} />
          <div className="space-y-6"><div className={block + ' w-[270px] h-36'} /><div className={block + ' w-[270px] h-36'} /></div>
        </div>
        <div className="flex-1 lg:flex-none lg:w-[350px] space-y-4"><div className={block + ' h-64'} /><div className={block + ' h-40'} /></div>
      </div>
    </Sky>
  );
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

  const [activeTab, setActiveTab] = useState<'canvas' | 'queue' | 'admin'>('canvas');
  const [legalPage, setLegalPage] = useState<LegalPageKind | null>(getInitialLegalRoute);

  const [workspace, setWorkspace] = useState<WorkspaceDoc | null>(null);
  const [videos, setVideos] = useState<VideoAssetDoc[]>([]);
  const [jobs, setJobs] = useState<PostJobDoc[]>([]);
  const [toast, setToast] = useState<{ type: 'info' | 'error' | 'success'; text: string } | null>(
    null,
  );

  const showToast = useCallback((msg: { type: 'info' | 'error' | 'success'; text: string }) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => onAuthStateChanged(auth, next => {
    setWorkspace(next ? createDefaultWorkspace(next.uid) : null);
    setVideos([]);
    setJobs([]);
    setToast(null);
    setActiveTab('canvas');
    setUser(next);
    setAuthReady(true);
  }), []);

  const handleSaveWorkspace = useCallback((patch: Partial<WorkspaceDoc>) => {
    setWorkspace(prev => prev ? { ...prev, ...patch } : null);
  }, []);

  const recordUpload = useCallback((job: PostJobDoc) => {
    if (user && user.uid === job.ownerId && auth.currentUser?.uid === user.uid) {
      setJobs(prev => prev.some(j => j.id === job.id) ? prev : [job, ...prev]);
    }
  }, [user]);

  // Only decides whether the "แก้ไข" button shows. The server checks the email again on every admin call.
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    setIsAdmin(false);
    if (!user?.emailVerified) return;
    let dead = false;
    void checkAdmin().then(yes => { if (!dead) setIsAdmin(yes); });
    return () => { dead = true; };
  }, [user]);

  // While someone is on the login page, fetch the canvas code in the background so signing in feels instant.
  useEffect(() => {
    if (!authReady || user) return;
    const idle = window.requestIdleCallback ?? ((fn: () => void) => window.setTimeout(fn, 2500));
    idle(() => { void loadWorkspace(); });
  }, [authReady, user]);

  const updateJob = useCallback((id: string, patch: Partial<PostJobDoc>) => {
    setJobs(prev => prev.map(j => j.id === id ? { ...j, ...patch } : j));
  }, []);
  const cancelQueued = useRef<(jobId: string) => void>(() => {});
  const registerQueue = useCallback((cancel: (jobId: string) => void) => { cancelQueued.current = cancel; }, []);

  if (legalPage) {
    return (
      <Suspense fallback={<LoadingSky />}>
        <LegalPage
          kind={legalPage}
          onBack={() => {
            setLegalPage(null);
            if (window.location.pathname !== '/') {
              window.history.pushState({}, '', '/');
            }
          }}
        />
      </Suspense>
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
          {isAdmin && (
            <button
              type="button"
              aria-current={activeTab === 'admin' ? 'page' : undefined}
              onClick={() => setActiveTab(activeTab === 'admin' ? 'canvas' : 'admin')}
              className={`min-h-11 px-4 rounded-xl font-display text-[15px] transition-colors ${
                activeTab === 'admin' ? 'bg-ink text-white' : 'bg-sun text-ink hover:brightness-95'
              }`}
            >
              แก้ไข
            </button>
          )}
          <button
            type="button"
            aria-label="ออกจากระบบ"
            title="ออกจากระบบ"
            onClick={() => {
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
          <Suspense fallback={<WorkspaceSkeleton />}>
          <NodeWorkspace
            uid={user.uid}
            workspace={workspace}
            onSaveWorkspace={handleSaveWorkspace}
            key={user.uid}
            onUploaded={recordUpload}
            onJobUpdate={updateJob}
            onQueueControls={registerQueue}
            videos={videos}
            setVideos={setVideos}
            jobs={jobs}
            onNotify={showToast}
            onNavigateQueue={() => setActiveTab('queue')}
          />
          </Suspense>
        ) : (
          <div className="flex-1">
            <LoadingSky />
          </div>
        )}
      </div>
      {activeTab === 'admin' && isAdmin && (
        <Suspense fallback={<div role="status" aria-label="กำลังโหลด" className="flex-1 bg-ink pt-[92px]"><div className="max-w-4xl mx-auto p-6"><div className="h-40 rounded-3xl bg-white/10 animate-pulse" /></div></div>}>
          <AdminPage onBack={() => setActiveTab('canvas')} />
        </Suspense>
      )}
      {activeTab === 'queue' && (
        <Suspense fallback={<div role="status" aria-label="กำลังโหลด" className="flex-1 bg-ink pt-[92px]"><div className="max-w-5xl mx-auto p-6 space-y-3">{[0, 1, 2].map(i => <div key={i} className="h-16 rounded-2xl bg-white/10 animate-pulse" />)}</div></div>}>
          <QueueHistoryView
            jobs={jobs}
            videos={videos}
            onCompose={() => setActiveTab('canvas')}
            onCancel={(id) => cancelQueued.current(id)}
          />
        </Suspense>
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
