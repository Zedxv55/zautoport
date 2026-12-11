import { useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import { ArrowRight, CheckCircle2, KeyRound, Mail, RefreshCw, ShieldCheck } from 'lucide-react';
import { auth } from '../lib/firebase';

export type LegalPageKind = 'privacy' | 'terms' | 'data-deletion';

function mapFirebaseAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code: string }).code) : '';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง';
  }
  if (code === 'auth/email-already-in-use') {
    return 'อีเมลนี้ถูกใช้งานแล้ว กรุณาเข้าสู่ระบบหรือใช้ฟีเจอร์ลืมรหัสผ่าน';
  }
  if (code === 'auth/weak-password') {
    return 'รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร';
  }
  if (code === 'auth/invalid-email') {
    return 'รูปแบบอีเมลไม่ถูกต้อง';
  }
  if (code === 'auth/too-many-requests') {
    return 'มีการส่งคำขอถี่เกินไป กรุณารอสักครู่แล้วลองใหม่';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'ยังไม่ได้เปิดใช้งานระบบเข้าสู่ระบบด้วยอีเมลและรหัสผ่านใน Firebase Console (Authentication > Sign-in method)';
  }
  return err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการยืนยันตัวตน';
}

export function EmailVerificationGate({
  user,
  onVerified,
}: {
  user: User;
  onVerified: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const handleResend = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await sendEmailVerification(user);
      setMessage('ส่งลิงก์ยืนยันอีเมลไปยังกล่องข้อความของคุณแล้ว กรุณาตรวจสอบทั้งโฟลเดอร์หลักและสแปม');
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCheck = async () => {
    setBusy(true);
    setError('');
    try {
      await user.reload();
      await user.getIdToken(true);
      if (user.emailVerified) {
        onVerified();
      } else {
        setError('ระบบยังไม่พบการยืนยันอีเมล กรุณากดลิงก์ในอีเมลของคุณก่อน แล้วลองกดตรวจสอบอีกครั้ง');
      }
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#090D16] text-slate-100 flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 text-sky-400 text-sm font-medium">
            <Mail className="w-4 h-4" />
            <span>ยืนยันอีเมลเพื่อเริ่มใช้งาน</span>
          </div>
          <h1 className="text-xl font-semibold text-slate-50">ตรวจสอบกล่องอีเมลของคุณ</h1>
          <p className="text-sm text-slate-400 leading-relaxed">
            เราส่งอีเมลยืนยันไปที่ <span className="text-slate-200 font-medium">{user.email}</span>{' '}
            เพื่อความปลอดภัยของข้อมูลและโทเค็นแพลตฟอร์ม กรุณายืนยันอีเมลก่อนเข้าใช้งาน Autoport
          </p>
        </div>

        {message && (
          <div className="p-3 rounded-lg bg-emerald-950/50 border border-emerald-800/70 text-emerald-200 text-xs leading-relaxed">
            {message}
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-rose-950/50 border border-rose-800/70 text-rose-200 text-xs leading-relaxed"
          >
            {error}
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={handleCheck}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-semibold text-sm transition-colors"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>ฉันยืนยันอีเมลแล้ว (ตรวจสอบสถานะ)</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={handleResend}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 font-medium text-sm transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
            <span>ส่งอีเมลยืนยันอีกครั้ง</span>
          </button>

          <button
            type="button"
            onClick={() => signOut(auth)}
            className="w-full px-4 py-2 text-xs text-slate-400 hover:text-slate-200 transition-colors"
          >
            ออกจากระบบ
          </button>
        </div>
      </div>
    </div>
  );
}

export function AuthScreen({
  onOpenLegal,
}: {
  onOpenLegal: (kind: LegalPageKind) => void;
}) {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('กรุณากรอกอีเมลของคุณ');
      return;
    }

    if (mode !== 'reset' && password.length < 6) {
      setError('รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร');
      return;
    }

    if (mode === 'register' && password !== confirmPassword) {
      setError('รหัสผ่านและการยืนยันรหัสผ่านไม่ตรงกัน');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'login') {
        await signInWithEmailAndPassword(auth, trimmedEmail, password);
      } else if (mode === 'register') {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        await sendEmailVerification(cred.user);
      } else {
        await sendPasswordResetEmail(auth, trimmedEmail);
        setNotice('ส่งลิงก์ตั้งรหัสผ่านใหม่ไปยังอีเมลของคุณแล้ว กรุณาตรวจสอบกล่องจดหมาย');
      }
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#090D16] text-slate-100 flex flex-col justify-between">
      <header className="px-6 py-4 border-b border-slate-800/80 flex items-center justify-between gap-8 max-w-6xl w-full mx-auto">
        <span className="font-display text-lg font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0">
          Autoport
        </span>
        <nav className="flex items-center gap-6 text-sm text-slate-400">
          <button
            type="button"
            onClick={() => onOpenLegal('privacy')}
            className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            นโยบายความเป็นส่วนตัว
          </button>
          <button
            type="button"
            onClick={() => onOpenLegal('terms')}
            className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 hidden sm:inline"
          >
            ข้อกำหนดการใช้งาน
          </button>
        </nav>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="max-w-4xl w-full grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <section className="lg:col-span-6 space-y-5">
            <h1 className="font-display text-3xl sm:text-4xl font-bold text-slate-50 leading-tight text-balance">
              ส่งวิดีโอไปทุกแพลตฟอร์มในเวิร์กโฟลว์เดียว
            </h1>
            <p className="text-slate-400 text-sm sm:text-base leading-relaxed">
              เชื่อมต่อ Facebook Pages, Instagram Reels, YouTube และ TikTok ผ่าน API ทางการ
              ลากเส้นกำหนดปลายทาง อัปโหลดวิดีโอตรงเข้าสู่ระบบคิว และตั้งเวลาโพสต์ล่วงหน้าตามเวลาไทยอัตโนมัติ
            </p>
            <div className="space-y-2.5 pt-2 text-xs sm:text-sm text-slate-300">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" />
                <span>เข้ารหัส Client Secret และ Token ด้วย AES-256-GCM บนเซิร์ฟเวอร์</span>
              </div>
              <div className="flex items-center gap-2.5">
                <KeyRound className="w-4 h-4 text-sky-400 shrink-0" />
                <span>เชื่อมต่อแบบ OAuth 2.0 Popup ไม่มีการเก็บรหัสผ่านบัญชีโซเชียล</span>
              </div>
            </div>
          </section>

          <section className="lg:col-span-6">
            <div className="bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-5">
              <div className="flex items-center gap-1 p-1 bg-slate-900 rounded-lg border border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                    setNotice('');
                  }}
                  className={`flex-1 py-2 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    mode === 'login'
                      ? 'bg-slate-800 text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  เข้าสู่ระบบ
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError('');
                    setNotice('');
                  }}
                  className={`flex-1 py-2 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    mode === 'register'
                      ? 'bg-slate-800 text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  สมัครสมาชิก
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('reset');
                    setError('');
                    setNotice('');
                  }}
                  className={`flex-1 py-2 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    mode === 'reset'
                      ? 'bg-slate-800 text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  ลืมรหัสผ่าน
                </button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300">
                    อีเมล
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.com"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
                  />
                </div>

                {mode !== 'reset' && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-password"
                      className="block text-xs font-medium text-slate-300"
                    >
                      รหัสผ่าน
                    </label>
                    <input
                      id="auth-password"
                      type="password"
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="อย่างน้อย 6 ตัวอักษร"
                      className="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
                    />
                  </div>
                )}

                {mode === 'register' && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-confirm-password"
                      className="block text-xs font-medium text-slate-300"
                    >
                      ยืนยันรหัสผ่าน
                    </label>
                    <input
                      id="auth-confirm-password"
                      type="password"
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="กรอกรหัสผ่านอีกครั้ง"
                      className="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
                    />
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-rose-950/60 border border-rose-800/80 text-rose-200 text-xs leading-relaxed"
                  >
                    {error}
                  </div>
                )}

                {notice && (
                  <div className="p-3 rounded-lg bg-emerald-950/60 border border-emerald-800/80 text-emerald-200 text-xs leading-relaxed">
                    {notice}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-semibold text-sm transition-colors"
                >
                  <span>
                    {busy
                      ? 'กำลังดำเนินการ...'
                      : mode === 'login'
                        ? 'เข้าสู่ระบบ'
                        : mode === 'register'
                          ? 'สร้างบัญชีและส่งอีเมลยืนยัน'
                          : 'ส่งอีเมลตั้งรหัสผ่านใหม่'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            </div>
          </section>
        </div>
      </main>

      <footer className="px-6 py-4 border-t border-slate-800/80 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-4 max-w-6xl w-full mx-auto">
        <span>Autoport · เขตเวลา Asia/Bangkok</span>
        <div className="flex items-center gap-5">
          <button
            type="button"
            onClick={() => onOpenLegal('privacy')}
            className="hover:text-slate-300 transition-colors"
          >
            นโยบายความเป็นส่วนตัว
          </button>
          <button
            type="button"
            onClick={() => onOpenLegal('terms')}
            className="hover:text-slate-300 transition-colors"
          >
            ข้อกำหนดการใช้งาน
          </button>
          <button
            type="button"
            onClick={() => onOpenLegal('data-deletion')}
            className="hover:text-slate-300 transition-colors"
          >
            วิธีลบข้อมูล
          </button>
        </div>
      </footer>
    </div>
  );
}
