import { randomUUID } from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { decryptSecret, encryptSecret } from './crypto.ts';
import { verifyFirebaseBearerToken } from './firebaseAdmin.ts';
import { providerKeys } from './browserConnect.ts';
import { refreshPlatformAccessToken } from './oauth.ts';
import { call, digits, json, Problem, type Data, type Session } from './platformCall.ts';
import { startTikTokUpload, tikTokStatus } from './tiktokPost.ts';
import { r2ConfigFromEnv, r2Store, type Store } from './objectStore.ts';
import { timedFetch } from './http.ts';

// Posts that wait on the server, so Instagram and TikTok go out even when no browser is open.
// Only admins may use it (ADMIN_EMAILS), and the clip store is capped, so strangers cannot fill it.
// Everything lives in the bucket: clips/ (video), jobs/ (waiting), done/ (finished), accounts/ (encrypted logins).

export type JobStatus = 'waiting' | 'working' | 'done' | 'failed' | 'cancelled';
export interface Job {
  id: string; uid: string; nodeKey: string; platform: 'instagram' | 'tiktok';
  fileName: string; mimeType: string; size: number; durationSec: number;
  caption: string; options: Data; dueAt: number;
  status: JobStatus; state: Data; resultId?: string; resultUrl?: string; error?: string; uncertain?: boolean;
  createdAt: number; updatedAt: number;
}

export const LIMITS = { file: 1024 ** 3, perUser: 3 * 1024 ** 3, total: 8 * 1024 ** 3, instagram: 300 * 1024 ** 2 };
export type Limits = Pick<typeof LIMITS, 'file' | 'perUser' | 'total'>;

let limitsCache: { at: number; value: Limits } | undefined;
export const clearLimitsCache = () => { limitsCache = undefined; };
/** The caps in force: the admin's saved numbers, or the defaults. Re-read every 30 s. */
export async function currentLimits(store: Store): Promise<Limits> {
  if (limitsCache && Date.now() - limitsCache.at < 30000) return limitsCache.value;
  const saved = await store.get('settings/limits.json').then(t => (t ? JSON.parse(t) : {}), () => ({}));
  const num = (v: unknown, d: number) => (Number.isFinite(v) && (v as number) > 0 ? (v as number) : d);
  const value = { file: num(saved.file, LIMITS.file), perUser: num(saved.perUser, LIMITS.perUser), total: num(saved.total, LIMITS.total) };
  limitsCache = { at: Date.now(), value };
  return value;
}
const gb = (bytes: number) => Math.round(bytes / 1024 ** 3 * 100) / 100 + ' GB';
const VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'];
export const clipKey = (uid: string, id: string) => `clips/${uid}/${id}`;
export const jobKey = (uid: string, id: string) => `jobs/${uid}/${id}.json`;
export const doneKey = (uid: string, id: string) => `done/${uid}/${id}.json`;
const safe = (nodeKey: string) => nodeKey.replace(/[^a-z0-9]/gi, '_');
export const accountKey = (uid: string, nodeKey: string) => `accounts/${uid}/${safe(nodeKey)}.json`;

export const adminEmails = (env: NodeJS.ProcessEnv = process.env) =>
  (env.ADMIN_EMAILS || '').split(/[,\s]+/).map(e => e.trim().toLowerCase()).filter(Boolean);

type Account = { session: string; platform: string; nodeKey: string; updatedAt: number };
export const readJson = async <T,>(store: Store, key: string) => {
  const text = await store.get(key);
  return text ? JSON.parse(text) as T : null;
};

function openSession(blob: string, uid: string, platform: string): Session {
  const s = JSON.parse(decryptSecret(blob)) as Session;
  if (s.uid !== uid || s.p !== platform) throw new Problem('บัญชีไม่ตรงกับผู้ใช้');
  return s;
}

/** A TikTok account past its day renews from its refresh token. The renewed login is saved back. */
async function liveSession(store: Store, job: Job): Promise<Session> {
  const key = accountKey(job.uid, job.nodeKey);
  const account = await readJson<Account>(store, key);
  if (!account) throw new Problem('บัญชีนี้ถูกถอดออกจากเซิร์ฟเวอร์แล้ว กรุณาตั้งคิวใหม่');
  let s = openSession(account.session, job.uid, job.platform);
  if (s.expires > Date.now() + 120000) return s;
  if (job.platform === 'tiktok' && s.r && s.rx && s.rx > Date.now()) {
    const keys = providerKeys('tiktok');
    if (!keys) throw new Problem('เซิร์ฟเวอร์ยังไม่ได้เปิดการเชื่อม TikTok');
    const fresh = await refreshPlatformAccessToken('tiktok', keys.id, keys.secret, s.token, s.r);
    s = { ...s, token: fresh.accessToken, expires: fresh.expiresAtMs, r: fresh.refreshToken };
    await store.put(key, JSON.stringify({ ...account, session: encryptSecret(JSON.stringify(s)), updatedAt: Date.now() }));
    return s;
  }
  if (s.expires > Date.now()) return s;
  throw new Problem('สิทธิ์บัญชีหมดอายุ กรุณาเชื่อมใหม่แล้วตั้งคิวอีกครั้ง');
}

export const finish = async (store: Store, job: Job) => {
  job.updatedAt = Date.now();
  await store.put(doneKey(job.uid, job.id), JSON.stringify(job));
  await store.delete(jobKey(job.uid, job.id));
  await store.delete(clipKey(job.uid, job.id));
};

/** Does the next piece of one job. Returns when it must wait for a platform or runs out of time. */
export async function step(store: Store, job: Job, deadline: number): Promise<void> {
  const s = await liveSession(store, job);
  const key = clipKey(job.uid, job.id);

  if (job.platform === 'instagram') {
    const graph = 'https://graph.facebook.com/v22.0/';
    const auth = { headers: { Authorization: 'Bearer ' + s.token } };
    if (!job.state.containerId) {
      const data = await call(graph + encodeURIComponent(s.accountId) + '/media', json(s.token, {
        media_type: 'REELS', share_to_feed: true, video_url: await store.presignGet(key, 6 * 3600),
        caption: job.caption.slice(0, 2200),
      }));
      job.state = { containerId: digits(data.id), startedAt: Date.now() };
      return;
    }
    const status = await call(graph + job.state.containerId + '?fields=status_code,status', auth);
    if (status.status_code === 'IN_PROGRESS') {
      if (Date.now() - job.state.startedAt > 40 * 60000) throw new Problem('Instagram ประมวลผลคลิปนานเกินไป');
      return;
    }
    if (status.status_code !== 'FINISHED') throw new Problem('Instagram ประมวลผลคลิปไม่สำเร็จ (' + (status.status || status.status_code) + ')');
    let posted: Data;
    try { posted = await call(graph + encodeURIComponent(s.accountId) + '/media_publish', json(s.token, { creation_id: job.state.containerId })); }
    catch (e) { throw new Problem((e as Error).message + ' ตรวจใน Instagram ก่อนส่งซ้ำ', 502, true); }
    const link = await call(graph + encodeURIComponent(String(posted.id)) + '?fields=permalink', auth).catch((): Data => ({}));
    job.status = 'done';
    job.resultId = String(posted.id);
    job.resultUrl = link.permalink || 'https://www.instagram.com/';
    return;
  }

  // TikTok: the file goes up in pieces. Progress is saved, so a later run carries on where this one stopped.
  if (!job.state.publishId) {
    const init = await startTikTokUpload(s.token, { size: job.size, durationSec: job.durationSec, caption: job.caption, options: job.options });
    job.state = { ...init, next: 0, startedAt: Date.now() };
  }
  if (job.state.next < job.state.ranges.length) {
    if (Date.now() - job.state.startedAt > 50 * 60000) throw new Problem('ลิงก์อัปโหลดของ TikTok หมดอายุ กรุณาตั้งคิวใหม่');
    while (job.state.next < job.state.ranges.length && Date.now() < deadline) {
      const { start, end } = job.state.ranges[job.state.next];
      const piece = await store.range(key, start, end);
      const res = await timedFetch(job.state.uploadUrl, {
        method: 'PUT', body: Buffer.from(piece),
        headers: { 'Content-Type': job.mimeType, 'Content-Range': `bytes ${start}-${end}/${job.size}` },
      }, 55000);
      if (!res.ok) throw new Problem('TikTok ไม่รับไฟล์คลิป (' + res.status + ')');
      job.state.next += 1;
    }
    return;
  }
  const result = await tikTokStatus(s.token, job.state.publishId);
  if ('pending' in result) {
    if (Date.now() - job.state.startedAt > 90 * 60000) throw new Problem('TikTok ประมวลผลนานเกินไป ตรวจในแอป TikTok ก่อนส่งซ้ำ', 502, true);
    return;
  }
  job.status = 'done';
  job.resultId = result.id;
  job.resultUrl = result.url;
}

export async function runQueue(store: Store, budgetMs = 45000, now = Date.now()) {
  const deadline = now + budgetMs;
  const lock = await readJson<{ until: number }>(store, 'locks/run.json');
  if (lock && lock.until > now) return { skipped: true, ran: 0 };
  await store.put('locks/run.json', JSON.stringify({ until: now + budgetMs + 10000 }));
  let ran = 0;
  try {
    const keys = (await store.list('jobs/')).map(o => o.key).filter(k => k.endsWith('.json'));
    const jobs = (await Promise.all(keys.map(k => readJson<Job>(store, k)))).filter((j): j is Job => !!j)
      .filter(j => (j.status === 'waiting' || j.status === 'working') && j.dueAt <= now)
      .sort((a, b) => a.dueAt - b.dueAt);
    for (const job of jobs) {
      if (Date.now() >= deadline) break;
      job.status = 'working' as JobStatus;
      try { await step(store, job, deadline); }
      catch (e) {
        job.status = 'failed';
        job.error = e instanceof Error ? e.message : 'ส่งไม่สำเร็จ';
        job.uncertain = e instanceof Problem ? e.uncertain : false;
      }
      ran += 1;
      // A cancel pressed during the step wins over what the step found.
      const latest = await readJson<Job>(store, jobKey(job.uid, job.id));
      if (!latest || latest.status === 'cancelled') { await store.delete(clipKey(job.uid, job.id)); continue; }
      job.updatedAt = Date.now();
      if ((job.status as JobStatus) === 'done' || (job.status as JobStatus) === 'failed') await finish(store, job);
      else await store.put(jobKey(job.uid, job.id), JSON.stringify(job));
    }
    for (const o of await store.list('done/')) {
      if (now - o.lastModified > 14 * 86400000) await store.delete(o.key);
    }
  } finally {
    await store.put('locks/run.json', JSON.stringify({ until: 0 }));
  }
  return { skipped: false, ran };
}

const view = (j: Job) => ({
  id: j.id, nodeKey: j.nodeKey, platform: j.platform, fileName: j.fileName, mimeType: j.mimeType, size: j.size,
  durationSec: j.durationSec, caption: j.caption, dueAt: j.dueAt, status: j.status,
  resultId: j.resultId, resultUrl: j.resultUrl, error: j.error, uncertain: j.uncertain,
});

export function registerServerQueue(app: Express, getStore: () => Store | undefined = () => { const c = r2ConfigFromEnv(); return c ? r2Store(c) : undefined; }) {
  const gate = async (req: Request, res: Response): Promise<{ uid: string; email?: string; store: Store } | undefined> => {
    res.set('Cache-Control', 'no-store');
    let token;
    try { token = await verifyFirebaseBearerToken(req.headers.authorization); }
    catch { res.status(401).json({ error: 'กรุณาเข้าสู่ระบบอีกครั้ง' }); return; }
    const store = getStore();
    const admin = !!token.email && adminEmails().includes(token.email.toLowerCase());
    if (req.path === '/api/queue/status') { res.json({ enabled: !!store && admin }); return; }
    if (!store) { res.status(503).json({ error: 'เซิร์ฟเวอร์ยังไม่ได้เปิดที่เก็บคลิป' }); return; }
    if (!admin) { res.status(403).json({ error: 'ที่เก็บคลิปบนเซิร์ฟเวอร์ใช้ได้เฉพาะผู้ดูแล' }); return; }
    return { uid: token.uid, email: token.email, store };
  };
  const guard = (run: (ctx: { uid: string; email?: string; store: Store }, req: Request) => Promise<object>) => async (req: Request, res: Response) => {
    const ctx = await gate(req, res);
    if (!ctx) return;
    try { res.json(await run(ctx, req)); }
    catch (e) {
      const known = e instanceof Problem ? e : undefined;
      res.status(known?.status || 500).json({ error: known?.message || 'ทำรายการไม่สำเร็จ' });
    }
  };

  app.post('/api/queue/status', async (req, res) => { await gate(req, res); });

  app.post('/api/queue/upload-url', guard(async ({ uid, email, store }, req) => {
    const size = Number(req.body?.size);
    const mime = String(req.body?.mimeType || '');
    const limits = await currentLimits(store);
    if (!Number.isSafeInteger(size) || size <= 0 || size > limits.file) throw new Problem('คลิปต้องไม่ว่างและไม่เกิน ' + gb(limits.file));
    if (!VIDEO_TYPES.includes(mime)) throw new Problem('รองรับ MP4, MOV และ WebM');
    const all = await store.list('clips/');
    const mine = all.filter(o => o.key.startsWith(`clips/${uid}/`)).reduce((n, o) => n + o.size, 0);
    if (mine + size > limits.perUser) throw new Problem('ที่เก็บของคุณเต็ม (สูงสุด ' + gb(limits.perUser) + ') รอให้คลิปในคิวโพสต์ก่อน');
    if (all.reduce((n, o) => n + o.size, 0) + size > limits.total) throw new Problem('ที่เก็บของเซิร์ฟเวอร์เต็ม ลองใหม่ภายหลัง');
    if (email) await store.put(`users/${uid}.json`, JSON.stringify({ email, at: Date.now() })); // lets the admin page show who owns what
    const id = randomUUID().replace(/-/g, '');
    return { id, url: await store.presignPut(clipKey(uid, id), 3600) };
  }));

  app.post('/api/queue/jobs', guard(async ({ uid, store }, req) => {
    const b = req.body || {};
    const id = String(b.id || '');
    if (!/^[a-f0-9]{32}$/.test(id)) throw new Problem('รหัสคลิปไม่ถูกต้อง');
    const platform = b.platform;
    if (platform !== 'instagram' && platform !== 'tiktok') throw new Problem('ใช้ได้กับ Instagram และ TikTok');
    const nodeKey = String(b.nodeKey || '');
    if (!new RegExp('^' + platform + '(#\\d{1,3})?$').test(nodeKey)) throw new Problem('การ์ดปลายทางไม่ถูกต้อง');
    const dueAt = Number(b.dueAt);
    if (!Number.isFinite(dueAt)) throw new Problem('เวลาไม่ถูกต้อง');
    const head = await store.head(clipKey(uid, id));
    if (!head) throw new Problem('ยังไม่พบคลิปที่อัปโหลด กรุณาอัปโหลดใหม่');
    if (await store.head(jobKey(uid, id))) throw new Problem('คลิปนี้อยู่ในคิวแล้ว');
    if (platform === 'instagram' && head.size > LIMITS.instagram) throw new Problem('Instagram รับคลิปไม่เกิน 300 MB');
    const s = openSession(String(b.session || ''), uid, platform);
    if (Math.max(s.expires, s.rx || 0) <= Date.now()) throw new Problem('สิทธิ์บัญชีหมดอายุ กรุณาเชื่อมใหม่');
    const o = (b.options || {}) as Data;
    if (platform === 'tiktok' && (!o.tiktokPrivacyLevel || !o.tiktokTermsAccepted)) throw new Problem('เลือกความเป็นส่วนตัวและยอมรับเงื่อนไข TikTok ก่อน');
    await store.put(accountKey(uid, nodeKey), JSON.stringify({ session: String(b.session), platform, nodeKey, updatedAt: Date.now() } satisfies Account));
    const job: Job = {
      id, uid, nodeKey, platform, fileName: String(b.fileName || 'clip').slice(0, 200), mimeType: String(b.mimeType || 'video/mp4'),
      size: head.size, durationSec: Number(b.durationSec) || 0, caption: String(b.caption || '').slice(0, 2200),
      options: o, dueAt, status: 'waiting', state: {}, createdAt: Date.now(), updatedAt: Date.now(),
    };
    await store.put(jobKey(uid, id), JSON.stringify(job));
    return { job: view(job) };
  }));

  // Waiting jobs always come back. Finished ones come one page at a time (newest first), and only the
  // page asked for is read, so the cost no longer grows with the whole history.
  app.post('/api/queue/list', guard(async ({ uid, store }, req) => {
    const limit = Math.min(100, Math.max(1, Math.floor(Number(req.body?.limit)) || 30));
    const before = Number(req.body?.before) || Infinity;
    const active = (await store.list(`jobs/${uid}/`)).slice(0, 200);
    const finished = (await store.list(`done/${uid}/`)).filter(o => o.lastModified < before)
      .sort((a, b) => b.lastModified - a.lastModified);
    const page = finished.slice(0, limit);
    const keys = [...(before === Infinity ? active : []), ...page].map(o => o.key);
    const jobs = (await Promise.all(keys.map(k => readJson<Job>(store, k)))).filter((j): j is Job => !!j);
    return {
      jobs: jobs.sort((a, b) => b.createdAt - a.createdAt).map(view),
      nextBefore: finished.length > limit ? page[page.length - 1].lastModified : null,
    };
  }));

  app.post('/api/queue/cancel', guard(async ({ uid, store }, req) => {
    const id = String(req.body?.id || '');
    if (!/^[a-f0-9]{32}$/.test(id)) throw new Problem('รหัสไม่ถูกต้อง');
    const job = await readJson<Job>(store, jobKey(uid, id));
    if (!job) throw new Problem('ไม่พบงานนี้ หรือโพสต์ไปแล้ว', 404);
    job.status = 'cancelled';
    await store.put(jobKey(uid, id), JSON.stringify(job));
    await finish(store, job);
    return { ok: true };
  }));

  // Removes a stored login and every waiting post that used it.
  app.post('/api/queue/forget', guard(async ({ uid, store }, req) => {
    const nodeKey = String(req.body?.nodeKey || '');
    await store.delete(accountKey(uid, nodeKey));
    for (const o of await store.list(`jobs/${uid}/`)) {
      const job = await readJson<Job>(store, o.key);
      if (job?.nodeKey === nodeKey) { job.status = 'cancelled'; await finish(store, job); }
    }
    return { ok: true };
  }));

  // Pinged every minute by a free scheduler. Safe to call by anyone: it only runs jobs that are already due,
  // and a lock keeps two runs from overlapping.
  app.post('/api/queue/run', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const store = getStore();
    if (!store) return void res.status(503).json({ error: 'not configured' });
    try {
      // Remember when the scheduler last knocked, so a stopped scheduler is easy to spot.
      const ua = (req.get('user-agent') || '').slice(0, 60);
      if (req.get('cf-worker') || /cloudflare/i.test(ua)) await store.put('locks/cron-seen.json', JSON.stringify({ at: Date.now(), ua }));
      else await store.put('locks/last-caller.json', JSON.stringify({ at: Date.now(), ua, cf: req.get('cf-worker') || '' }));
      const seen = await readJson<{ at: number }>(store, 'locks/cron-seen.json');
      res.json({ ...(await runQueue(store)), cronSeenAt: seen?.at ?? null, lastCaller: await readJson(store, 'locks/last-caller.json') });
    } catch (e) { console.error('queue run failed', e); res.status(500).json({ error: 'run failed', detail: e instanceof Error ? e.message.slice(0, 120) : '' }); }
  });
}
