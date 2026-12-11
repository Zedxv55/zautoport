import crypto from 'node:crypto';

const ALGO = 'aes-256-gcm';
const IV_BYTES = 12;

export function parseEncryptionKey(rawKey: string | undefined): Buffer {
  const trimmed = (rawKey || '').trim();
  if (!trimmed) {
    throw new Error(
      'ยังไม่ได้ตั้งค่า ENCRYPTION_KEY ใน Secrets (ต้องเป็นรหัส 64 ตัวอักษรฐานสิบหก หรือ Base64 ขนาด 32 ไบต์)',
    );
  }

  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }

  const base64Buf = Buffer.from(trimmed, 'base64');
  if (base64Buf.length === 32) {
    return base64Buf;
  }

  const utf8Buf = Buffer.from(trimmed, 'utf8');
  if (utf8Buf.length === 32) {
    return utf8Buf;
  }

  throw new Error(
    'รูปแบบ ENCRYPTION_KEY ไม่ถูกต้อง (ต้องมีความยาว 32 ไบต์ เช่น 64 ตัวอักษรฐานสิบหก)',
  );
}

export function encryptSecret(plaintext: string, rawKey: string | undefined = process.env['ENCRYPTION_KEY']): string {
  if (!plaintext) return '';
  const key = parseEncryptionKey(rawKey);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(payload: string, rawKey: string | undefined = process.env['ENCRYPTION_KEY']): string {
  if (!payload) return '';
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('ข้อมูลที่เข้ารหัสไม่ถูกต้องหรือไม่รองรับ');
  }
  const key = parseEncryptionKey(rawKey);
  const iv = Buffer.from(parts[1], 'base64');
  const authTag = Buffer.from(parts[2], 'base64');
  const ciphertext = Buffer.from(parts[3], 'base64');
  const decipher = crypto.createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export function maskClientId(clientId: string): string {
  const trimmed = clientId.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) {
    return `${trimmed.slice(0, 2)}••••${trimmed.slice(-2)}`;
  }
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
