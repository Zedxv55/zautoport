import { useEffect, useState } from 'react';
import { auth } from '../lib/firebase';
import type { PlatformId } from '../types/autoport';
import { PLATFORM_GUIDE_STEPS } from './PlatformLogos';

export function PlatformApiSettings({ platform }: { platform: Exclude<PlatformId, 'youtube'> }) {
  const [ready, setReady] = useState<boolean | null>(null);
  const [clientId, setId] = useState('');
  const [clientSecret, setSecret] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const guide = PLATFORM_GUIDE_STEPS[platform];
  useEffect(() => {
    const ctrl = new AbortController();
    fetch('/api/health', {signal: ctrl.signal}).then(r => r.json()).then(data =>
      setReady(data.ok === true && data.publishingConfigured !== false)).catch(() => {
      if (!ctrl.signal.aborted) setReady(false);
    });
    return () => ctrl.abort();
  }, []);
  async function submit(action: 'credentials' | 'auth-url' | 'disconnect') {
    const popup = action === 'auth-url' ? window.open('about:blank', '_blank', 'popup,width=580,height=720') : null;
    if (action === 'auth-url' && !popup) return setMessage('กรุณาอนุญาตป๊อปอัป');
    setBusy(true);
    setMessage('');
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw Error('กรุณาเข้าสู่ระบบใหม่');
      const r = await fetch('/api/platforms/' + platform + '/' + action, {
        method: action === 'auth-url' ? 'GET' : 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: action === 'credentials' ? JSON.stringify({clientId: clientId.trim(), clientSecret: clientSecret.trim()}) : undefined,
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error || 'ดำเนินการไม่สำเร็จ');
      if (popup) popup.location.replace(data.url);
      if (action === 'credentials') { setId(''); setSecret(''); }
      setMessage(action === 'credentials' ? 'บันทึกแล้ว กดเชื่อมบัญชีผ่าน API' : popup ? 'เลือกบัญชีและยืนยันในหน้าต่างของแพลตฟอร์ม' : 'ยกเลิกการเชื่อมต่อแล้ว');
    } catch (err) { popup?.close(); setMessage(err instanceof Error ? err.message : 'เชื่อมต่อไม่ได้'); }
    finally { setBusy(false); }
  }
  return <details className="rounded-xl border p-4"><summary className="cursor-pointer font-semibold">ตั้งค่า API สำหรับบัญชีนี้</summary>
    <div className="mt-3 space-y-3">
      <p className="text-sm">โหมด API จะส่งคีย์ไปเก็บแบบเข้ารหัสที่เซิร์ฟเวอร์ zautoport เมื่อกดบันทึก</p>
      {ready === false && <p role="status" className="note note-bad">เซิร์ฟเวอร์ยังไม่พร้อมรับคีย์ API ใช้ปุ่มเปิดเครื่องมือโพสต์ด้านบนได้ทันที</p>}
      <p className="text-sm break-all">Callback URL · {window.location.origin}/auth/callback/{platform}</p>
      <fieldset disabled={!ready || busy} className="space-y-2">
        <label>{guide.idLabel}<input className="field" value={clientId} onChange={e=>setId(e.target.value)} /></label>
        <label>{guide.secretLabel}<input type="password" autoComplete="off" className="field" value={clientSecret} onChange={e=>setSecret(e.target.value)} /></label>
        <button className="btn btn-soft" disabled={!clientId.trim() || !clientSecret.trim()} onClick={()=>void submit('credentials')}>บันทึกคีย์ API</button>
        <button className="btn btn-ink" onClick={()=>void submit('auth-url')}>เชื่อมบัญชีผ่าน API</button>
        <button className="underline" onClick={()=>void submit('disconnect')}>ยกเลิกการเชื่อม API</button>
      </fieldset>
      {message && <p role="status">{message}</p>}
    </div></details>;
}
