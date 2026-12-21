import fs from 'node:fs';
import path from 'node:path';
import { cert, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
}

let cachedConfig: FirebaseAppletConfig | null = null;

export function getFirebaseAppletConfig(): FirebaseAppletConfig {
  if (cachedConfig) return cachedConfig;
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (!fs.existsSync(configPath)) {
    throw new Error('ไม่พบไฟล์ firebase-applet-config.json กรุณาตั้งค่า Firebase ก่อน');
  }
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirebaseAppletConfig;
  if (!raw.projectId || raw.projectId === 'remixed-project-id') {
    throw new Error('ยังไม่ได้ตั้งค่าโปรเจกต์ Firebase ใน firebase-applet-config.json');
  }
  cachedConfig = raw;
  return raw;
}

export function getFirebaseAdminApp() {
  const cfg = getFirebaseAppletConfig();
  if (getApps().length) return getApp();
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return initializeApp({ projectId: cfg.projectId });
  const account = JSON.parse(raw);
  if (account.project_id !== cfg.projectId) throw new Error('บัญชีบริการต้องเป็นของโปรเจกต์ Autoport');
  return initializeApp({ projectId: cfg.projectId, credential: cert(account) });
}

export function getAdminDb(): Firestore {
  const app = getFirebaseAdminApp();
  const cfg = getFirebaseAppletConfig();
  if (cfg.firestoreDatabaseId && cfg.firestoreDatabaseId !== '(default)') {
    return getFirestore(app, cfg.firestoreDatabaseId);
  }
  return getFirestore(app);
}

export async function verifyFirebaseBearerToken(authHeader: string | undefined): Promise<DecodedIdToken> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new AuthError('ไม่พบโทเค็นยืนยันตัวตน กรุณาเข้าสู่ระบบใหม่', 401);
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    throw new AuthError('โทเค็นยืนยันตัวตนไม่ถูกต้อง', 401);
  }
  const app = getFirebaseAdminApp();
  const decoded = await getAuth(app).verifyIdToken(token);
  if (!decoded.email_verified) {
    throw new AuthError('กรุณายืนยันอีเมลของคุณก่อนใช้งานระบบ', 403);
  }
  return decoded;
}

export async function createTemporaryStorageReadUrl(
  storagePath: string,
  expiresMinutes = 45,
): Promise<string> {
  const app = getFirebaseAdminApp();
  const cfg = getFirebaseAppletConfig();
  if (!cfg.storageBucket) {
    throw new Error('ยังไม่ได้ตั้งค่า storageBucket ใน firebase-applet-config.json');
  }
  const bucket = getStorage(app).bucket(cfg.storageBucket);
  const file = bucket.file(storagePath);
  const [signedUrl] = await file.getSignedUrl({
    version: 'v4',
    action: 'read',
    expires: Date.now() + expiresMinutes * 60 * 1000,
  });
  return signedUrl;
}

export function translateAdminError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('7 PERMISSION_DENIED') ||
    msg.includes('Could not load the default credentials') ||
    msg.includes('iam.serviceAccounts.signBlob')
  ) {
    return {
      status: 503,
      message:
        'เซิร์ฟเวอร์ยังไม่มีสิทธิ์ IAM สำหรับเข้าถึง Firestore/Storage (หากรันบน Starter Tier กรุณาอัปเกรดโปรเจกต์เป็นแบบเจ้าของเองและให้สิทธิ์ roles/datastore.user + Service Account Token Creator บน Cloud Run)',
    };
  }
  if (msg.includes('ENCRYPTION_KEY')) {
    return { status: 500, message: msg };
  }
  return { status: 500, message: msg };
}

export class AuthError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 401) {
    super(message);
    this.statusCode = statusCode;
  }
}
