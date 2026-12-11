import { useState, type FormEvent } from 'react';
import { Check, Copy, ExternalLink, KeyRound, Lock, X } from 'lucide-react';
import { auth } from '../lib/firebase';
import { PLATFORM_LABELS, type PlatformConnectionDoc, type PlatformId } from '../types/autoport';
import { PLATFORM_GUIDE_STEPS, PlatformLogo } from './PlatformLogos';

export function PlatformSettingsDrawer({
  platform,
  connection,
  onClose,
  onSaved,
}: {
  platform: PlatformId | null;
  connection?: PlatformConnectionDoc;
  onClose: () => void;
  onSaved: (platform: PlatformId, maskedClientId: string) => void;
}) {
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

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
      setSuccess('บันทึก Client ID และ Client Secret แบบเข้ารหัส AES-256-GCM เรียบร้อยแล้ว');
      onSaved(platform, json.maskedClientId || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดระหว่างบันทึก');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={`ตั้งค่า ${PLATFORM_LABELS[platform]}`}
    >
      <div className="w-full max-w-lg bg-[#0F172A] border-l border-slate-800 h-full overflow-y-auto p-6 space-y-6">
        <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <PlatformLogo platform={platform} className="w-7 h-7" />
            <div>
              <h2 className="text-base font-semibold text-slate-50">
                ตั้งค่า API · {PLATFORM_LABELS[platform]}
              </h2>
              <p className="text-xs text-slate-400">
                {connection?.hasCredentials
                  ? `บันทึกแล้ว (${connection.maskedClientId})`
                  : 'ยังไม่ได้ตั้งค่าแอป Developer'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างตั้งค่า"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-2">
          <label htmlFor="redirect-uri-box" className="block text-xs font-medium text-slate-300">
            Redirect URI (นำไปวางในหน้าตั้งค่า Developer ของ {PLATFORM_LABELS[platform]})
          </label>
          <div className="flex items-center gap-2">
            <input
              id="redirect-uri-box"
              type="text"
              readOnly
              value={redirectUri}
              className="flex-1 px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs font-mono text-sky-300 select-all focus:outline-none"
            />
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'คัดลอกแล้ว' : 'คัดลอก'}</span>
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 border-t border-slate-800 pt-5">
          <div className="flex items-center gap-2 text-xs text-slate-300 font-medium">
            <Lock className="w-4 h-4 text-sky-400" />
            <span>กรอกข้อมูลรับรองแอป (เข้ารหัส AES-256-GCM ฝั่งเซิร์ฟเวอร์)</span>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="platform-client-id" className="block text-xs font-medium text-slate-300">
              {guide.idLabel}
            </label>
            <input
              id="platform-client-id"
              type="text"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              placeholder={
                connection?.hasCredentials
                  ? `ค่าเดิม: ${connection.maskedClientId} (กรอกใหม่เพื่ออัปเดต)`
                  : `กรอก ${guide.idLabel}`
              }
              className="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100 font-mono placeholder:font-sans placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="platform-client-secret"
              className="block text-xs font-medium text-slate-300"
            >
              {guide.secretLabel}
            </label>
            <input
              id="platform-client-secret"
              type="password"
              value={clientSecret}
              onChange={(e) => setClientSecret(e.target.value)}
              placeholder={
                connection?.hasCredentials
                  ? '•••••••••••••••• (ซ่อนเพื่อความปลอดภัย)'
                  : `กรอก ${guide.secretLabel}`
              }
              className="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100 font-mono placeholder:font-sans placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-rose-950/60 border border-rose-800/80 text-rose-200 text-xs leading-relaxed"
            >
              {error}
            </div>
          )}

          {success && (
            <div className="p-3 rounded-lg bg-emerald-950/60 border border-emerald-800/80 text-emerald-200 text-xs leading-relaxed">
              {success}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-semibold text-sm transition-colors"
          >
            <KeyRound className="w-4 h-4" />
            <span>{saving ? 'กำลังเข้ารหัสและบันทึก...' : 'บันทึกการตั้งค่า'}</span>
          </button>
        </form>

        <div className="border-t border-slate-800 pt-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100">
              ขั้นตอนการตั้งค่าใน {guide.portalName}
            </h3>
            <a
              href={guide.portalUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs text-sky-400 hover:text-sky-300"
            >
              <span>เปิดหน้า Developer</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
          <ol className="space-y-2.5 text-xs text-slate-300 leading-relaxed list-decimal list-inside">
            {guide.steps.map((step, i) => (
              <li key={i} className="pl-1">
                {step}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}
