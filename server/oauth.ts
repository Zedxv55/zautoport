import crypto from 'node:crypto';
import type { FacebookPageSummary, PlatformId, TikTokCreatorInfo } from '../src/types/autoport.ts';
import { timedFetch } from './http.ts';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;

export const STATE_COOKIE_NAME = 'autoport_oauth_nonce';

export interface PendingOAuthState {
  uid: string;
  platform: PlatformId;
  nonceHash: string;
  codeVerifier?: string;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __autoportOAuthStates?: Map<string, PendingOAuthState>;
};

const pendingStates = (globalStore.__autoportOAuthStates ??= new Map());

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || (process.env.VERCEL ? 'https://zport-three.vercel.app' : 'http://localhost:3000');
  return raw.replace(/\/+$/, '');
}

export function getRedirectUri(platform: PlatformId): string {
  return `${getAppUrl()}/auth/callback/${platform}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier, 'ascii').digest('base64url');
  return { codeVerifier, codeChallenge };
}

export function createOAuthState(
  uid: string,
  platform: PlatformId,
  withPkce = false,
): { state: string; nonce: string; codeVerifier?: string; codeChallenge?: string } {
  const now = Date.now();
  for (const [k, v] of pendingStates.entries()) {
    if (v.expiresAt <= now) pendingStates.delete(k);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldest = pendingStates.keys().next().value;
    if (!oldest) break;
    pendingStates.delete(oldest);
  }

  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  const pkce = withPkce ? generatePkcePair() : undefined;

  pendingStates.set(state, {
    uid,
    platform,
    nonceHash: sha256Hex(nonce),
    codeVerifier: pkce?.codeVerifier,
    expiresAt: now + STATE_TTL_MS,
  });

  return {
    state,
    nonce,
    codeVerifier: pkce?.codeVerifier,
    codeChallenge: pkce?.codeChallenge,
  };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
  expectedPlatform: PlatformId,
): PendingOAuthState | null {
  if (!incomingState || !cookieNonce) return null;
  const entry = pendingStates.get(incomingState);
  if (!entry) return null;
  pendingStates.delete(incomingState); // Single-use
  if (entry.expiresAt <= Date.now()) return null;
  if (entry.platform !== expectedPlatform) return null;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
    return null;
  }
  return entry;
}

export function renderOAuthCallbackHtml(
  success: boolean,
  platform: PlatformId,
  errorMessage?: string,
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS', platform }
    : { type: 'OAUTH_AUTH_ERROR', platform, error: errorMessage || 'การเชื่อมต่อบัญชีไม่สำเร็จ' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'เชื่อมต่อบัญชีสำเร็จ หน้าต่างนี้จะปิดลงโดยอัตโนมัติ'
    : `เกิดข้อผิดพลาด: ${errorMessage || 'การเชื่อมต่อไม่สำเร็จ'} กรุณาปิดหน้าต่างนี้แล้วลองใหม่`;

  return `<!doctype html>
<html lang="th">
  <head>
    <meta charset="utf-8" />
    <title>Autoport — เชื่อมต่อบัญชี</title>
    <style>
      body { font-family: system-ui, sans-serif; background: #090d16; color: #f1f5f9; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
      .box { max-width: 420px; border: 1px solid #1e293b; background: #111827; padding: 24px; border-radius: 12px; }
    </style>
  </head>
  <body>
    <div class="box">
      <p>${statusText.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>
    </div>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
  </body>
</html>`;
}

export function buildAuthorizeUrl(
  platform: PlatformId,
  clientId: string,
  state: string,
  codeChallenge?: string,
): string {
  const redirectUri = getRedirectUri(platform);

  if (platform === 'youtube') {
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly',
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state,
    });
    if (codeChallenge) {
      params.set('code_challenge', codeChallenge);
      params.set('code_challenge_method', 'S256');
    }
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  if (platform === 'facebook') {
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'pages_show_list,pages_read_engagement,pages_manage_posts',
      state,
    });
    return `https://www.facebook.com/v22.0/dialog/oauth?${params.toString()}`;
  }

  if (platform === 'instagram') {
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'instagram_business_basic,instagram_business_content_publish',
      state,
    });
    return `https://www.instagram.com/oauth/authorize?${params.toString()}`;
  }

  // TikTok Login Kit + Content Posting v2
  const params = new URLSearchParams({
    client_key: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'user.info.basic,video.publish',
    state,
  });
  if (codeChallenge) {
    params.set('code_challenge', codeChallenge);
    params.set('code_challenge_method', 'S256');
  }
  return `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`;
}

export interface ExchangeResult {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAtMs?: number;
  expiresAtMs: number;
  accountId: string;
  accountName: string;
  accountAvatar: string;
  pages: FacebookPageSummary[];
  pageTokens: Record<string, string>;
  creatorInfo: TikTokCreatorInfo;
}

export async function exchangeCodeAndFetchProfile(
  platform: PlatformId,
  code: string,
  clientId: string,
  clientSecret: string,
  codeVerifier?: string,
): Promise<ExchangeResult> {
  const redirectUri = getRedirectUri(platform);
  const now = Date.now();

  if (platform === 'youtube') {
    const body = new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    });
    if (codeVerifier) body.set('code_verifier', codeVerifier);

    const tokenRes = await timedFetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error_description?: string;
      error?: string;
    };
    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new Error(tokenJson.error_description || tokenJson.error || 'แลกเปลี่ยนโทเค็น YouTube ไม่สำเร็จ');
    }

    const chRes = await timedFetch(
      'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',
      {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      },
    );
    const chJson = (await chRes.json()) as {
      items?: Array<{
        id: string;
        snippet?: { title?: string; thumbnails?: { default?: { url?: string } } };
      }>;
    };
    const channel = chJson.items?.[0];

    return {
      accessToken: tokenJson.access_token,
      refreshToken: tokenJson.refresh_token || '',
      expiresAtMs: now + (tokenJson.expires_in ?? 3600) * 1000,
      accountId: channel?.id || 'youtube-channel',
      accountName: channel?.snippet?.title || 'ช่อง YouTube',
      accountAvatar: channel?.snippet?.thumbnails?.default?.url || '',
      pages: [],
      pageTokens: {},
      creatorInfo: {},
    };
  }

  if (platform === 'facebook') {
    const params = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      code,
    });
    const shortRes = await timedFetch(
      `https://graph.facebook.com/v22.0/oauth/access_token?${params.toString()}`,
    );
    const shortJson = (await shortRes.json()) as {
      access_token?: string;
      expires_in?: number;
      error?: { message?: string };
    };
    if (!shortRes.ok || !shortJson.access_token) {
      throw new Error(shortJson.error?.message || 'แลกเปลี่ยนโทเค็น Facebook ไม่สำเร็จ');
    }

    // Exchange for long-lived user token (~60 days)
    const llParams = new URLSearchParams({
      grant_type: 'fb_exchange_token',
      client_id: clientId,
      client_secret: clientSecret,
      fb_exchange_token: shortJson.access_token,
    });
    const llRes = await timedFetch(
      `https://graph.facebook.com/v22.0/oauth/access_token?${llParams.toString()}`,
    );
    const llJson = (await llRes.json()) as {
      access_token?: string;
      expires_in?: number;
    };
    const userToken = llJson.access_token || shortJson.access_token;
    const expiresInSec = llJson.expires_in || shortJson.expires_in || 5184000;

    const meRes = await timedFetch(
      `https://graph.facebook.com/v22.0/me?fields=id,name,picture{url}&access_token=${encodeURIComponent(userToken)}`,
    );
    const meJson = (await meRes.json()) as {
      id?: string;
      name?: string;
      picture?: { data?: { url?: string } };
    };

    const pagesRes = await timedFetch(
      `https://graph.facebook.com/v22.0/me/accounts?fields=id,name,category,access_token,picture{url}&access_token=${encodeURIComponent(userToken)}`,
    );
    const pagesJson = (await pagesRes.json()) as {
      data?: Array<{
        id: string;
        name: string;
        category?: string;
        access_token?: string;
        picture?: { data?: { url?: string } };
      }>;
    };

    const pages: FacebookPageSummary[] = [];
    const pageTokens: Record<string, string> = {};
    for (const p of pagesJson.data || []) {
      pages.push({
        id: p.id,
        name: p.name,
        category: p.category || '',
        pictureUrl: p.picture?.data?.url || '',
      });
      if (p.access_token) {
        pageTokens[p.id] = p.access_token;
      }
    }

    return {
      accessToken: userToken,
      refreshToken: '',
      expiresAtMs: now + expiresInSec * 1000,
      accountId: meJson.id || '',
      accountName: meJson.name || 'บัญชี Facebook',
      accountAvatar: meJson.picture?.data?.url || '',
      pages,
      pageTokens,
      creatorInfo: {},
    };
  }

  if (platform === 'instagram') {
    const form = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
      code,
    });
    const tokenRes = await timedFetch('https://api.instagram.com/oauth/access_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form,
    });
    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      user_id?: string | number;
      error_message?: string;
    };
    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new Error(tokenJson.error_message || 'แลกเปลี่ยนโทเค็น Instagram ไม่สำเร็จ');
    }

    // Exchange for 60-day long-lived Instagram token
    const llParams = new URLSearchParams({
      grant_type: 'ig_exchange_token',
      client_secret: clientSecret,
      access_token: tokenJson.access_token,
    });
    const llRes = await timedFetch(
      `https://graph.instagram.com/access_token?${llParams.toString()}`,
    );
    const llJson = (await llRes.json()) as {
      access_token?: string;
      expires_in?: number;
    };
    const finalToken = llJson.access_token || tokenJson.access_token;
    const expiresInSec = llJson.expires_in || 5184000;

    const meRes = await timedFetch(
      `https://graph.instagram.com/v22.0/me?fields=id,username,name,profile_picture_url,account_type&access_token=${encodeURIComponent(finalToken)}`,
    );
    const meJson = (await meRes.json()) as {
      id?: string;
      username?: string;
      name?: string;
      profile_picture_url?: string;
      account_type?: string;
    };

    if (meJson.account_type && meJson.account_type.toUpperCase() === 'PERSONAL') {
      throw new Error('บัญชี Instagram ต้องเป็นประเภท Business หรือ Creator เท่านั้นจึงจะโพสต์ Reels ผ่าน API ได้');
    }

    return {
      accessToken: finalToken,
      refreshToken: '',
      expiresAtMs: now + expiresInSec * 1000,
      accountId: String(meJson.id || tokenJson.user_id || ''),
      accountName: meJson.username ? `@${meJson.username}` : meJson.name || 'Instagram Business',
      accountAvatar: meJson.profile_picture_url || '',
      pages: [],
      pageTokens: {},
      creatorInfo: {},
    };
  }

  // TikTok v2 OAuth
  const form = new URLSearchParams({
    client_key: clientId,
    client_secret: clientSecret,
    code,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
  });
  if (codeVerifier) form.set('code_verifier', codeVerifier);

  const tokenRes = await timedFetch('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form,
  });
  const tokenJson = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    refresh_expires_in?: number;
    expires_in?: number;
    open_id?: string;
    error_description?: string;
    error?: string;
  };
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(tokenJson.error_description || tokenJson.error || 'แลกเปลี่ยนโทเค็น TikTok ไม่สำเร็จ');
  }

  const userRes = await timedFetch(
    'https://open.tiktokapis.com/v2/user/info/?fields=open_id,avatar_url,display_name,username',
    {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    },
  );
  const userJson = (await userRes.json()) as {
    data?: {
      user?: {
        open_id?: string;
        avatar_url?: string;
        display_name?: string;
        username?: string;
      };
    };
  };
  const user = userJson.data?.user;

  let creatorInfo: TikTokCreatorInfo = {};
  try {
    creatorInfo = await fetchTikTokCreatorInfo(tokenJson.access_token);
  } catch {
    creatorInfo = {};
  }

  return {
    accessToken: tokenJson.access_token,
    refreshToken: tokenJson.refresh_token || '',
    refreshExpiresAtMs: tokenJson.refresh_token ? now + (tokenJson.refresh_expires_in ?? 31536000) * 1000 : undefined,
    expiresAtMs: now + (tokenJson.expires_in ?? 86400) * 1000,
    accountId: user?.open_id || tokenJson.open_id || '',
    accountName: user?.display_name || user?.username || creatorInfo.creatorNickname || 'บัญชี TikTok',
    accountAvatar: user?.avatar_url || creatorInfo.creatorAvatarUrl || '',
    pages: [],
    pageTokens: {},
    creatorInfo,
  };
}

export async function fetchTikTokCreatorInfo(accessToken: string): Promise<TikTokCreatorInfo> {
  const res = await timedFetch('https://open.tiktokapis.com/v2/post/publish/creator_info/query/', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: '{}',
  });
  const json = (await res.json()) as {
    data?: {
      creator_avatar_url?: string;
      creator_username?: string;
      creator_nickname?: string;
      privacy_level_options?: string[];
      stitch_disabled?: boolean;
      duet_disabled?: boolean;
      comment_disabled?: boolean;
      max_video_post_duration_sec?: number;
    };
    error?: { code?: string; message?: string };
  };
  if (!res.ok || (json.error?.code && json.error.code !== 'ok')) {
    throw new Error(json.error?.message || 'ไม่สามารถดึงข้อมูล creator_info จาก TikTok ได้');
  }
  const d = json.data || {};
  return {
    creatorAvatarUrl: d.creator_avatar_url || '',
    creatorUsername: d.creator_username || '',
    creatorNickname: d.creator_nickname || '',
    privacyLevelOptions: d.privacy_level_options || [],
    stitchDisabled: Boolean(d.stitch_disabled),
    duetDisabled: Boolean(d.duet_disabled),
    commentDisabled: Boolean(d.comment_disabled),
    maxVideoDurationSec: d.max_video_post_duration_sec || 600,
    fetchedAt: new Date().toISOString(),
  };
}

export async function refreshPlatformAccessToken(
  platform: PlatformId,
  clientId: string,
  clientSecret: string,
  currentAccessToken: string,
  refreshToken: string,
): Promise<{ accessToken: string; refreshToken: string; expiresAtMs: number }> {
  const now = Date.now();

  if (platform === 'youtube') {
    if (!refreshToken) {
      throw new Error('ไม่มี Refresh Token ของ YouTube กรุณาเชื่อมต่อใหม่');
    }
    const res = await timedFetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
    });
    const json = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error_description?: string;
      error?: string;
    };
    if (!res.ok || !json.access_token) {
      throw new Error(json.error_description || json.error || 'ต่ออายุโทเค็น YouTube ไม่สำเร็จ');
    }
    return {
      accessToken: json.access_token,
      refreshToken: json.refresh_token || refreshToken,
      expiresAtMs: now + (json.expires_in ?? 3600) * 1000,
    };
  }

  if (platform === 'tiktok') {
    if (!refreshToken) {
      throw new Error('ไม่มี Refresh Token ของ TikTok กรุณาเชื่อมต่อใหม่');
    }
    const res = await timedFetch('https://open.tiktokapis.com/v2/oauth/token/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_key: clientId,
        client_secret: clientSecret,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }),
    });
    const json = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error_description?: string;
      error?: string;
    };
    if (!res.ok || !json.access_token) {
      throw new Error(json.error_description || json.error || 'ต่ออายุโทเค็น TikTok ไม่สำเร็จ');
    }
    return {
      accessToken: json.access_token,
      refreshToken: json.refresh_token || refreshToken,
      expiresAtMs: now + (json.expires_in ?? 86400) * 1000,
    };
  }

  if (platform === 'instagram') {
    const params = new URLSearchParams({
      grant_type: 'ig_refresh_token',
      access_token: currentAccessToken,
    });
    const res = await timedFetch(`https://graph.instagram.com/refresh_access_token?${params.toString()}`);
    const json = (await res.json()) as {
      access_token?: string;
      expires_in?: number;
      error?: { message?: string };
    };
    if (!res.ok || !json.access_token) {
      throw new Error(json.error?.message || 'ต่ออายุโทเค็น Instagram ไม่สำเร็จ');
    }
    return {
      accessToken: json.access_token,
      refreshToken: '',
      expiresAtMs: now + (json.expires_in ?? 5184000) * 1000,
    };
  }

  // Facebook long-lived user tokens cannot be silently refreshed after expiration without re-auth;
  // verify validity via debug/me call.
  const verifyRes = await timedFetch(
    `https://graph.facebook.com/v22.0/me?fields=id&access_token=${encodeURIComponent(currentAccessToken)}`,
  );
  if (!verifyRes.ok) {
    throw new Error('โทเค็น Facebook หมดอายุหรือถูกยกเลิกสิทธิ์ กรุณาเชื่อมต่อใหม่');
  }
  return {
    accessToken: currentAccessToken,
    refreshToken: '',
    expiresAtMs: now + 30 * 24 * 60 * 60 * 1000,
  };
}
