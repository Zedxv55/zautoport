import type { Express, Request, Response } from 'express';
import { verifyFirebaseBearerToken } from './firebaseAdmin.ts';
import { providerKeys } from './browserConnect.ts';
import { r2ConfigFromEnv, r2Store, type Store } from './objectStore.ts';
import {
  accountKey, adminEmails, clearLimitsCache, clipKey, currentLimits, doneKey, finish, jobKey, LIMITS, readJson,
  type Job,
} from './serverQueue.ts';

// Admin page API. Every route checks the caller's verified email against ADMIN_EMAILS on the server;
// hiding the button in the page is only for looks.

type Json = Record<string, unknown>;
const uidOf = (key: string) => key.split('/')[1] || '';

export function registerAdmin(app: Express, getStore: () => Store | undefined = () => { const c = r2ConfigFromEnv(); return c ? r2Store(c) : undefined; }) {
  const gate = async (req: Request, res: Response, needStore = true) => {
    res.set('Cache-Control', 'no-store');
    let token;
    try { token = await verifyFirebaseBearerToken(req.headers.authorization); }
    catch { res.status(401).json({ error: 'กรุณาเข้าสู่ระบบอีกครั้ง' }); return; }
    const admin = !!token.email && adminEmails().includes(token.email.toLowerCase());
    if (!needStore) { res.json({ admin }); return; }
    if (!admin) { res.status(403).json({ error: 'เฉพาะผู้ดูแล' }); return; }
    const store = getStore();
    return { uid: token.uid, email: token.email, store };
  };
  const guard = (run: (c: { uid: string; email?: string; store?: Store }, req: Request) => Promise<Json>) => async (req: Request, res: Response) => {
    const ctx = await gate(req, res);
    if (!ctx) return;
    try { res.json(await run(ctx, req)); }
    catch (e) { res.status(500).json({ error: e instanceof Error ? e.message.slice(0, 160) : 'ทำรายการไม่สำเร็จ' }); }
  };
  const needStore = (store?: Store): Store => { if (!store) throw new Error('เซิร์ฟเวอร์ยังไม่ได้ตั้งค่าที่เก็บ R2'); return store; };

  // Anyone signed in may ask "am I an admin?" and gets only yes or no.
  app.post('/api/admin/me', async (req, res) => { await gate(req, res, false); });

  app.post('/api/admin/overview', guard(async ({ store }) => {
    const services = {
      facebook: !!providerKeys('facebook'), instagram: !!providerKeys('instagram'), tiktok: !!providerKeys('tiktok'),
      encryptionKey: !!process.env.ENCRYPTION_KEY, r2: !!store, adminEmails: adminEmails().length,
      region: process.env.VERCEL_REGION || '', environment: process.env.VERCEL_ENV || 'local',
      commit: (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7),
    };
    if (!store) return { services, storage: null };
    const [clips, jobs, done, accounts, users] = await Promise.all(['clips/', 'jobs/', 'done/', 'accounts/', 'users/'].map(p => store.list(p)));
    const rows = new Map<string, { uid: string; bytes: number; clips: number; waiting: number; finished: number; accounts: number }>();
    const row = (uid: string) => { if (!rows.has(uid)) rows.set(uid, { uid, bytes: 0, clips: 0, waiting: 0, finished: 0, accounts: 0 }); return rows.get(uid)!; };
    for (const o of clips) { const r = row(uidOf(o.key)); r.bytes += o.size; r.clips += 1; }
    for (const o of jobs) row(uidOf(o.key)).waiting += 1;
    for (const o of done) row(uidOf(o.key)).finished += 1;
    for (const o of accounts) row(uidOf(o.key)).accounts += 1;
    const emails: Record<string, string> = {};
    for (const o of users) emails[uidOf(o.key).replace(/\.json$/, '')] = (await readJson<{ email: string }>(store, o.key))?.email || '';
    const seen = await readJson<{ at: number }>(store, 'locks/cron-seen.json');
    const lock = await readJson<{ until: number }>(store, 'locks/run.json');
    return {
      services,
      queue: { cronSeenAt: seen?.at ?? null, running: !!lock && lock.until > Date.now(), waiting: jobs.length, finished: done.length, accounts: accounts.length },
      storage: {
        clipBytes: clips.reduce((n, o) => n + o.size, 0), clipCount: clips.length,
        freeTierBytes: 10 * 1024 ** 3, limits: await currentLimits(store), defaults: { file: LIMITS.file, perUser: LIMITS.perUser, total: LIMITS.total },
        users: [...rows.values()].map(r => ({ ...r, email: emails[r.uid] || '' })).sort((a, b) => b.bytes - a.bytes),
      },
    };
  }));

  app.post('/api/admin/limits', guard(async ({ store }, req) => {
    const s = needStore(store);
    const g = (v: unknown) => Math.round(Number(v) * 1024 ** 3);
    const next = { file: g(req.body?.fileGB), perUser: g(req.body?.perUserGB), total: g(req.body?.totalGB) };
    const min = 10 * 1024 ** 2;
    if (![next.file, next.perUser, next.total].every(Number.isFinite) || next.file < min) throw new Error('ตัวเลขไม่ถูกต้อง');
    if (next.file > 5 * 1024 ** 3 || next.perUser < next.file || next.total < next.perUser || next.total > 50 * 1024 ** 3) {
      throw new Error('ต้องเป็น คลิปละ ≤ 5 GB, ต่อผู้ใช้ ≥ คลิปละ, ทั้งหมด ≥ ต่อผู้ใช้ และไม่เกิน 50 GB');
    }
    await s.put('settings/limits.json', JSON.stringify(next));
    clearLimitsCache();
    return { limits: next };
  }));

  // Deleting. `scope` says how far it reaches; the page asks the admin to confirm first.
  app.post('/api/admin/delete', guard(async ({ store }, req) => {
    const s = needStore(store);
    const action = String(req.body?.action || '');
    const uid = String(req.body?.uid || '');
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid) && action.startsWith('user-')) throw new Error('ไม่พบผู้ใช้');
    let removed = 0;
    const del = async (keys: string[]) => { for (const k of keys) { await s.delete(k); removed += 1; } };
    if (action === 'user-clips' || action === 'user-all') {
      for (const o of await s.list(`jobs/${uid}/`)) {
        const job = await readJson<Job>(s, o.key);
        if (job) { job.status = 'cancelled'; await finish(s, job); removed += 1; }
      }
      await del((await s.list(`clips/${uid}/`)).map(o => o.key));
    }
    if (action === 'user-accounts' || action === 'user-all') await del((await s.list(`accounts/${uid}/`)).map(o => o.key));
    if (action === 'user-history' || action === 'user-all') await del((await s.list(`done/${uid}/`)).map(o => o.key));
    if (action === 'history') await del((await s.list('done/')).map(o => o.key));
    if (action === 'orphans') {
      const waiting = new Set((await s.list('jobs/')).map(o => o.key.replace(/^jobs\//, '').replace(/\.json$/, '')));
      await del((await s.list('clips/')).filter(o => !waiting.has(o.key.replace(/^clips\//, ''))).map(o => o.key));
    }
    if (!['user-clips', 'user-accounts', 'user-history', 'user-all', 'history', 'orphans'].includes(action)) throw new Error('คำสั่งไม่ถูกต้อง');
    return { removed };
  }));
}

export { clipKey, doneKey, jobKey, accountKey };
