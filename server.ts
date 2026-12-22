import { registerBrowserConnect } from './server/browserConnect.ts';
import 'dotenv/config';
import { registerSocialPost } from './server/socialPost.ts';
import { registerServerQueue } from './server/serverQueue.ts';
import { registerAdmin } from './server/admin.ts';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { FieldValue } from 'firebase-admin/firestore';
import type { PlatformId } from './src/types/autoport.ts';
import { PLATFORM_ORDER } from './src/types/autoport.ts';
import { decryptSecret, encryptSecret, maskClientId, timingSafeEqualStrings } from './server/crypto.ts';
import {
  AuthError,
  getAdminDb,
  translateAdminError,
  verifyFirebaseBearerToken,
} from './server/firebaseAdmin.ts';
import {
  STATE_COOKIE_NAME,
  buildAuthorizeUrl,
  consumeOAuthState,
  createOAuthState,
  exchangeCodeAndFetchProfile,
  fetchTikTokCreatorInfo,
  getRedirectUri,
  renderOAuthCallbackHtml,
} from './server/oauth.ts';
import { runDueJobs } from './server/cronRunner.ts';
import { ensureValidAccessToken, type PlatformSecretRecord } from './server/publishers.ts';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '256kb' }));
app.use(cookieParser());
registerBrowserConnect(app);
registerSocialPost(app);
registerServerQueue(app);
registerAdmin(app);

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
};

function isValidPlatformParam(val: string | undefined): val is PlatformId {
  return Boolean(val && PLATFORM_ORDER.includes(val as PlatformId));
}

function handleRouteError(res: Response, err: unknown) {
  if (err instanceof AuthError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  const translated = translateAdminError(err);
  res.status(translated.status).json({ error: translated.message });
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true, service: 'autoport',
    ...(process.env.VERCEL ? {
      publishingConfigured: Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim() && process.env.ENCRYPTION_KEY?.trim()),
    } : {}),
  });
});

// Save encrypted Client ID & Client Secret for a user's platform
app.post('/api/platforms/:platform/credentials', async (req: Request, res: Response) => {
  const platformParam = String(req.params['platform'] || '');
  if (!isValidPlatformParam(platformParam)) {
    res.status(400).json({ error: 'แพลตฟอร์มไม่ถูกต้อง' });
    return;
  }

  try {
    const decoded = await verifyFirebaseBearerToken(req.headers.authorization);
    const clientId = typeof req.body?.clientId === 'string' ? req.body.clientId.trim() : '';
    const clientSecret =
      typeof req.body?.clientSecret === 'string' ? req.body.clientSecret.trim() : '';

    if (!clientId || !clientSecret) {
      res.status(400).json({ error: 'กรุณากรอกทั้ง Client ID และ Client Secret' });
      return;
    }

    const encryptedClientId = encryptSecret(clientId);
    const encryptedClientSecret = encryptSecret(clientSecret);
    const maskedClientId = maskClientId(clientId);

    const db = getAdminDb();
    const connId = `${decoded.uid}_${platformParam}`;
    const secretRef = db.collection('platform_secrets').doc(connId);
    const connRef = db.collection('platform_connections').doc(connId);

    const existingConn = await connRef.get();
    const prevData = existingConn.exists ? existingConn.data() : null;

    await secretRef.set(
      {
        ownerId: decoded.uid,
        platform: platformParam,
        encryptedClientId,
        encryptedClientSecret,
        encryptedAccessToken: '',
        encryptedRefreshToken: '',
        encryptedPageTokens: '',
        tokenExpiresAtMs: 0,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

    await connRef.set({
      ownerId: decoded.uid,
      platform: platformParam,
      hasCredentials: true,
      maskedClientId,
      status: prevData?.['status'] === 'connected' ? 'connected' : 'disconnected',
      accountId: String(prevData?.['accountId'] || ''),
      accountName: String(prevData?.['accountName'] || ''),
      accountAvatar: String(prevData?.['accountAvatar'] || ''),
      pages: Array.isArray(prevData?.['pages']) ? prevData['pages'] : [],
      selectedPageId: String(prevData?.['selectedPageId'] || ''),
      creatorInfo:
        prevData?.['creatorInfo'] && typeof prevData['creatorInfo'] === 'object'
          ? prevData['creatorInfo']
          : {},
      tokenExpiresAt: String(prevData?.['tokenExpiresAt'] || ''),
      lastError: '',
      updatedAt: FieldValue.serverTimestamp(),
    });

    res.json({ ok: true, maskedClientId, redirectUri: getRedirectUri(platformParam) });
  } catch (err) {
    handleRouteError(res, err);
  }
});

// Generate OAuth popup URL (requires Firebase ID token)
app.get('/api/platforms/:platform/auth-url', async (req: Request, res: Response) => {
  const platformParam = String(req.params['platform'] || '');
  if (!isValidPlatformParam(platformParam)) {
    res.status(400).json({ error: 'แพลตฟอร์มไม่ถูกต้อง' });
    return;
  }

  try {
    const decoded = await verifyFirebaseBearerToken(req.headers.authorization);
    const db = getAdminDb();
    const connId = `${decoded.uid}_${platformParam}`;
    const secretSnap = await db.collection('platform_secrets').doc(connId).get();

    if (!secretSnap.exists) {
      res.status(400).json({
        error: 'ยังไม่ได้ตั้งค่า Client ID และ Client Secret ของแพลตฟอร์มนี้ กรุณากดปุ่มตั้งค่าก่อน',
      });
      return;
    }

    const secretData = secretSnap.data() as PlatformSecretRecord;
    const clientId = decryptSecret(secretData.encryptedClientId);
    if (!clientId) {
      res.status(400).json({ error: 'ไม่พบ Client ID กรุณาตั้งค่าใหม่' });
      return;
    }

    const usePkce = platformParam === 'tiktok' || platformParam === 'youtube';
    const { state, nonce, codeChallenge } = createOAuthState(decoded.uid, platformParam, usePkce);

    res.cookie(STATE_COOKIE_NAME, nonce, {
      ...STATE_COOKIE_BASE,
      path: `/auth/callback/${platformParam}`,
      maxAge: 10 * 60 * 1000,
    });

    const url = buildAuthorizeUrl(platformParam, clientId, state, codeChallenge);
    res.json({ url });
  } catch (err) {
    handleRouteError(res, err);
  }
});

// OAuth callback handler (supports both trailing slash and without)
app.get(
  ['/auth/callback/:platform', '/auth/callback/:platform/'],
  async (req: Request, res: Response) => {
    const platformParam = String(req.params['platform'] || '');
    if (!isValidPlatformParam(platformParam)) {
      res.status(400).send('Invalid platform');
      return;
    }

    const errorParam =
      typeof req.query['error_description'] === 'string'
        ? req.query['error_description']
        : typeof req.query['error'] === 'string'
          ? req.query['error']
          : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const cookieNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, {
      ...STATE_COOKIE_BASE,
      path: `/auth/callback/${platformParam}`,
    });

    const pending = consumeOAuthState(state, cookieNonce, platformParam);
    if (errorParam || !code || !pending) {
      res
        .status(400)
        .type('html')
        .send(
          renderOAuthCallbackHtml(
            false,
            platformParam,
            errorParam || 'การตรวจสอบความปลอดภัย OAuth State ไม่ผ่าน กรุณาลองเชื่อมต่อใหม่',
          ),
        );
      return;
    }

    try {
      const db = getAdminDb();
      const connId = `${pending.uid}_${platformParam}`;
      const secretRef = db.collection('platform_secrets').doc(connId);
      const connRef = db.collection('platform_connections').doc(connId);

      const secretSnap = await secretRef.get();
      if (!secretSnap.exists) {
        throw new Error('ไม่พบข้อมูล Client Secret สำหรับบัญชีนี้');
      }

      const secretData = secretSnap.data() as PlatformSecretRecord;
      const clientId = decryptSecret(secretData.encryptedClientId);
      const clientSecret = decryptSecret(secretData.encryptedClientSecret);

      const exchange = await exchangeCodeAndFetchProfile(
        platformParam,
        code,
        clientId,
        clientSecret,
        pending.codeVerifier,
      );

      await secretRef.update({
        encryptedAccessToken: encryptSecret(exchange.accessToken),
        encryptedRefreshToken: exchange.refreshToken
          ? encryptSecret(exchange.refreshToken)
          : secretData.encryptedRefreshToken || '',
        encryptedPageTokens:
          Object.keys(exchange.pageTokens).length > 0
            ? encryptSecret(JSON.stringify(exchange.pageTokens))
            : '',
        tokenExpiresAtMs: exchange.expiresAtMs,
        updatedAt: FieldValue.serverTimestamp(),
      });

      const firstPageId = exchange.pages[0]?.id || '';
      await connRef.set(
        {
          ownerId: pending.uid,
          platform: platformParam,
          hasCredentials: true,
          maskedClientId: maskClientId(clientId),
          status: 'connected',
          accountId: exchange.accountId,
          accountName: exchange.accountName,
          accountAvatar: exchange.accountAvatar,
          pages: exchange.pages,
          selectedPageId: firstPageId,
          creatorInfo: exchange.creatorInfo,
          tokenExpiresAt: new Date(exchange.expiresAtMs).toISOString(),
          lastError: '',
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      res.type('html').send(renderOAuthCallbackHtml(true, platformParam));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'เชื่อมต่อบัญชีไม่สำเร็จ';
      res.status(500).type('html').send(renderOAuthCallbackHtml(false, platformParam, msg));
    }
  },
);

// Disconnect platform (keeps encrypted Client ID/Secret or clears tokens)
app.post('/api/platforms/:platform/disconnect', async (req: Request, res: Response) => {
  const platformParam = String(req.params['platform'] || '');
  if (!isValidPlatformParam(platformParam)) {
    res.status(400).json({ error: 'แพลตฟอร์มไม่ถูกต้อง' });
    return;
  }

  try {
    const decoded = await verifyFirebaseBearerToken(req.headers.authorization);
    const db = getAdminDb();
    const connId = `${decoded.uid}_${platformParam}`;
    const secretRef = db.collection('platform_secrets').doc(connId);
    const connRef = db.collection('platform_connections').doc(connId);

    const secretSnap = await secretRef.get();
    const hasCreds = secretSnap.exists;
    if (hasCreds) {
      await secretRef.update({
        encryptedAccessToken: '',
        encryptedRefreshToken: '',
        encryptedPageTokens: '',
        tokenExpiresAtMs: 0,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    await connRef.set(
      {
        status: hasCreds ? 'disconnected' : 'unconfigured',
        accountId: '',
        accountName: '',
        accountAvatar: '',
        pages: [],
        selectedPageId: '',
        creatorInfo: {},
        tokenExpiresAt: '',
        lastError: '',
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err);
  }
});

// Select Facebook Page
app.post('/api/platforms/facebook/select-page', async (req: Request, res: Response) => {
  try {
    const decoded = await verifyFirebaseBearerToken(req.headers.authorization);
    const pageId = typeof req.body?.pageId === 'string' ? req.body.pageId.trim() : '';
    if (!pageId) {
      res.status(400).json({ error: 'กรุณาเลือกเพจ Facebook' });
      return;
    }

    const db = getAdminDb();
    const connRef = db.collection('platform_connections').doc(`${decoded.uid}_facebook`);
    const snap = await connRef.get();
    if (!snap.exists || snap.data()?.['ownerId'] !== decoded.uid) {
      res.status(404).json({ error: 'ไม่พบการเชื่อมต่อ Facebook' });
      return;
    }

    await connRef.update({
      selectedPageId: pageId,
      updatedAt: FieldValue.serverTimestamp(),
    });
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err);
  }
});

// Refresh live TikTok creator_info before Direct Post confirmation
app.get('/api/platforms/tiktok/creator-info', async (req: Request, res: Response) => {
  try {
    const decoded = await verifyFirebaseBearerToken(req.headers.authorization);
    const db = getAdminDb();
    const connId = `${decoded.uid}_tiktok`;
    const connRef = db.collection('platform_connections').doc(connId);
    const secretRef = db.collection('platform_secrets').doc(connId);

    const [connSnap, secretSnap] = await Promise.all([connRef.get(), secretRef.get()]);
    if (!connSnap.exists || !secretSnap.exists) {
      res.status(400).json({ error: 'ยังไม่ได้เชื่อมต่อบัญชี TikTok' });
      return;
    }

    const secretData = secretSnap.data() as PlatformSecretRecord;
    const { accessToken } = await ensureValidAccessToken(secretData, async (updated) => {
      await secretRef.update({ ...updated, updatedAt: FieldValue.serverTimestamp() });
      await connRef.update({
        tokenExpiresAt: new Date(updated.tokenExpiresAtMs).toISOString(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    const creatorInfo = await fetchTikTokCreatorInfo(accessToken);
    await connRef.update({
      creatorInfo,
      accountName: creatorInfo.creatorNickname || creatorInfo.creatorUsername || 'บัญชี TikTok',
      accountAvatar: creatorInfo.creatorAvatarUrl || '',
      updatedAt: FieldValue.serverTimestamp(),
    });

    res.json({ creatorInfo });
  } catch (err) {
    handleRouteError(res, err);
  }
});

// Immediate dispatch for user's own "โพสต์เลย" jobs (shares exact same transactional runner)
app.post('/api/jobs/dispatch-now', async (req: Request, res: Response) => {
  try {
    const decoded = await verifyFirebaseBearerToken(req.headers.authorization);
    const db = getAdminDb();
    const summary = await runDueJobs(db, decoded.uid);
    res.json({ ok: true, summary });
  } catch (err) {
    handleRouteError(res, err);
  }
});

// Google Cloud Scheduler 1-minute cron endpoint (protected by CRON_SECRET)
app.post('/api/cron/run', async (req: Request, res: Response) => {
  const expectedSecret = (process.env['CRON_SECRET'] || '').trim();
  if (!expectedSecret) {
    res.status(500).json({ error: 'ยังไม่ได้ตั้งค่า CRON_SECRET บนเซิร์ฟเวอร์' });
    return;
  }

  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ')
    ? authHeader.slice('Bearer '.length).trim()
    : '';
  const headerSecret =
    typeof req.headers['x-cron-secret'] === 'string' ? req.headers['x-cron-secret'].trim() : '';
  const provided = bearerToken || headerSecret;

  if (!provided || !timingSafeEqualStrings(provided, expectedSecret)) {
    res.status(401).json({ error: 'Unauthorized cron request' });
    return;
  }

  try {
    const db = getAdminDb();
    const summary = await runDueJobs(db);
    res.json({ ok: true, summary });
  } catch (err) {
    handleRouteError(res, err);
  }
});

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  if (process.env['NODE_ENV'] !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Autoport server listening on http://0.0.0.0:${port}`);
  });
}

// Vercel invokes the same Express handlers through api/index.js.
export default app;
if (!process.env.VERCEL) void startServer();
