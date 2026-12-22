import { auth } from './firebase';
import type { PlatformId, PlatformOptions, TikTokCreatorInfo, FacebookPageSummary } from '../types/autoport';

export type SocialPlatform = Exclude<PlatformId, 'youtube'>;
export type SocialSession = {
  session: string; accountName: string; accountId: string; accountAvatar: string; expires: number; renewUntil?: number;
  pages: FacebookPageSummary[]; selectedPageId: string; creatorInfo: TikTokCreatorInfo;
};
export class SocialError extends Error {
  uncertain: boolean;
  constructor(message: string, uncertain = false) { super(message); this.uncertain = uncertain; }
}

async function api(path: string, init: { body: BodyInit; headers: Record<string, string> }, signal: AbortSignal) {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch('/api/social/' + path, {
    method: 'POST', body: init.body, signal: AbortSignal.any([signal, AbortSignal.timeout(120000)]),
    headers: { ...init.headers, Authorization: 'Bearer ' + token },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new SocialError(data.error || 'ส่งคลิปไม่สำเร็จ', !!data.uncertain);
  return data;
}
const send = (path: string, body: object, signal: AbortSignal) =>
  api(path, { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }, signal);

async function waitFor(path: string, body: object, signal: AbortSignal) {
  for (let i = 0; i < 60; i += 1) {
    const data = await send(path, body, signal);
    if (!data.pending) return data as { id: string; url: string };
    await new Promise(resolve => setTimeout(resolve, 5000));
    signal.throwIfAborted();
  }
  throw new SocialError('แพลตฟอร์มยังประมวลผลไม่เสร็จ ตรวจในแอปของแพลตฟอร์มก่อนส่งซ้ำ', true);
}

/** Asks the server for a fresh TikTok access token. Returns the updated account, or undefined if it cannot renew. */
export async function renewSocial(account: SocialSession): Promise<SocialSession | undefined> {
  try {
    const token = await auth.currentUser?.getIdToken();
    const res = await fetch('/api/social/tiktok/renew', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ session: account.session }),
    });
    if (!res.ok) return undefined;
    const data = await res.json();
    return { ...account, session: data.session, expires: data.expires };
  } catch { return undefined; }
}

export async function postToSocial(
  platform: SocialPlatform, account: SocialSession, file: File, caption: string,
  options: PlatformOptions, durationSec: number, signal: AbortSignal, report: (pct: number) => void,
  facebookPublishAt?: number,
): Promise<{ id: string; url: string }> {
  const session = account.session;

  if (platform === 'facebook') {
    const pageId = account.selectedPageId || options.facebookPageId;
    const { token } = await send('facebook/token', { session, pageId }, signal);
    const form = new FormData();
    form.set('access_token', token);
    form.set('description', caption);
    form.set('source', file);
    // Facebook holds the video and publishes it itself, even if this page is closed. Needs 10 minutes to 6 months ahead.
    if (facebookPublishAt) { form.set('published', 'false'); form.set('scheduled_publish_time', String(facebookPublishAt)); }
    const unsure = 'การส่งไป Facebook ขาดช่วง ตรวจที่เพจก่อนส่งซ้ำ';
    // XMLHttpRequest, because fetch cannot report upload progress.
    const { ok, data } = await new Promise<{ ok: boolean; data: any }>((resolve, reject) => {
      signal.throwIfAborted();
      const xhr = new XMLHttpRequest();
      const fail = () => reject(new SocialError(unsure, true));
      xhr.upload.onprogress = e => { if (e.lengthComputable) report(Math.min(99, Math.round(e.loaded / e.total * 100))); };
      xhr.onload = () => {
        let body: any = {};
        try { body = JSON.parse(xhr.responseText); } catch { /* handled as unsure */ }
        resolve({ ok: xhr.status >= 200 && xhr.status < 300, data: body });
      };
      xhr.onerror = xhr.onabort = fail;
      signal.addEventListener('abort', () => xhr.abort(), { once: true });
      xhr.open('POST', 'https://graph-video.facebook.com/v22.0/' + encodeURIComponent(pageId!) + '/videos');
      xhr.send(form);
    });
    if (!ok || !data.id) throw new SocialError(data.error?.message || unsure, !data.error);
    report(100);
    return { id: String(data.id), url: 'https://www.facebook.com/' + pageId + '/videos/' + data.id };
  }

  if (platform === 'instagram') {
    const { containerId } = await send('instagram/start', { session, caption }, signal);
    const step = 4 * 1024 * 1024;
    for (let offset = 0; offset < file.size; offset += step) {
      await api('instagram/chunk', {
        body: file.slice(offset, offset + step),
        headers: {
          'Content-Type': 'application/octet-stream', 'x-session': session,
          'x-container': containerId, 'x-offset': String(offset), 'x-size': String(file.size),
        },
      }, signal);
      report(Math.round(Math.min(offset + step, file.size) / file.size * 90));
    }
    return waitFor('instagram/publish', { session, containerId }, signal);
  }

  const started = await send('tiktok/start', { session, caption, options, size: file.size, duration: durationSec }, signal);
  for (const { start, end } of started.ranges as Array<{ start: number; end: number }>) {
    const res = await fetch(started.uploadUrl, {
      method: 'PUT', signal: AbortSignal.any([signal, AbortSignal.timeout(300000)]), body: file.slice(start, end + 1),
      headers: { 'Content-Type': file.type || 'video/mp4', 'Content-Range': 'bytes ' + start + '-' + end + '/' + file.size },
    });
    if (!res.ok) throw new SocialError('TikTok ไม่รับไฟล์คลิป (' + res.status + ')');
    report(Math.round((end + 1) / file.size * 90));
  }
  return waitFor('tiktok/status', { session, publishId: started.publishId }, signal);
}
