import { useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
} from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import { evaluatePasswordStrength, mapFirebaseAuthError } from '../utils/authHelpers';
import { AutoportLogo } from './AutoportLogo';
import { AuthShowcase } from './AuthShowcase';
import { PlatformLogo } from './PlatformLogos';
import type { PlatformId } from '../types/autoport';

export type LegalPageKind = 'privacy' | 'terms' | 'data-deletion';

const MOBILE_PLATFORMS: PlatformId[] = ['facebook', 'instagram', 'youtube', 'tiktok'];

function GoogleGLogo() {
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
      />
    </svg>
  );
}

export function EmailVerificationGate({
  user,
  onVerified,
}: {
  user: User;
  onVerified: () => void;
}) {
  const [busyAction, setBusyAction] = useState<'check' | 'resend' | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const prefersReducedMotion = useReducedMotion();
  const isBusy = busyAction !== null;

  const handleResend = async () => {
    setBusyAction('resend');
    setError('');
    setMessage('');
    try {
      await sendEmailVerification(user);
      setMessage('ส่งลิงก์ยืนยันอีเมลไปยังกล่องข้อความของคุณแล้ว กรุณาตรวจสอบทั้งโฟลเดอร์หลักและสแปม');
    } catch (err) {
      const mapped = mapFirebaseAuthError(err, 'email');
      if (!mapped.silent) setError(mapped.message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleCheck = async () => {
    setBusyAction('check');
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
      const mapped = mapFirebaseAuthError(err, 'email');
      if (!mapped.silent) setError(mapped.message);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen relative overflow-hidden bg-[#070B14] text-slate-100 flex items-center justify-center p-5 sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -left-24 w-[380px] h-[380px] rounded-full bg-[#38BDF8]/14 blur-[120px]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -right-24 w-[380px] h-[380px] rounded-full bg-[#8B5CF6]/16 blur-[120px]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 auth-node-grid opacity-35"
        />

        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: 'easeOut' }}
          className="relative z-10 max-w-[440px] w-full bg-[#0D1320]/95 border border-slate-800/90 rounded-2xl p-6 sm:p-8 shadow-2xl shadow-black/50 backdrop-blur-md space-y-6"
        >
          <div className="flex items-center justify-between">
            <AutoportLogo size="md" />
          </div>

          <div className="space-y-2.5">
            <div className="inline-flex items-center gap-2 text-sky-400 text-xs font-medium">
              <Mail className="w-4 h-4 shrink-0" />
              <span>ยืนยันอีเมลเพื่อเริ่มใช้งาน</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-slate-50">
              ตรวจสอบกล่องอีเมลของคุณ
            </h1>
            <p className="text-sm text-slate-400 leading-relaxed">
              เราส่งลิงก์ยืนยันไปที่{' '}
              <span className="text-slate-100 font-medium break-all">{user.email}</span>{' '}
              กรุณากดยืนยันในอีเมลก่อนเข้าใช้งานพื้นที่ทำงาน Autoport
            </p>
          </div>

          {message && (
            <div
              role="status"
              className="p-3.5 rounded-xl bg-emerald-950/60 border border-emerald-800/70 text-emerald-200 text-xs leading-relaxed"
            >
              {message}
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-rose-950/60 border border-rose-800/70 text-rose-200 text-xs leading-relaxed"
            >
              {error}
            </div>
          )}

          <div className="space-y-3">
            <button
              type="button"
              disabled={isBusy}
              onClick={handleCheck}
              className="w-full h-12 inline-flex items-center justify-center gap-2 px-4 rounded-xl bg-gradient-to-r from-[#38BDF8] to-[#8B5CF6] hover:brightness-110 disabled:opacity-50 text-slate-950 font-semibold text-sm transition-all cursor-pointer disabled:cursor-not-allowed"
            >
              {busyAction === 'check' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>ฉันยืนยันอีเมลแล้ว (ตรวจสอบสถานะ)</span>
            </button>

            <button
              type="button"
              disabled={isBusy}
              onClick={handleResend}
              className="w-full h-12 inline-flex items-center justify-center gap-2 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 disabled:opacity-50 text-slate-200 font-medium text-sm transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              {busyAction === 'resend' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              <span>ส่งอีเมลยืนยันอีกครั้ง</span>
            </button>

            <button
              type="button"
              disabled={isBusy}
              onClick={() => signOut(auth)}
              className="w-full py-2 text-xs text-slate-400 hover:text-slate-200 transition-colors cursor-pointer disabled:opacity-50"
            >
              ออกจากระบบ
            </button>
          </div>
        </motion.div>
      </div>
    </MotionConfig>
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
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loadingProvider, setLoadingProvider] = useState<'google' | 'email' | null>(null);
  const [error, setError] = useState('');
  const [suggestNewTab, setSuggestNewTab] = useState(false);
  const [notice, setNotice] = useState('');

  const prefersReducedMotion = useReducedMotion();
  const isBusy = loadingProvider !== null;

  const strength = evaluatePasswordStrength(password);
  const hasMismatch =
    mode === 'register' && confirmPassword.length > 0 && confirmPassword !== password;

  const switchMode = (nextMode: 'login' | 'register' | 'reset') => {
    setMode(nextMode);
    setError('');
    setSuggestNewTab(false);
    setNotice('');
  };

  // Call signInWithPopup synchronously on click (no await before it) to prevent popup blockers
  const handleGoogleSignIn = () => {
    if (isBusy) return;
    setError('');
    setSuggestNewTab(false);
    setNotice('');
    setLoadingProvider('google');

    signInWithPopup(auth, googleProvider)
      .catch((err) => {
        const mapped = mapFirebaseAuthError(err, 'google');
        if (!mapped.silent) {
          setError(mapped.message);
          setSuggestNewTab(mapped.suggestNewTab);
        }
      })
      .finally(() => {
        setLoadingProvider(null);
      });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    setError('');
    setSuggestNewTab(false);
    setNotice('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('กรุณากรอกอีเมลของคุณ');
      return;
    }

    if (mode !== 'reset' && password.length < 6) {
      setError('รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร');
      return;
    }

    if (mode === 'register' && password !== confirmPassword) {
      setError('รหัสผ่านและการยืนยันรหัสผ่านไม่ตรงกัน');
      return;
    }

    setLoadingProvider('email');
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
      const mapped = mapFirebaseAuthError(err, 'email');
      if (!mapped.silent) {
        setError(mapped.message);
        setSuggestNewTab(mapped.suggestNewTab);
      }
    } finally {
      setLoadingProvider(null);
    }
  };

  const headingText =
    mode === 'login'
      ? 'ยินดีต้อนรับกลับมา'
      : mode === 'register'
        ? 'สร้างบัญชีใหม่'
        : 'ตั้งรหัสผ่านใหม่';

  const subheadingText =
    mode === 'login'
      ? 'เข้าสู่ระบบเพื่อจัดการเวิร์กโฟลว์วิดีโอของคุณ'
      : mode === 'register'
        ? 'เริ่มต้นเชื่อมต่อแพลตฟอร์มและวางตารางโพสต์อัตโนมัติ'
        : 'กรอกอีเมลที่ใช้สมัครเพื่อรับลิงก์ตั้งรหัสผ่านใหม่';

  const strengthColor =
    strength.score <= 1
      ? 'bg-rose-500'
      : strength.score === 2
        ? 'bg-amber-400'
        : strength.score === 3
          ? 'bg-sky-400'
          : 'bg-emerald-400';

  const newTabHref = typeof window !== 'undefined' ? window.location.href : '/';

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen w-full flex flex-col lg:flex-row bg-[#0D1320] text-slate-100 overflow-x-hidden">
        <AuthShowcase />

        <main className="relative flex-1 lg:w-[45%] bg-[#0D1320] flex flex-col justify-center items-center px-5 py-6 sm:px-8 sm:py-10 overflow-hidden">
          {/* Mobile ambient studio glows */}
          <div
            aria-hidden="true"
            className="lg:hidden pointer-events-none absolute -top-24 -left-20 w-72 h-72 rounded-full bg-[#38BDF8]/14 blur-[95px]"
          />
          <div
            aria-hidden="true"
            className="lg:hidden pointer-events-none absolute -bottom-24 -right-20 w-72 h-72 rounded-full bg-[#8B5CF6]/16 blur-[95px]"
          />

          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
            className="relative z-10 w-full max-w-[420px] space-y-5"
          >
            {/* Brand mark + Mobile compact platform row */}
            <div className="flex items-center justify-between gap-3">
              <AutoportLogo size="md" />
              <div
                aria-label="แพลตฟอร์มที่รองรับ"
                className="flex lg:hidden items-center gap-1.5"
              >
                {MOBILE_PLATFORMS.map((platform) => (
                  <span
                    key={platform}
                    className="w-7 h-7 rounded-lg bg-[#11192B] border border-slate-800 flex items-center justify-center"
                  >
                    <PlatformLogo platform={platform} className="w-4 h-4" />
                  </span>
                ))}
              </div>
            </div>

            {/* Dynamic Heading */}
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={mode}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
                className="space-y-1.5"
              >
                {mode === 'reset' && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => switchMode('login')}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-400 hover:text-sky-300 transition-colors mb-1 cursor-pointer disabled:opacity-50"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>กลับไปหน้าเข้าสู่ระบบ</span>
                  </button>
                )}
                <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-slate-50">
                  {headingText}
                </h1>
                <p className="text-sm text-slate-400">{subheadingText}</p>
              </motion.div>
            </AnimatePresence>

            {/* Google Primary Button (visible in login & register, hidden in reset) */}
            {mode !== 'reset' && (
              <div className="space-y-4">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleGoogleSignIn}
                  className="w-full h-12 rounded-xl bg-white hover:bg-slate-100 active:bg-slate-200 disabled:opacity-60 text-slate-900 font-semibold text-sm sm:text-[15px] inline-flex items-center justify-center gap-3 shadow-sm transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  {loadingProvider === 'google' ? (
                    <Loader2 className="w-5 h-5 animate-spin text-slate-700" />
                  ) : (
                    <GoogleGLogo />
                  )}
                  <span>ดำเนินการต่อด้วย Google</span>
                </button>

                <div className="relative flex items-center py-0.5">
                  <div className="flex-grow border-t border-slate-800" />
                  <span className="shrink-0 mx-3.5 text-xs font-medium text-slate-500">
                    หรือใช้อีเมล
                  </span>
                  <div className="flex-grow border-t border-slate-800" />
                </div>
              </div>
            )}

            {/* Email / Password Form */}
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300">
                  อีเมล
                </label>
                <div className="relative">
                  <Mail
                    aria-hidden="true"
                    className="w-[18px] h-[18px] text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  />
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    disabled={isBusy}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full h-12 pl-11 pr-4 rounded-xl bg-slate-950/90 border border-slate-800 text-base text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20 disabled:opacity-60 transition-colors"
                  />
                </div>
              </div>

              {mode !== 'reset' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="auth-password"
                      className="block text-xs font-medium text-slate-300"
                    >
                      รหัสผ่าน
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => switchMode('reset')}
                        className="text-xs font-medium text-sky-400 hover:text-sky-300 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        ลืมรหัสผ่าน?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock
                      aria-hidden="true"
                      className="w-[18px] h-[18px] text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      disabled={isBusy}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="อย่างน้อย 6 ตัวอักษร"
                      className="w-full h-12 pl-11 pr-12 rounded-xl bg-slate-950/90 border border-slate-800 text-base text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20 disabled:opacity-60 transition-colors"
                    />
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-slate-200 hover:bg-slate-800/70 transition-colors cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {/* Password strength bar in register mode */}
                  {mode === 'register' && password.length > 0 && (
                    <div className="pt-1 space-y-1" aria-live="polite">
                      <div className="grid grid-cols-4 gap-1.5">
                        {[1, 2, 3, 4].map((step) => (
                          <div
                            key={step}
                            className={`h-1.5 rounded-full transition-colors ${
                              strength.score >= step ? strengthColor : 'bg-slate-800'
                            }`}
                          />
                        ))}
                      </div>
                      <p className="text-[11px] text-slate-400">
                        ความปลอดภัยรหัสผ่าน:{' '}
                        <span className="text-slate-200 font-medium">{strength.label}</span>
                      </p>
                    </div>
                  )}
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
                  <div className="relative">
                    <Lock
                      aria-hidden="true"
                      className="w-[18px] h-[18px] text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    />
                    <input
                      id="auth-confirm-password"
                      type={showConfirmPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      disabled={isBusy}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="กรอกรหัสผ่านอีกครั้ง"
                      className={`w-full h-12 pl-11 pr-12 rounded-xl bg-slate-950/90 border text-base text-slate-100 placeholder:text-slate-600 focus:outline-none focus:ring-2 disabled:opacity-60 transition-colors ${
                        hasMismatch
                          ? 'border-rose-500/80 focus:border-rose-400 focus:ring-rose-500/20'
                          : 'border-slate-800 focus:border-sky-400 focus:ring-sky-400/20'
                      }`}
                    />
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      aria-label={showConfirmPassword ? 'ซ่อนยืนยันรหัสผ่าน' : 'แสดงยืนยันรหัสผ่าน'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-slate-200 hover:bg-slate-800/70 transition-colors cursor-pointer"
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  {hasMismatch && (
                    <p role="alert" className="text-xs text-rose-400 pt-0.5">
                      รหัสผ่านทั้งสองช่องยังไม่ตรงกัน
                    </p>
                  )}
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-rose-950/60 border border-rose-800/80 text-rose-200 text-xs leading-relaxed space-y-2.5"
                >
                  <p>{error}</p>
                  {suggestNewTab && (
                    <a
                      href={newTabHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-100 font-medium transition-colors"
                    >
                      <span>เปิดในแท็บใหม่</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              )}

              {notice && (
                <div
                  role="status"
                  className="p-3.5 rounded-xl bg-emerald-950/60 border border-emerald-800/80 text-emerald-200 text-xs leading-relaxed"
                >
                  {notice}
                </div>
              )}

              <button
                type="submit"
                disabled={isBusy}
                className="w-full h-12 inline-flex items-center justify-center gap-2 px-5 rounded-xl bg-gradient-to-r from-[#38BDF8] to-[#8B5CF6] hover:brightness-110 active:brightness-95 disabled:opacity-55 text-slate-950 font-semibold text-sm sm:text-[15px] shadow-lg shadow-sky-500/15 transition-all cursor-pointer disabled:cursor-not-allowed"
              >
                {loadingProvider === 'email' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : null}
                <span>
                  {loadingProvider === 'email'
                    ? 'กำลังดำเนินการ...'
                    : mode === 'login'
                      ? 'เข้าสู่ระบบ'
                      : mode === 'register'
                        ? 'สร้างบัญชีใหม่'
                        : 'ส่งลิงก์ตั้งรหัสผ่านใหม่'}
                </span>
                {loadingProvider !== 'email' && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>

            {/* Mode switch link below */}
            <div className="text-center text-sm text-slate-400 pt-1">
              {mode === 'login' ? (
                <span>
                  ยังไม่มีบัญชี?{' '}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => switchMode('register')}
                    className="font-semibold text-sky-400 hover:text-sky-300 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    สมัครฟรี
                  </button>
                </span>
              ) : (
                <span>
                  มีบัญชีอยู่แล้ว?{' '}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => switchMode('login')}
                    className="font-semibold text-sky-400 hover:text-sky-300 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    เข้าสู่ระบบ
                  </button>
                </span>
              )}
            </div>

            {/* Subtle legal links */}
            <div className="pt-4 border-t border-slate-800/70 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[11px] text-slate-500">
              <button
                type="button"
                onClick={() => onOpenLegal('privacy')}
                className="hover:text-slate-300 transition-colors cursor-pointer"
              >
                นโยบายความเป็นส่วนตัว
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onOpenLegal('terms')}
                className="hover:text-slate-300 transition-colors cursor-pointer"
              >
                ข้อกำหนดการใช้งาน
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onOpenLegal('data-deletion')}
                className="hover:text-slate-300 transition-colors cursor-pointer"
              >
                วิธีลบข้อมูล
              </button>
            </div>
          </motion.div>
        </main>
      </div>
    </MotionConfig>
  );
}
