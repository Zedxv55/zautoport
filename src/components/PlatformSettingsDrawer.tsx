import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, ExternalLink, X } from 'lucide-react';
import { auth } from '../lib/firebase';
import { PLATFORM_LABELS, type PlatformConnectionDoc, type PlatformId } from '../types/autoport';
import { PLATFORM_GUIDE_STEPS, PlatformLogo } from './PlatformLogos';

export function PlatformSettingsDrawer({
  platform,
  connection,
  onClose,
  onConnect,
  onDisconnect,
  onSaved,
}: {
  platform: PlatformId | null;
  connection?: PlatformConnectionDoc;
  onClose: () => void;
  onConnect: (platform: PlatformId) => void;
  onDisconnect: (platform: PlatformId) => void;
  onSaved: (platform: PlatformId, maskedClientId: string) => void;
}) {
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // ล้างค่าทุกครั้งที่เปลี่ยนแพลตฟอร์ม ไม่ให้คีย์ของที่หนึ่งค้างไปอีกที่
  useEffect(() => {
    setClientId('');
    setClientSecret('');
    setError('');
    setSuccess('');
    if (!platform) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platform]);

  if (!platform) return null;

  const guide = PLATFORM_GUIDE_STEPS[platform];
  const redirectUri = `${window.location.origin}/auth/callback/${platform}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('ไม่สามารถคัดลอกอัตโนมัติได้ กรุณาคัดลอกจากช่องข้อความโดยตรง');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!clientId.trim() || !clientSecret.trim()) {
      setError(`กรุณากรอกทั้ง ${guide.idLabel} และ ${guide.secretLabel}`);
      return;
    }

    const user = auth.currentUser;
    if (!user) {
      setError('กรุณาเข้าสู่ระบบใหม่ก่อนบันทึกการตั้งค่า');
      return;
    }

    setSaving(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/platforms/${platform}/credentials`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          clientId: clientId.trim(),
          clientSecret: clientSecret.trim(),
        }),
      });
      const json = (await res.json()) as { ok?: boolean; maskedClientId?: string; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'บันทึกการตั้งค่าไม่สำเร็จ');
      }
      setClientId('');
      setClientSecret('');
      setSuccess('บันทึกแล้ว เหลือแค่กดเชื่อมบัญชี');
      onSaved(platform, json.maskedClientId || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดระหว่างบันทึก');
    } finally {
      setSaving(false);
    }
  };

  const name = PLATFORM_LABELS[platform];
  const connected = connection?.status === 'connected';
  const canConnect = Boolean(connection?.hasCredentials) || Boolean(success);

  return (
    <div
      className="backdrop fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={`ตั้งค่า ${name}`}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="drawer w-full max-w-[480px] bg-white h-full overflow-y-auto sm:rounded-l-[28px]">
        <div className="sticky top-0 z-10 bg-white flex items-center gap-3 p-5 pb-4">
          <PlatformLogo platform={platform} className="w-12 h-12 shrink-0" />
          <div className="flex-1 min-w-0">
            <h2 className="text-xl leading-tight">{connected ? name : `เชื่อม ${name}`}</h2>
            <p className="text-sm text-muted truncate">
              {connected
                ? connection?.accountName || 'เชื่อมแล้ว'
                : connection?.hasCredentials
                  ? `บันทึกคีย์แล้ว (${connection.maskedClientId})`
                  : 'ตั้งครั้งเดียว ใช้ได้ตลอด'}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="ปิด" className="icon-btn">
            <X className="w-6 h-6" />
          </button>
        </div>

        <div className="px-5 pb-8 space-y-7">
          {canConnect && !connected && (
            <button
              type="button"
              className="btn btn-go w-full !min-h-14 !text-lg"
              onClick={() => {
                onConnect(platform);
                onClose();
              }}
            >
              เชื่อมบัญชี {name}
            </button>
          )}

          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg">1. เตรียมแอปที่ {guide.portalName}</h3>
              <a
                href={guide.portalUrl}
                target="_blank"
                rel="noreferrer"
                className="btn btn-soft btn-sm shrink-0"
              >
                เปิด <ExternalLink className="w-4 h-4" />
              </a>
            </div>
            <ol className="space-y-3">
              {guide.steps.map((step, i) => (
                <li key={i} className="flex gap-3 text-[15px] leading-relaxed">
                  <span className="w-7 h-7 rounded-full bg-sun font-display grid place-items-center shrink-0">
                    {i + 1}
                  </span>
                  <span className="pt-0.5">{step.replace('ด้านบน', 'ด้านล่าง')}</span>
                </li>
              ))}
            </ol>
            <div>
              <label htmlFor="redirect-uri-box" className="field-label">
                Redirect URI สำหรับวางในแอป
              </label>
              <div className="flex gap-2">
                <input
                  id="redirect-uri-box"
                  type="text"
                  readOnly
                  value={redirectUri}
                  onFocus={(e) => e.target.select()}
                  className="field !text-sm"
                />
                <button type="button" onClick={handleCopy} className="btn btn-ink">
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {copied ? 'แล้ว' : 'คัดลอก'}
                </button>
              </div>
            </div>
          </section>

          <div className="perf !mx-0" />

          <form onSubmit={handleSubmit} className="space-y-4">
            <h3 className="text-lg">2. นำคีย์มาใส่</h3>
            <div>
              <label htmlFor="platform-client-id" className="field-label">
                {guide.idLabel}
              </label>
              <input
                id="platform-client-id"
                type="text"
                autoComplete="off"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder={connection?.hasCredentials ? connection.maskedClientId : ''}
                className="field"
              />
            </div>
            <div>
              <label htmlFor="platform-client-secret" className="field-label">
                {guide.secretLabel}
              </label>
              <input
                id="platform-client-secret"
                type="password"
                autoComplete="off"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder={connection?.hasCredentials ? '••••••••••••' : ''}
                className="field"
              />
              <p className="text-sm text-muted mt-1.5">เข้ารหัสก่อนเก็บ และไม่แสดงซ้ำอีก</p>
            </div>
            {error && (
              <p role="alert" className="note note-bad">
                {error}
              </p>
            )}
            {success && (
              <p role="status" className="note note-ok">
                {success}
              </p>
            )}
            <button type="submit" disabled={saving} className="btn btn-ink w-full">
              {saving ? 'กำลังบันทึก...' : 'บันทึกคีย์'}
            </button>
          </form>

          {connected && (
            <button
              type="button"
              onClick={() => {
                onDisconnect(platform);
                onClose();
              }}
              className="btn w-full text-coral hover:bg-coral-soft"
            >
              ยกเลิกการเชื่อม {name}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
