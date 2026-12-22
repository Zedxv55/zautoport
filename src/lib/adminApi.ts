import { auth } from './firebase';

export interface AdminOverview {
  services: {
    facebook: boolean; instagram: boolean; tiktok: boolean; encryptionKey: boolean; r2: boolean;
    adminEmails: number; region: string; environment: string; commit: string;
  };
  queue?: { cronSeenAt: number | null; running: boolean; waiting: number; finished: number; accounts: number };
  storage: null | {
    clipBytes: number; clipCount: number; freeTierBytes: number;
    limits: { file: number; perUser: number; total: number };
    defaults: { file: number; perUser: number; total: number };
    waitingClips: number; waitingBytes: number; orphanClips: number; orphanBytes: number;
    users: Array<{ uid: string; email: string; bytes: number; clips: number; waiting: number; finished: number; accounts: number }>;
  };
}

async function post<T = any>(path: string, body: object = {}): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch('/api/admin/' + path, {
    method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(30000),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'ติดต่อเซิร์ฟเวอร์ไม่สำเร็จ');
  return data;
}

/** Only used to decide whether to show the button. The server checks again on every admin call. */
export const isAdmin = () => post<{ admin: boolean }>('me').then(d => !!d.admin, () => false);
export const getOverview = () => post<AdminOverview>('overview');
export const saveLimits = (fileGB: number, perUserGB: number, totalGB: number) => post('limits', { fileGB, perUserGB, totalGB });
export type DeleteAction = 'user-clips' | 'user-accounts' | 'user-history' | 'user-all' | 'history' | 'orphans';
export const deleteData = (action: DeleteAction, uid?: string) => post<{ removed: number }>('delete', { action, uid });

export interface ArchiveItem {
  uid: string; id: string; size: number; url: string; name: string; mimeType: string; createdAt: number;
  job: null | { platform: string; nodeKey: string; caption: string; options: unknown; dueAt: number; status: string };
}
export const archivePlan = (scope: 'orphans' | 'all') => post<{ items: ArchiveItem[] }>('archive/plan', { scope });
export const archiveConfirm = (uid: string, id: string, size: number) => post<{ freed: number }>('archive/confirm', { uid, id, size });
