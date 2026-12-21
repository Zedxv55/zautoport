import type { YouTubePrivacy } from '../types/autoport';

export const youtubeScopes = ['youtube.upload', 'youtube.readonly']
  .map(scope => 'https://www.googleapis.com/auth/' + scope);

export interface Channel {
  id: string;
  name: string;
  avatar: string;
  token: string;
  expires: number;
}
export interface Upload {
  title: string;
  description: string;
  privacy: YouTubePrivacy;
  madeForKids: boolean;
  publishAt?: string;
}

export class YouTubeError extends Error {
  constructor(message: string, readonly reconnect = false, readonly uncertain = false) {
    super(message);
  }
}

async function apiError(res: Response): Promise<YouTubeError> {
  const body = await res.json().catch(() => null);
  const reason = body?.error?.errors?.[0]?.reason || body?.error?.details?.[0]?.reason;
  if (res.status === 401 || reason === 'insufficientPermissions') {
    return new YouTubeError('กรุณาเชื่อม YouTube อีกครั้งและอนุญาตให้อ่านช่องและอัปโหลดวิดีโอ', true);
  }
  if (reason === 'accessNotConfigured' || reason === 'SERVICE_DISABLED') {
    return new YouTubeError('โปรเจกต์ Google ของ zautoport ยังไม่ได้เปิด YouTube Data API v3');
  }
  if (['quotaExceeded', 'dailyLimitExceeded', 'uploadLimitExceeded'].includes(reason)) {
    return new YouTubeError('ถึงขีดจำกัดการอัปโหลดของ YouTube แล้ว ลองใหม่ภายหลัง');
  }
  if (reason === 'youtubeSignupRequired') return new YouTubeError('บัญชีนี้ยังไม่มีช่อง YouTube กรุณาเลือกบัญชีอื่น');
  if (reason === 'invalidPublishAt') return new YouTubeError('เวลาที่ตั้งไว้ไม่ถูกต้อง กรุณาเลือกเวลาใหม่');
  return new YouTubeError('YouTube ปฏิเสธคำขอ (' + res.status + (reason ? ' · ' + reason : '') + ')');
}

export async function getChannel(token: string, expires: number, signal: AbortSignal): Promise<Channel> {
  const res = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
    headers: { Authorization: 'Bearer ' + token }, signal, cache: 'no-store', redirect: 'error',
  });
  if (!res.ok) throw await apiError(res);
  const { items } = await res.json();
  if (!items?.length) throw new YouTubeError('ไม่พบช่อง YouTube ในบัญชีนี้ กรุณาเลือกบัญชีที่มีช่องแล้ว');
  if (items.length !== 1 || !items[0].id) throw new YouTubeError('กรุณาเชื่อม YouTube และเลือกช่องเดียวที่ต้องการโพสต์');
  const { id, snippet } = items[0];
  return { id, name: snippet.title, avatar: snippet.thumbnails?.default?.url || '', token, expires };
}

export function metadata(input: Upload) {
  if (!input.title.trim() || input.title.length > 100 || /[<>]/.test(input.title + input.description)
      || new TextEncoder().encode(input.description).length > 5000) {
    throw new YouTubeError('ตรวจชื่อคลิปและคำอธิบาย ห้ามใช้ < หรือ > และคำอธิบายต้องไม่เกิน 5,000 ไบต์');
  }
  if (input.publishAt && (input.privacy !== 'public' || !(Date.parse(input.publishAt) > Date.now()))) {
    throw new YouTubeError('เลือกเวลาในอนาคตและตั้งเป็นสาธารณะเพื่อให้ YouTube เผยแพร่ตามเวลา');
  }
  return {
    snippet: { title: input.title.trim(), description: input.description },
    status: {
      privacyStatus: input.publishAt ? 'private' : input.privacy,
      selfDeclaredMadeForKids: input.madeForKids,
      ...(input.publishAt ? { publishAt: input.publishAt } : {}),
    },
  };
}

const uncertain = () => new YouTubeError('ยังยืนยันผลไม่ได้ ตรวจ YouTube Studio ก่อนส่งซ้ำ', false, true);
const chunkSize = 8 * 1024 * 1024;

// A lost response may mean the upload finished. Query the same session, never create a second video.
export async function uploadYouTube(channel: Channel, file: File, input: Upload, signal: AbortSignal,
  progress: (percent: number) => void) {
  signal.throwIfAborted();
  if (Date.now() >= channel.expires) throw new YouTubeError('สิทธิ์หมดอายุ กรุณาเชื่อมช่องอีกครั้ง', true);
  const Authorization = 'Bearer ' + channel.token;
  const url = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status&notifySubscribers=false';
  const start = await fetch(url, {
    method: 'POST', redirect: 'error', signal,
    headers: { Authorization, 'Content-Type': 'application/json',
      'X-Upload-Content-Type': file.type, 'X-Upload-Content-Length': String(file.size) },
    body: JSON.stringify(metadata(input)),
  });
  if (!start.ok) throw await apiError(start);
  const location = start.headers.get('Location');
  if (!location || !['https://www.googleapis.com', 'https://youtube.googleapis.com'].includes(new URL(location).origin)) {
    throw new YouTubeError('YouTube ไม่ส่งที่อยู่อัปโหลดที่ใช้ได้ กรุณาเชื่อมใหม่');
  }
  let offset = 0;
  let check = false;
  let failures = 0;
  while (offset < file.size) {
    signal.throwIfAborted();
    const end = Math.min(offset + chunkSize, file.size);
    const range = check ? '*' : offset + '-' + (end - 1);
    let res: Response | undefined;
    try {
      res = await fetch(location, {
        method: 'PUT', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(180000)]),
        headers: { Authorization, 'Content-Type': file.type, 'Content-Range': 'bytes ' + range + '/' + file.size },
        body: check ? new Blob([]) : file.slice(offset, end, file.type),
      });
    } catch {
      signal.throwIfAborted();
    }
    if (!res || res.status >= 500 || res.status === 429) {
      if (++failures > 3) throw uncertain();
      await new Promise(resolve => setTimeout(resolve, 500 * 2 ** failures));
      check = true;
      continue;
    }
    if (res.status === 308) {
      const match = /^bytes=0-(\d+)$/.exec(res.headers.get('Range') || '');
      const next = match ? Number(match[1]) + 1 : 0;
      if (next < offset || next > end || next >= file.size || (!check && next === offset)) throw uncertain();
      if (next > offset) failures = 0;
      offset = next;
      check = false;
      progress(Math.floor(offset * 100 / file.size));
      continue;
    }
    if (!res.ok) {
      if (check) throw uncertain();
      throw await apiError(res);
    }
    const result = await res.json().catch(() => null);
    if (!/^[\w-]{11}$/.test(result?.id ?? '') || result?.snippet?.channelId !== channel.id) throw uncertain();
    if (['failed', 'rejected', 'deleted'].includes(result.status?.uploadStatus)) {
      throw new YouTubeError('YouTube ไม่รับวิดีโอนี้ กรุณาตรวจใน YouTube Studio');
    }
    progress(100);
    return { id: String(result.id), privacy: result.status?.privacyStatus as YouTubePrivacy | undefined,
      publishAt: result.status?.publishAt as string | undefined };
  }
  throw uncertain();
}
