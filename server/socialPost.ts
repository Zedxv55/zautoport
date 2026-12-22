import express, { type Express, type Request, type Response } from 'express';
import { decryptSecret } from './crypto.ts';
import { verifyFirebaseBearerToken } from './firebaseAdmin.ts';
import { refreshPlatformAccessToken } from './oauth.ts';
import { providerKeys } from './browserConnect.ts';
import { encryptSecret } from './crypto.ts';
import { call, digits, json, Problem, type Data, type Session } from './platformCall.ts';
import { startTikTokUpload, tikTokStatus } from './tiktokPost.ts';

// Posting for accounts connected in this browser tab. The token travels as an encrypted
// session held by the tab; nothing is stored. Video bytes go straight from the browser to
// Facebook and TikTok. Instagram blocks browser uploads, so its bytes pass through in pieces.
export function registerSocialPost(app: Express) {
  function route(path: string, platform: string, run: (s: Session, req: Request) => Promise<object>, ...parsers: express.RequestHandler[]) {
    app.post('/api/social/' + platform + '/' + path, ...parsers, async (req: Request, res: Response) => {
      res.set('Cache-Control', 'no-store');
      let uid: string;
      try { uid = (await verifyFirebaseBearerToken(req.headers.authorization)).uid; }
      catch { return void res.status(401).json({ error: 'กรุณาเข้าสู่ระบบอีกครั้ง' }); }
      let session: Session;
      try {
        session = JSON.parse(decryptSecret(String(req.get('x-session') || req.body?.session || '')));
        if (session.uid !== uid || session.p !== platform || !(session.expires > Date.now())) throw Error();
      } catch {
        return void res.status(401).json({ error: 'สิทธิ์ของบัญชีหมดอายุ กรุณาเชื่อมบัญชีใหม่' });
      }
      try { res.json(await run(session, req)); }
      catch (e) {
        const known = e instanceof Problem ? e : undefined;
        res.status(known?.status || 502).json({
          error: known?.message || 'ติดต่อแพลตฟอร์มไม่สำเร็จ',
          uncertain: known ? known.uncertain : path === 'publish',
        });
      }
    });
  }

  // TikTok access tokens last a day. The refresh token lasts a year and lives only inside the encrypted session.
  app.post('/api/social/tiktok/renew', async (req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    try {
      const uid = (await verifyFirebaseBearerToken(req.headers.authorization)).uid;
      const old: Session = JSON.parse(decryptSecret(String(req.body?.session || '')));
      if (old.uid !== uid || old.p !== 'tiktok' || !old.r || !(old.rx && old.rx > Date.now())) throw Error();
      const keys = providerKeys('tiktok');
      if (!keys) throw Error();
      const fresh = await refreshPlatformAccessToken('tiktok', keys.id, keys.secret, old.token, old.r);
      const rx = old.rx;
      const session = encryptSecret(JSON.stringify({ ...old, token: fresh.accessToken, expires: fresh.expiresAtMs, r: fresh.refreshToken, rx }));
      res.json({ session, expires: fresh.expiresAtMs });
    } catch {
      res.status(401).json({ error: 'ต่ออายุสิทธิ์ TikTok ไม่ได้ กรุณาเชื่อมบัญชีใหม่' });
    }
  });

  route('token', 'facebook', async (s, req) => {
    const token = s.pageTokens?.[String(req.body.pageId)];
    if (!token) throw new Problem('ไม่มีสิทธิ์โพสต์ลงเพจที่เลือก กรุณาเชื่อมบัญชีใหม่');
    return { token };
  });

  const graph = 'https://graph.facebook.com/v22.0/';
  route('start', 'instagram', async (s, req) => {
    const data = await call(graph + encodeURIComponent(s.accountId) + '/media', json(s.token, {
      media_type: 'REELS', upload_type: 'resumable', share_to_feed: true,
      caption: String(req.body.caption || '').slice(0, 2200),
    }));
    return { containerId: digits(data.id) };
  });
  route('chunk', 'instagram', async (s, req) => {
    const bytes = req.body as Buffer;
    if (!Buffer.isBuffer(bytes) || !bytes.length) throw new Problem('ไม่มีข้อมูลวิดีโอ');
    await call('https://rupload.facebook.com/ig-api-upload/v22.0/' + digits(req.get('x-container')), {
      method: 'POST',
      headers: { Authorization: 'OAuth ' + s.token, offset: digits(req.get('x-offset')), file_size: digits(req.get('x-size')) },
      body: new Uint8Array(bytes),
    });
    return { ok: true };
  }, express.raw({ type: 'application/octet-stream', limit: '4mb' }));
  route('publish', 'instagram', async (s, req) => {
    const id = digits(req.body.containerId);
    const auth = { headers: { Authorization: 'Bearer ' + s.token } };
    let status: Data;
    // A failed status check happens before publishing, so retrying is safe.
    try { status = await call(graph + id + '?fields=status_code,status', auth); }
    catch (e) { throw new Problem((e as Error).message, 502); }
    if (status.status_code === 'IN_PROGRESS') return { pending: true };
    if (status.status_code !== 'FINISHED') throw new Problem('Instagram ประมวลผลคลิปไม่สำเร็จ (' + (status.status || status.status_code) + ')');
    let posted: Data;
    try { posted = await call(graph + encodeURIComponent(s.accountId) + '/media_publish', json(s.token, { creation_id: id })); }
    catch (e) { throw new Problem((e as Error).message + ' ตรวจใน Instagram ก่อนส่งซ้ำ', 502, true); }
    const link = await call(graph + encodeURIComponent(String(posted.id)) + '?fields=permalink', auth).catch((): Data => ({}));
    return { id: String(posted.id), url: link.permalink || 'https://www.instagram.com/' };
  });

  const tiktok = 'https://open.tiktokapis.com/v2/post/publish/';
  route('start', 'tiktok', async (s, req) => {
    const out = await startTikTokUpload(s.token, {
      size: Number(req.body.size), durationSec: Number(req.body.duration), caption: String(req.body.caption || ''), options: req.body.options || {},
    });
    return out;
  });
  route('status', 'tiktok', async (s, req) => tikTokStatus(s.token, String(req.body.publishId)));
}
