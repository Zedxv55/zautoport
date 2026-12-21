import { useState, type FormEvent, type ReactNode } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { ArrowLeft, ExternalLink, Eye, EyeOff, Loader2 } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import { evaluatePasswordStrength, mapFirebaseAuthError } from '../utils/authHelpers';
import { AutoportLogo } from './AutoportLogo';
import { AuthShowcase } from './AuthShowcase';

export type LegalPageKind = 'privacy' | 'terms' | 'data-deletion';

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
    <AuthShowcase>
      <h1 className="text-3xl">เช็กอีเมลหน่อยนะ</h1>
      <p className="mt-2 text-muted leading-relaxed">
        เราส่งลิงก์ยืนยันไปที่ <b className="text-ink break-all">{user.email}</b>{' '}
        กดลิงก์นั้นแล้วกลับมากดปุ่มด้านล่าง ถ้าไม่เจอ ลองดูในสแปม
      </p>
      <div className="mt-5 space-y-3">
        {message && (
          <p role="status" className="note note-ok">
            {message}
          </p>
        )}
        {error && (
          <p role="alert" className="note note-bad">
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={isBusy}
          onClick={handleCheck}
          className="btn btn-go w-full !min-h-14 !text-lg"
        >
          {busyAction === 'check' && <Loader2 className="w-5 h-5 animate-spin" />}
          ยืนยันแล้ว เข้าแอปเลย
        </button>
        <button
          type="button"
          disabled={isBusy}
          onClick={handleResend}
          className="btn btn-soft w-full !mt-5"
        >
          {busyAction === 'resend' && <Loader2 className="w-5 h-5 animate-spin" />}
          ส่งอีเมลอีกครั้ง
        </button>
        <button
          type="button"
          disabled={isBusy}
          onClick={() => signOut(auth)}
          className="btn w-full text-muted hover:text-ink"
        >
          ใช้บัญชีอื่น
        </button>
      </div>
    </AuthShowcase>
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
    mode === 'login' ? 'พร้อมบินหรือยัง' : mode === 'register' ? 'สมัครฟรี' : 'ลืมรหัสผ่าน';
  const subheadingText =
    mode === 'login'
      ? 'เข้าสู่ระบบแล้วปล่อยคลิปกัน'
      : mode === 'register'
        ? 'ใช้เวลาไม่ถึงนาที'
        : 'ใส่อีเมลที่ใช้สมัคร แล้วเราจะส่งลิงก์ให้';
  const strengthColor =
    strength.score <= 1 ? 'bg-coral' : strength.score <= 2 ? 'bg-sun' : 'bg-mint';

  return (
    <AuthShowcase
      footer={
        <p className="text-center text-[15px]">
          {mode === 'login' ? 'ยังไม่มีบัญชี?' : 'มีบัญชีแล้ว?'}{' '}
          <button
            type="button"
            disabled={isBusy}
            onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
            className="font-semibold underline underline-offset-4 decoration-2 decoration-sun py-2"
          >
            {mode === 'login' ? 'สมัครฟรี' : 'เข้าสู่ระบบ'}
          </button>
        </p>
      }
      legal={
        <>
          {(
            [
              ['privacy', 'ความเป็นส่วนตัว'],
              ['terms', 'ข้อกำหนด'],
              ['data-deletion', 'ลบข้อมูล'],
            ] as const
          ).map(([kind, label]) => (
            <button
              key={kind}
              type="button"
              onClick={() => onOpenLegal(kind)}
              className="py-2 hover:underline underline-offset-4"
            >
              {label}
            </button>
          ))}
        </>
      }
    >
      <div key={mode} className="rise">
        {mode === 'reset' && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => switchMode('login')}
            className="inline-flex items-center gap-1.5 text-muted hover:text-ink py-1 mb-1"
          >
            <ArrowLeft className="w-4 h-4" /> กลับ
          </button>
        )}
        <h1 className="text-3xl">{headingText}</h1>
        <p className="text-muted mt-0.5">{subheadingText}</p>
        {mode === 'login' && <p className="text-sm mt-2 text-muted">
          จำการเข้าสู่ระบบไว้ในเครื่องนี้ · เลือกช่อง YouTube แยกได้หลังเข้าสู่ระบบ
          {window.location.hash.startsWith('#zbackup=') && <strong className="block text-ink">เปิดแท็บ Zbackup ไว้ ระบบจะรับคลิปหลังเข้าสู่ระบบ</strong>}
        </p>}
      </div>

      {mode !== 'reset' && (
        <>
          <button
            type="button"
            disabled={isBusy}
            onClick={handleGoogleSignIn}
            className="btn w-full mt-4 !min-h-[52px] !text-base border-2 border-line hover:border-ink bg-white"
          >
            {loadingProvider === 'google' ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <GoogleGLogo />
            )}
            ดำเนินการต่อด้วย Google
          </button>
          <div className="flex items-center gap-3 my-3 text-sm text-muted">
            <i className="flex-1 border-t border-line" />
            หรือใช้อีเมล
            <i className="flex-1 border-t border-line" />
          </div>
        </>
      )}

      <form onSubmit={handleSubmit} noValidate className={`space-y-3 ${mode === 'reset' ? 'mt-5' : ''}`}>
        <div>
          <label htmlFor="auth-email" className="field-label">
            อีเมล
          </label>
          <input
            id="auth-email"
            type="email"
            autoComplete="email"
            disabled={isBusy}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="field"
          />
        </div>

        {mode !== 'reset' && (
          <div>
            <div className="flex items-baseline justify-between">
              <label htmlFor="auth-password" className="field-label">
                รหัสผ่าน
              </label>
              {mode === 'login' && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => switchMode('reset')}
                  className="text-sm text-muted hover:text-ink hover:underline underline-offset-4"
                >
                  ลืมรหัสผ่าน?
                </button>
              )}
            </div>
            <PasswordField
              id="auth-password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              disabled={isBusy}
              value={password}
              onChange={setPassword}
              shown={showPassword}
              onToggle={() => setShowPassword((p) => !p)}
            />
            {mode === 'register' && password.length > 0 && (
              <div className="flex items-center gap-2 mt-2" aria-live="polite">
                <div className="flex-1 grid grid-cols-4 gap-1">
                  {[1, 2, 3, 4].map((n) => (
                    <i
                      key={n}
                      className={`h-2 rounded-full transition-colors ${strength.score >= n ? strengthColor : 'bg-line'}`}
                    />
                  ))}
                </div>
                <span className="text-sm text-muted">{strength.label}</span>
              </div>
            )}
          </div>
        )}

        {mode === 'register' && (
          <div>
            <label htmlFor="auth-confirm-password" className="field-label">
              รหัสผ่านอีกครั้ง
            </label>
            <PasswordField
              id="auth-confirm-password"
              autoComplete="new-password"
              disabled={isBusy}
              value={confirmPassword}
              onChange={setConfirmPassword}
              shown={showConfirmPassword}
              onToggle={() => setShowConfirmPassword((p) => !p)}
              bad={hasMismatch}
            />
            {hasMismatch && (
              <p role="alert" className="text-sm text-coral mt-1">
                รหัสผ่านสองช่องยังไม่ตรงกัน
              </p>
            )}
          </div>
        )}

        {error && (
          <div role="alert" className="note note-bad">
            <p>{error}</p>
            {suggestNewTab && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 mt-2 font-semibold underline"
              >
                เปิดในแท็บใหม่ <ExternalLink className="w-4 h-4" />
              </a>
            )}
          </div>
        )}
        {notice && (
          <p role="status" className="note note-ok">
            {notice}
          </p>
        )}

        <button type="submit" disabled={isBusy} className="btn btn-go w-full !min-h-14 !text-lg !mt-4">
          {loadingProvider === 'email' && <Loader2 className="w-5 h-5 animate-spin" />}
          {mode === 'login' ? 'เข้าสู่ระบบ' : mode === 'register' ? 'สมัครเลย' : 'ส่งลิงก์ให้ฉัน'}
        </button>
      </form>
    </AuthShowcase>
  );
}

function PasswordField({
  id,
  value,
  onChange,
  shown,
  onToggle,
  disabled,
  autoComplete,
  bad,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  shown: boolean;
  onToggle: () => void;
  disabled: boolean;
  autoComplete: string;
  bad?: boolean;
}): ReactNode {
  return (
    <div className="relative">
      <input
        id={id}
        type={shown ? 'text' : 'password'}
        autoComplete={autoComplete}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`field !pr-14 ${bad ? 'is-bad' : ''}`}
      />
      <button
        type="button"
        onClick={onToggle}
        aria-label={shown ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
        className="icon-btn absolute right-1 top-1"
      >
        {shown ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
      </button>
    </div>
  );
}
