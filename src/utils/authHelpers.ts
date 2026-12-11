export type AuthErrorProvider = 'email' | 'google';

export interface MappedAuthError {
  message: string;
  silent: boolean;
  suggestNewTab: boolean;
}

export function mapFirebaseAuthError(
  err: unknown,
  provider: AuthErrorProvider = 'email',
  currentDomain = typeof window !== 'undefined' ? window.location.hostname : '',
): MappedAuthError {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code: string }).code) : '';

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return { message: '', silent: true, suggestNewTab: false };
  }

  if (
    code === 'auth/popup-blocked' ||
    code === 'auth/operation-not-supported-in-this-environment'
  ) {
    return {
      message:
        'เบราว์เซอร์บล็อกหน้าต่างป๊อปอัป หรือสภาพแวดล้อมนี้ไม่รองรับป๊อปอัป กรุณาอนุญาตป๊อปอัปหรือลองเปิดแอปในแท็บใหม่',
      silent: false,
      suggestNewTab: true,
    };
  }

  if (code === 'auth/unauthorized-domain') {
    const domainLabel = currentDomain || 'โดเมนนี้';
    return {
      message: `โดเมน ${domainLabel} ยังไม่ได้รับอนุญาตให้เข้าสู่ระบบ กรุณาเพิ่มโดเมนนี้ใน Firebase > Authentication > Settings > Authorized domains`,
      silent: false,
      suggestNewTab: false,
    };
  }

  if (code === 'auth/account-exists-with-different-credential') {
    return {
      message:
        'อีเมลนี้ลงทะเบียนด้วยวิธีอื่นไว้แล้ว กรุณาเข้าสู่ระบบด้วยวิธีที่เคยใช้ (เช่น อีเมลและรหัสผ่าน หรือ Google)',
      silent: false,
      suggestNewTab: false,
    };
  }

  if (code === 'auth/network-request-failed') {
    return {
      message: 'ไม่สามารถเชื่อมต่อเครือข่ายได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่อีกครั้ง',
      silent: false,
      suggestNewTab: false,
    };
  }

  if (code === 'auth/operation-not-allowed') {
    return {
      message:
        provider === 'google'
          ? 'ยังไม่ได้เปิดใช้งานการเข้าสู่ระบบด้วย Google ใน Firebase Console (Authentication > Sign-in method > Google)'
          : 'ยังไม่ได้เปิดใช้งานการเข้าสู่ระบบด้วยอีเมลและรหัสผ่านใน Firebase Console (Authentication > Sign-in method)',
      silent: false,
      suggestNewTab: false,
    };
  }

  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return {
      message: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง',
      silent: false,
      suggestNewTab: false,
    };
  }

  if (code === 'auth/email-already-in-use') {
    return {
      message: 'อีเมลนี้ถูกใช้งานแล้ว กรุณาเข้าสู่ระบบหรือตั้งรหัสผ่านใหม่',
      silent: false,
      suggestNewTab: false,
    };
  }

  if (code === 'auth/weak-password') {
    return {
      message: 'รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร',
      silent: false,
      suggestNewTab: false,
    };
  }

  if (code === 'auth/invalid-email') {
    return {
      message: 'รูปแบบอีเมลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง',
      silent: false,
      suggestNewTab: false,
    };
  }

  if (code === 'auth/too-many-requests') {
    return {
      message: 'มีการทำรายการถี่เกินไป กรุณารอสักครู่แล้วลองใหม่อีกครั้ง',
      silent: false,
      suggestNewTab: false,
    };
  }

  if (code === 'auth/user-disabled') {
    return {
      message: 'บัญชีนี้ถูกระงับการใช้งานชั่วคราว กรุณาติดต่อผู้ดูแลระบบ',
      silent: false,
      suggestNewTab: false,
    };
  }

  return {
    message: 'ไม่สามารถดำเนินการยืนยันตัวตนได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง',
    silent: false,
    suggestNewTab: false,
  };
}

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  if (!password) {
    return { score: 0, label: '' };
  }

  let points = 0;
  if (password.length >= 6) points += 1;
  if (password.length >= 10) points += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) points += 1;
  if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) points += 1;

  if (password.length < 6 || points <= 1) {
    return { score: 1, label: 'อ่อน' };
  }
  if (points === 2) {
    return { score: 2, label: 'ปานกลาง' };
  }
  if (points === 3) {
    return { score: 3, label: 'ดี' };
  }
  return { score: 4, label: 'แข็งแรงมาก' };
}
