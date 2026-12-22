import type { PlatformConnectionDoc, PostJobDoc } from '../src/types/autoport.ts';
import { createTemporaryStorageReadUrl } from './firebaseAdmin.ts';
import { fetchTikTokCreatorInfo, refreshPlatformAccessToken } from './oauth.ts';
import { decryptSecret, encryptSecret } from './crypto.ts';
import { timedFetch } from './http.ts';

export interface PlatformSecretRecord {
  ownerId: string;
  platform: string;
  encryptedClientId: string;
  encryptedClientSecret: string;
  encryptedAccessToken: string;
  encryptedRefreshToken: string;
  encryptedPageTokens?: string;
  tokenExpiresAtMs: number;
}

export type PublishOutcome =
  | { state: 'published'; publishedId: string; publishedUrl: string }
  | { state: 'polling'; containerId: string; note?: string };

export class PublishError extends Error {
  retryable: boolean;
  uncertain: boolean;
  needsReconnect: boolean;

  constructor(
    message: string,
    opts: { retryable?: boolean; uncertain?: boolean; needsReconnect?: boolean } = {},
  ) {
    super(message);
    this.retryable = Boolean(opts.retryable);
    this.uncertain = Boolean(opts.uncertain);
    this.needsReconnect = Boolean(opts.needsReconnect);
  }
}

export function calculateTikTokChunks(videoSize: number): {
  chunkSize: number;
  totalChunkCount: number;
  ranges: Array<{ start: number; end: number }>;
} {
  const TEN_MB = 10 * 1024 * 1024;
  // Below two chunks TikTok needs the whole file as one chunk of its exact size.
  if (videoSize < 2 * TEN_MB) {
    return {
      chunkSize: videoSize,
      totalChunkCount: 1,
      ranges: [{ start: 0, end: videoSize - 1 }],
    };
  }
  const chunkSize = TEN_MB;
  const totalChunkCount = Math.max(1, Math.floor(videoSize / chunkSize));
  const ranges: Array<{ start: number; end: number }> = [];
  for (let i = 0; i < totalChunkCount; i += 1) {
    const start = i * chunkSize;
    const isLast = i === totalChunkCount - 1;
    const end = isLast ? videoSize - 1 : start + chunkSize - 1;
    ranges.push({ start, end });
  }
  return { chunkSize, totalChunkCount, ranges };
}

async function fetchStorageByteRange(
  signedUrl: string,
  start: number,
  end: number,
): Promise<Uint8Array> {
  const res = await timedFetch(signedUrl, {
    headers: { Range: `bytes=${start}-${end}` },
  });
  if (!res.ok && res.status !== 206) {
    throw new PublishError(`ไม่สามารถอ่านไฟล์วิดีโอจาก Firebase Storage ได้ (HTTP ${res.status})`, {
      retryable: res.status >= 500 || res.status === 429,
    });
  }
  const arr = await res.arrayBuffer();
  return new Uint8Array(arr);
}

export async function ensureValidAccessToken(
  secretDoc: PlatformSecretRecord,
  onTokenRefreshed: (updated: {
    encryptedAccessToken: string;
    encryptedRefreshToken: string;
    tokenExpiresAtMs: number;
  }) => Promise<void>,
): Promise<{ accessToken: string; clientId: string; clientSecret: string }> {
  const clientId = decryptSecret(secretDoc.encryptedClientId);
  const clientSecret = decryptSecret(secretDoc.encryptedClientSecret);
  const accessToken = decryptSecret(secretDoc.encryptedAccessToken);
  const refreshToken = secretDoc.encryptedRefreshToken
    ? decryptSecret(secretDoc.encryptedRefreshToken)
    : '';

  if (!accessToken) {
    throw new PublishError('ไม่พบโทเค็นการเชื่อมต่อ กรุณาเชื่อมต่อใหม่', {
      needsReconnect: true,
    });
  }

  // Refresh proactively if within 5 minutes of expiry
  const bufferMs = 5 * 60 * 1000;
  if (secretDoc.tokenExpiresAtMs && Date.now() + bufferMs >= secretDoc.tokenExpiresAtMs) {
    try {
      const refreshed = await refreshPlatformAccessToken(
        secretDoc.platform as PlatformConnectionDoc['platform'],
        clientId,
        clientSecret,
        accessToken,
        refreshToken,
      );
      await onTokenRefreshed({
        encryptedAccessToken: encryptSecret(refreshed.accessToken),
        encryptedRefreshToken: refreshed.refreshToken
          ? encryptSecret(refreshed.refreshToken)
          : secretDoc.encryptedRefreshToken,
        tokenExpiresAtMs: refreshed.expiresAtMs,
      });
      return { accessToken: refreshed.accessToken, clientId, clientSecret };
    } catch {
      throw new PublishError('โทเค็นหมดอายุและไม่สามารถต่ออายุอัตโนมัติได้ กรุณาเชื่อมต่อใหม่', {
        needsReconnect: true,
      });
    }
  }

  return { accessToken, clientId, clientSecret };
}

function classifyHttpFailure(status: number, rawMessage: string, inCommitPhase = false): PublishError {
  if (inCommitPhase && (status >= 500 || status === 0)) {
    return new PublishError(
      `เกิดข้อผิดพลาดระหว่างขั้นตอนยืนยันการเผยแพร่ (${rawMessage}) ไม่แน่ใจว่าโพสต์ไปแล้วหรือยัง กรุณาตรวจสอบบนแพลตฟอร์มก่อนลองใหม่`,
      { retryable: false, uncertain: true },
    );
  }
  if (status === 401 || status === 403) {
    if (
      rawMessage.toLowerCase().includes('token') ||
      rawMessage.toLowerCase().includes('expired') ||
      rawMessage.toLowerCase().includes('oauth')
    ) {
      return new PublishError('สิทธิ์การเชื่อมต่อหมดอายุหรือถูกยกเลิก กรุณาเชื่อมต่อใหม่', {
        needsReconnect: true,
      });
    }
    return new PublishError(`ไม่มีสิทธิ์เผยแพร่วิดีโอ: ${rawMessage}`, { retryable: false });
  }
  if (status === 429 || status >= 500) {
    return new PublishError(`แพลตฟอร์มตอบสนองชั่วคราวไม่สำเร็จ (${status}): ${rawMessage}`, {
      retryable: true,
    });
  }
  return new PublishError(`แพลตฟอร์มปฏิเสธคำขอ (${status}): ${rawMessage}`, {
    retryable: false,
  });
}

function buildCaptionText(job: PostJobDoc): string {
  return [job.caption.trim(), job.hashtags.trim()].filter(Boolean).join('\n\n');
}

export async function publishJobToPlatform(
  job: PostJobDoc,
  connection: PlatformConnectionDoc,
  secretDoc: PlatformSecretRecord,
  onTokenRefreshed: (updated: {
    encryptedAccessToken: string;
    encryptedRefreshToken: string;
    tokenExpiresAtMs: number;
  }) => Promise<void>,
): Promise<PublishOutcome> {
  const { accessToken } = await ensureValidAccessToken(secretDoc, onTokenRefreshed);

  // 1. YouTube Data API v3 Resumable Upload
  if (job.platform === 'youtube') {
    const signedUrl = await createTemporaryStorageReadUrl(job.storagePath, 45);
    const title = (job.youtubeTitle || job.videoFileName).slice(0, 100);
    const description = buildCaptionText(job).slice(0, 5000);
    const privacyStatus = job.platformOptions.youtubePrivacy || 'private';
    const selfDeclaredMadeForKids = Boolean(job.platformOptions.youtubeMadeForKids);

    const initRes = await timedFetch(
      'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Length': String(job.videoSizeBytes),
          'X-Upload-Content-Type': job.videoMimeType || 'video/mp4',
        },
        body: JSON.stringify({
          snippet: {
            title,
            description,
          },
          status: {
            privacyStatus,
            selfDeclaredMadeForKids,
          },
        }),
      },
    );

    if (!initRes.ok) {
      const errText = await initRes.text();
      throw classifyHttpFailure(initRes.status, errText);
    }

    const uploadUrl = initRes.headers.get('location');
    if (!uploadUrl) {
      throw new PublishError('YouTube ไม่ส่ง Location URL สำหรับอัปโหลดกลับมา', {
        retryable: true,
      });
    }

    // Stream in 8 MB chunks from Firebase Storage URL
    const CHUNK = 8 * 1024 * 1024;
    const total = job.videoSizeBytes;
    let offset = 0;

    while (offset < total) {
      const end = Math.min(offset + CHUNK - 1, total - 1);
      const bytes = await fetchStorageByteRange(signedUrl, offset, end);
      const isFinal = end === total - 1;
      let putRes: Response;
      try {
        putRes = await timedFetch(uploadUrl, {
          method: 'PUT',
          headers: {
            'Content-Length': String(bytes.byteLength),
            'Content-Type': job.videoMimeType || 'video/mp4',
            'Content-Range': `bytes ${offset}-${end}/${total}`,
          },
          body: bytes as unknown as BodyInit,
        });
      } catch (netErr) {
        if (isFinal) {
          throw new PublishError(
            `ขาดการเชื่อมต่อระหว่างส่งชิ้นส่วนสุดท้ายไป YouTube (${netErr instanceof Error ? netErr.message : 'network error'}) ไม่แน่ใจว่าโพสต์ไปแล้วหรือยัง`,
            { uncertain: true },
          );
        }
        throw new PublishError('เครือข่ายขาดหายระหว่างอัปโหลดไป YouTube', { retryable: true });
      }

      if (putRes.status === 308) {
        offset = end + 1;
        continue;
      }

      if (putRes.ok) {
        const videoJson = (await putRes.json()) as { id?: string };
        const videoId = videoJson.id || '';
        return {
          state: 'published',
          publishedId: videoId,
          publishedUrl: videoId ? `https://www.youtube.com/watch?v=${videoId}` : 'https://studio.youtube.com',
        };
      }

      const errBody = await putRes.text();
      throw classifyHttpFailure(putRes.status, errBody, isFinal);
    }

    throw new PublishError('อัปโหลดวิดีโอไป YouTube ไม่สมบูรณ์ ไม่แน่ใจว่าโพสต์ไปแล้วหรือยัง', {
      uncertain: true,
    });
  }

  // 2. Facebook Pages / Reels API
  if (job.platform === 'facebook') {
    const pageId = job.platformOptions.facebookPageId || connection.selectedPageId;
    if (!pageId) {
      throw new PublishError('ไม่ได้ระบุเพจ Facebook ที่จะโพสต์');
    }
    const pageTokensMap: Record<string, string> = secretDoc.encryptedPageTokens
      ? (JSON.parse(decryptSecret(secretDoc.encryptedPageTokens)) as Record<string, string>)
      : {};
    const pageToken = pageTokensMap[pageId];
    if (!pageToken) {
      throw new PublishError('ไม่พบสิทธิ์เข้าถึงเพจ Facebook ที่เลือก กรุณาเชื่อมต่อใหม่', {
        needsReconnect: true,
      });
    }

    const signedUrl = await createTemporaryStorageReadUrl(job.storagePath, 45);

    // Step 1: start
    const startRes = await timedFetch(`https://graph.facebook.com/v22.0/${encodeURIComponent(pageId)}/video_reels`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        upload_phase: 'start',
        access_token: pageToken,
      }),
    });
    const startJson = (await startRes.json()) as {
      video_id?: string;
      upload_url?: string;
      error?: { message?: string };
    };
    if (!startRes.ok || !startJson.video_id || !startJson.upload_url) {
      throw classifyHttpFailure(startRes.status, startJson.error?.message || 'เริ่มอัปโหลด Facebook Reels ไม่สำเร็จ');
    }

    // Step 2: stream binary to rupload.facebook.com
    const storageStreamRes = await timedFetch(signedUrl);
    if (!storageStreamRes.ok || !storageStreamRes.body) {
      throw new PublishError('ไม่สามารถดึงสตรีมวิดีโอจาก Firebase Storage ได้', { retryable: true });
    }

    const uploadRes = await timedFetch(startJson.upload_url, {
      method: 'POST',
      headers: {
        Authorization: `OAuth ${pageToken}`,
        offset: '0',
        file_size: String(job.videoSizeBytes),
        'Content-Type': 'application/octet-stream',
      },
      body: storageStreamRes.body as unknown as BodyInit,
      // @ts-expect-error Node 22 fetch supports duplex for ReadableStream bodies
      duplex: 'half',
    });

    if (!uploadRes.ok) {
      const errText = await uploadRes.text();
      throw classifyHttpFailure(uploadRes.status, errText);
    }

    // Step 3: finish
    let finishRes: Response;
    try {
      finishRes = await timedFetch(`https://graph.facebook.com/v22.0/${encodeURIComponent(pageId)}/video_reels`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          upload_phase: 'finish',
          video_id: startJson.video_id,
          video_state: 'PUBLISHED',
          description: buildCaptionText(job),
          access_token: pageToken,
        }),
      });
    } catch (netErr) {
      throw new PublishError(
        `ขาดการเชื่อมต่อระหว่างยืนยันเผยแพร่ Facebook Reels (${netErr instanceof Error ? netErr.message : 'network error'}) ไม่แน่ใจว่าโพสต์ไปแล้วหรือยัง`,
        { uncertain: true },
      );
    }

    const finishJson = (await finishRes.json()) as {
      success?: boolean;
      error?: { message?: string };
    };
    if (!finishRes.ok || !finishJson.success) {
      throw classifyHttpFailure(
        finishRes.status,
        finishJson.error?.message || 'ยืนยันเผยแพร่ Facebook Reels ไม่สำเร็จ',
        true,
      );
    }

    return {
      state: 'published',
      publishedId: startJson.video_id,
      publishedUrl: `https://www.facebook.com/${pageId}/videos/${startJson.video_id}`,
    };
  }

  // 3. Instagram Content Publishing API (Reels)
  if (job.platform === 'instagram') {
    const igUserId = connection.accountId;
    if (!igUserId) {
      throw new PublishError('ไม่พบรหัสบัญชี Instagram Business/Creator กรุณาเชื่อมต่อใหม่', {
        needsReconnect: true,
      });
    }

    let containerId = job.platformContainerId;

    if (!containerId) {
      const signedUrl = await createTemporaryStorageReadUrl(job.storagePath, 45);
      const createRes = await timedFetch(
        `https://graph.instagram.com/v22.0/${encodeURIComponent(igUserId)}/media`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            media_type: 'REELS',
            video_url: signedUrl,
            caption: buildCaptionText(job).slice(0, 2200),
            share_to_feed: true,
            access_token: accessToken,
          }),
        },
      );
      const createJson = (await createRes.json()) as {
        id?: string;
        error?: { message?: string };
      };
      if (!createRes.ok || !createJson.id) {
        throw classifyHttpFailure(
          createRes.status,
          createJson.error?.message || 'สร้างคอนเทนเนอร์ Instagram Reels ไม่สำเร็จ',
        );
      }
      containerId = createJson.id;
    }

    // Check container status
    const statusRes = await timedFetch(
      `https://graph.instagram.com/v22.0/${encodeURIComponent(containerId)}?fields=status_code,status&access_token=${encodeURIComponent(accessToken)}`,
    );
    const statusJson = (await statusRes.json()) as {
      status_code?: string;
      status?: string;
      error?: { message?: string };
    };
    if (!statusRes.ok) {
      throw classifyHttpFailure(statusRes.status, statusJson.error?.message || 'ตรวจสอบสถานะ Instagram ไม่สำเร็จ');
    }

    const code = (statusJson.status_code || '').toUpperCase();
    if (code === 'IN_PROGRESS' || code === 'PUBLISHED') {
      if (code === 'IN_PROGRESS') {
        return { state: 'polling', containerId, note: 'Instagram กำลังประมวลผลวิดีโอ' };
      }
    } else if (code === 'ERROR' || code === 'EXPIRED') {
      throw new PublishError(
        `Instagram ประมวลผลวิดีโอไม่สำเร็จ (${statusJson.status || code})`,
        { retryable: false },
      );
    }

    // Publish container once FINISHED
    let pubRes: Response;
    try {
      pubRes = await timedFetch(
        `https://graph.instagram.com/v22.0/${encodeURIComponent(igUserId)}/media_publish`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            creation_id: containerId,
            access_token: accessToken,
          }),
        },
      );
    } catch (netErr) {
      throw new PublishError(
        `ขาดการเชื่อมต่อขณะสั่งเผยแพร่ Instagram (${netErr instanceof Error ? netErr.message : 'network error'}) ไม่แน่ใจว่าโพสต์ไปแล้วหรือยัง`,
        { uncertain: true },
      );
    }

    const pubJson = (await pubRes.json()) as {
      id?: string;
      error?: { message?: string };
    };
    if (!pubRes.ok || !pubJson.id) {
      throw classifyHttpFailure(
        pubRes.status,
        pubJson.error?.message || 'เผยแพร่ Instagram Reels ไม่สำเร็จ',
        true,
      );
    }

    let permalink = 'https://www.instagram.com/';
    try {
      const linkRes = await timedFetch(
        `https://graph.instagram.com/v22.0/${encodeURIComponent(pubJson.id)}?fields=permalink&access_token=${encodeURIComponent(accessToken)}`,
      );
      if (linkRes.ok) {
        const linkJson = (await linkRes.json()) as { permalink?: string };
        if (linkJson.permalink) permalink = linkJson.permalink;
      }
    } catch {
      // Non-fatal if permalink lookup fails after publish
    }

    return {
      state: 'published',
      publishedId: pubJson.id,
      publishedUrl: permalink,
    };
  }

  // 4. TikTok Content Posting API (Direct Post)
  if (!job.platformContainerId) {
    // Verify creator_info before Direct Post
    const liveCreator = await fetchTikTokCreatorInfo(accessToken);
    if (
      liveCreator.maxVideoDurationSec &&
      job.videoDurationSec > liveCreator.maxVideoDurationSec
    ) {
      throw new PublishError(
        `วิดีโอยาวเกินข้อจำกัดของบัญชี TikTok (${liveCreator.maxVideoDurationSec} วินาที)`,
      );
    }
    if (!job.platformOptions.tiktokPrivacyLevel) {
      throw new PublishError('ไม่ได้ระบุระดับความเป็นส่วนตัวสำหรับ TikTok');
    }
    if (!job.platformOptions.tiktokTermsAccepted) {
      throw new PublishError('ผู้ใช้ยังไม่ได้ยินยอมตามเงื่อนไขของ TikTok');
    }

    const signedUrl = await createTemporaryStorageReadUrl(job.storagePath, 45);
    const { chunkSize, totalChunkCount, ranges } = calculateTikTokChunks(job.videoSizeBytes);

    const disableComment = liveCreator.commentDisabled
      ? true
      : !job.platformOptions.tiktokAllowComment;
    const disableDuet = liveCreator.duetDisabled ? true : !job.platformOptions.tiktokAllowDuet;
    const disableStitch = liveCreator.stitchDisabled
      ? true
      : !job.platformOptions.tiktokAllowStitch;

    const initRes = await timedFetch('https://open.tiktokapis.com/v2/post/publish/video/init/', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify({
        post_info: {
          title: buildCaptionText(job).slice(0, 2200),
          privacy_level: job.platformOptions.tiktokPrivacyLevel,
          disable_comment: disableComment,
          disable_duet: disableDuet,
          disable_stitch: disableStitch,
          brand_content_toggle: Boolean(
            job.platformOptions.tiktokCommercialContent &&
              job.platformOptions.tiktokBrandedContent,
          ),
          brand_organic_toggle: Boolean(
            job.platformOptions.tiktokCommercialContent &&
              job.platformOptions.tiktokBrandOrganic,
          ),
        },
        source_info: {
          source: 'FILE_UPLOAD',
          video_size: job.videoSizeBytes,
          chunk_size: chunkSize,
          total_chunk_count: totalChunkCount,
        },
      }),
    });

    const initJson = (await initRes.json()) as {
      data?: { publish_id?: string; upload_url?: string };
      error?: { code?: string; message?: string };
    };
    if (!initRes.ok || !initJson.data?.publish_id || !initJson.data?.upload_url) {
      throw classifyHttpFailure(
        initRes.status,
        initJson.error?.message || 'เริ่มอัปโหลด TikTok Direct Post ไม่สำเร็จ',
      );
    }

    const { publish_id: publishId, upload_url: uploadUrl } = initJson.data;

    for (const range of ranges) {
      const chunkBytes = await fetchStorageByteRange(signedUrl, range.start, range.end);
      const putRes = await timedFetch(uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': job.videoMimeType || 'video/mp4',
          'Content-Length': String(chunkBytes.byteLength),
          'Content-Range': `bytes ${range.start}-${range.end}/${job.videoSizeBytes}`,
        },
        body: chunkBytes as unknown as BodyInit,
      });
      if (!putRes.ok) {
        const errBody = await putRes.text();
        throw classifyHttpFailure(putRes.status, errBody);
      }
    }

    return { state: 'polling', containerId: publishId, note: 'TikTok กำลังประมวลผลวิดีโอ' };
  }

  // Poll TikTok publish status
  const statusRes = await timedFetch('https://open.tiktokapis.com/v2/post/publish/status/fetch/', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify({ publish_id: job.platformContainerId }),
  });

  const statusJson = (await statusRes.json()) as {
    data?: {
      status?: string;
      fail_reason?: string;
      publicaly_available_post_id?: string[];
    };
    error?: { code?: string; message?: string };
  };

  if (!statusRes.ok) {
    throw classifyHttpFailure(
      statusRes.status,
      statusJson.error?.message || 'ตรวจสอบสถานะ TikTok ไม่สำเร็จ',
    );
  }

  const ttStatus = statusJson.data?.status || '';
  if (ttStatus === 'PROCESSING_UPLOAD' || ttStatus === 'PROCESSING_DOWNLOAD') {
    return { state: 'polling', containerId: job.platformContainerId };
  }

  if (ttStatus === 'PUBLISH_COMPLETE') {
    const postId = statusJson.data?.publicaly_available_post_id?.[0] || job.platformContainerId;
    const handle = connection.creatorInfo?.creatorUsername || '';
    const postUrl =
      handle && statusJson.data?.publicaly_available_post_id?.[0]
        ? `https://www.tiktok.com/@${handle}/video/${postId}`
        : handle
          ? `https://www.tiktok.com/@${handle}`
          : 'https://www.tiktok.com';
    return {
      state: 'published',
      publishedId: String(postId),
      publishedUrl: postUrl,
    };
  }

  throw new PublishError(
    `TikTok เผยแพร่ไม่สำเร็จ (${statusJson.data?.fail_reason || ttStatus || 'FAILED'})`,
    { retryable: false },
  );
}
