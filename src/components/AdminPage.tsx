import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { deleteData, getOverview, saveLimits, type AdminOverview, type DeleteAction } from '../lib/adminApi';
import { openZbackup, runArchive } from '../lib/archive';

const GB = 1024 ** 3;
const gb = (bytes: number) => (bytes / GB).toFixed(bytes < GB / 10 ? 3 : 2) + ' GB';

const LINKS: Array<[string, string]> = [
  ['Vercel (เว็บ + ตัวแปร + บันทึก)', 'https://vercel.com/zedxv55s-projects/zport'],
  ['Cloudflare R2 (ที่เก็บคลิป)', 'https://dash.cloudflare.com/?to=/:account/r2/default/buckets/zautoport-clips'],
  ['Cloudflare Worker (ตัวปลุกคิว)', 'https://dash.cloudflare.com/?to=/:account/workers/services/view/zautoport-cron/production'],
  ['Firebase (ผู้ใช้ที่ล็อกอิน)', 'https://console.firebase.google.com/project/extreme-victor-q3n78/authentication/users'],
  ['Meta (Facebook / Instagram)', 'https://developers.facebook.com/apps/1644001404078748'],
  ['TikTok for Developers', 'https://developers.tiktok.com/apps'],
  ['GitHub (โค้ด)', 'https://github.com/Zedxv55/zautoport'],
];

function Lamp({ on, label, hint }: { on: boolean; label: string; hint?: string }) {
  return (
    <li className="flex items-center gap-3 py-2 border-t border-line first:border-0">
      <span className={`lamp ${on ? 'bg-[#17b57f]' : 'bg-coral'}`} />
      <span className="flex-1 font-semibold">{label}</span>
      <span className="text-sm text-muted text-right">{hint ?? (on ? 'พร้อม' : 'ยังไม่ตั้งค่า')}</span>
    </li>
  );
}

function Card({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="sheet p-5 space-y-3 text-ink">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const ACTION_TEXT: Record<DeleteAction, string> = {
  'user-clips': 'ลบคลิปและยกเลิกงานที่รอของผู้ใช้นี้',
  'user-accounts': 'ลบบัญชีโซเชียลที่เซิร์ฟเวอร์เก็บไว้ของผู้ใช้นี้ (ผู้ใช้ต้องเชื่อมใหม่)',
  'user-history': 'ลบประวัติงานที่เสร็จแล้วของผู้ใช้นี้',
  'user-all': 'ลบทุกอย่างของผู้ใช้นี้บนเซิร์ฟเวอร์ (คลิป งานที่รอ บัญชีที่เก็บ ประวัติ)',
  history: 'ลบประวัติงานที่เสร็จแล้วของทุกคน',
  orphans: 'ลบคลิปค้างที่ไม่มีงานรออยู่',
};

export function AdminPage({ onBack }: { onBack: () => void }) {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState<{ action: DeleteAction; uid?: string; who?: string } | null>(null);
  const [limits, setLimits] = useState({ file: '1', perUser: '3', total: '8' });
  const [now, setNow] = useState(() => Date.now());
  const [move, setMove] = useState<{ running: boolean; status: string; lines: string[] } | null>(null);
  const [moveAsk, setMoveAsk] = useState(false);
  const moveAbort = useRef<AbortController | null>(null);

  // Must run straight from a click so the browser lets the Zbackup tab open.
  const startMove = (scope: 'orphans' | 'all') => {
    const w = openZbackup();
    if (!w) { setError('เปิดแท็บ Zbackup ไม่ได้ ตรวจว่าอนุญาตป๊อปอัปของเว็บนี้แล้ว'); return; }
    const controller = moveAbort.current = new AbortController();
    setError(''); setNote('');
    setMove({ running: true, status: 'กำลังเริ่ม…', lines: [] });
    const log = (line: string) => setMove(m => m && { ...m, lines: [...m.lines.slice(-30), line] });
    void runArchive(w, scope, {
      status: (status) => setMove(m => m && { ...m, status }),
      stored: (item) => log('✓ ' + item.name + ' (' + gb(item.size) + ')'),
      failed: (item, why) => log('✗ ' + item.name + ' — ' + why),
    }, controller.signal).then(async (r) => {
      setMove(m => m && { ...m, running: false, status: `เสร็จ: ย้ายแล้ว ${r.stored} คลิป ลบจากที่เก็บ ${gb(r.freed)}${r.failed ? ` · ไม่สำเร็จ ${r.failed}` : ''}` });
      await load();
    });
  };

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const o = await getOverview();
      setData(o);
      setNow(Date.now());
      if (o.storage) setLimits({ file: String(o.storage.limits.file / GB), perUser: String(o.storage.limits.perUser / GB), total: String(o.storage.limits.total / GB) });
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (job: () => Promise<string>) => {
    setBusy(true); setError(''); setNote('');
    try { setNote(await job()); await load(); }
    catch (e) { setError((e as Error).message); setBusy(false); }
  };

  const total = Number(limits.total);
  const cronAge = data?.queue?.cronSeenAt ? Math.round((now - data.queue.cronSeenAt) / 1000) : null;
  const s = data?.storage;

  return (
    <div className="flex-1 overflow-y-auto bg-ink text-white pt-[92px] pb-12">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl">แผงแอดมิน</h1>
            <p className="text-[#b9c0de]">เห็นและใช้ได้เฉพาะแอดมิน (ตรวจที่เซิร์ฟเวอร์ทุกครั้ง)</p>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn btn-soft" onClick={onBack}>กลับ</button>
            <button type="button" className="btn btn-go" disabled={busy} onClick={() => void load()}>
              <RefreshCw className={'w-4 h-4 ' + (busy ? 'animate-spin' : '')} /> รีเฟรช
            </button>
          </div>
        </div>

        {error && <p role="alert" className="note note-bad">{error}</p>}
        {note && <p role="status" className="note note-warn !bg-[#e8fbf3] !text-ink">{note}</p>}
        {!data && !error && <div role="status" className="h-40 rounded-3xl bg-white/10 animate-pulse" />}

        {data && (
          <>
            <Card title="สถานะบริการ">
              <ul>
                <Lamp on={data.services.facebook} label="เชื่อม Facebook" />
                <Lamp on={data.services.instagram} label="เชื่อม Instagram" />
                <Lamp on={data.services.tiktok} label="เชื่อม TikTok" />
                <Lamp on={data.services.encryptionKey} label="ตัวเข้ารหัสสิทธิ์บัญชี" />
                <Lamp on={data.services.r2} label="ที่เก็บคลิปบนเซิร์ฟเวอร์ (R2)" />
                {data.queue && (
                  <Lamp on={cronAge !== null && cronAge < 180} label="ตัวปลุกคิวทุกนาที"
                    hint={cronAge === null ? 'ยังไม่เคยเรียก' : 'เรียกล่าสุด ' + (cronAge < 90 ? cronAge + ' วินาที' : Math.round(cronAge / 60) + ' นาที') + 'ที่แล้ว'} />
                )}
                <Lamp on label="แอดมินที่ตั้งไว้" hint={data.services.adminEmails + ' อีเมล (แก้ที่ ADMIN_EMAILS บน Vercel)'} />
                <Lamp on label="เซิร์ฟเวอร์ API" hint={[data.services.region || '—', data.services.environment, data.services.commit].filter(Boolean).join(' · ')} />
              </ul>
              {data.queue && (
                <p className="text-sm text-muted">งานรอโพสต์ {data.queue.waiting} · ประวัติเสร็จแล้ว {data.queue.finished} · บัญชีที่เก็บ {data.queue.accounts}{data.queue.running ? ' · กำลังรันคิวอยู่' : ''}</p>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                {LINKS.map(([label, href]) => (
                  <a key={href} href={href} target="_blank" rel="noreferrer" className="btn btn-soft btn-sm">{label}</a>
                ))}
              </div>
            </Card>

            {s ? (
              <>
                <Card title="พื้นที่เก็บคลิป">
                  <p>ใช้อยู่ <strong>{gb(s.clipBytes)}</strong> จากเพดานที่ตั้งไว้ {gb(s.limits.total)} ({s.clipCount} ไฟล์) · ส่วนฟรีของ Cloudflare {gb(s.freeTierBytes)}</p>
                  <div className="h-3 rounded-full bg-mist overflow-hidden" aria-hidden="true">
                    <div className={'h-full rounded-full ' + (s.clipBytes / s.limits.total > 0.85 ? 'bg-coral' : 'bg-mint')}
                      style={{ width: Math.min(100, (s.clipBytes / s.limits.total) * 100) + '%' }} />
                  </div>
                  <p className="text-sm text-muted">คลิปถูกลบเองหลังโพสต์ และ Cloudflare ลบของที่ค้างเกิน 3 วัน</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn btn-soft btn-sm" disabled={busy} onClick={() => setConfirm({ action: 'orphans' })}>ลบคลิปค้างที่ไม่มีงาน</button>
                    <button type="button" className="btn btn-soft btn-sm" disabled={busy} onClick={() => setConfirm({ action: 'history' })}>ล้างประวัติงานที่เสร็จแล้ว (ทุกคน)</button>
                  </div>
                </Card>

                <Card title="ย้ายคลิปไปเก็บใน Zbackup (คลังใหญ่)">
                  {s.clipBytes / s.limits.total >= 0.9 && (
                    <p role="alert" className="note note-bad">ที่เก็บใกล้เต็มเพดาน ({Math.round((s.clipBytes / s.limits.total) * 100)}%) กดย้ายไป Zbackup เพื่อเคลียร์พื้นที่</p>
                  )}
                  <p className="text-sm text-muted">
                    คัดลอกคลิปเข้า Zbackup เป็นระเบียบในโฟลเดอร์ <strong>zautoport-archive / ปี-เดือน</strong> แล้วลบออกจากที่เก็บนี้
                    <strong> เฉพาะคลิปที่ Zbackup ยืนยันว่าเก็บครบแล้ว</strong> (ขนาดตรงกัน) ต้องล็อกอิน Zbackup ในแท็บที่เปิดให้ และเปิดแท็บทั้งสองไว้จนเสร็จ
                  </p>
                  <ul className="text-sm space-y-1">
                    <li>คลิปค้างที่ไม่มีงานรอ: <strong>{s.orphanClips}</strong> ไฟล์ ({gb(s.orphanBytes)})</li>
                    <li>คลิปที่รอโพสต์: <strong>{s.waitingClips}</strong> ไฟล์ ({gb(s.waitingBytes)})</li>
                  </ul>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn btn-ink btn-sm" disabled={busy || move?.running || s.orphanClips === 0} onClick={() => startMove('orphans')}>ย้ายคลิปค้างไป Zbackup</button>
                    <button type="button" className="btn btn-soft btn-sm" disabled={busy || move?.running || s.clipCount === 0} onClick={() => setMoveAsk(true)}>ย้ายทั้งหมด (รวมที่รอโพสต์)…</button>
                    {move?.running && <button type="button" className="btn btn-sm !bg-coral !text-white" onClick={() => moveAbort.current?.abort()}>หยุด</button>}
                  </div>
                  {move && (
                    <div className="rounded-2xl bg-mist p-4 space-y-1 text-sm" role="status">
                      <p className="font-semibold">{move.status}</p>
                      {move.lines.map((l, i) => <p key={i} className={l.startsWith('✗') ? 'text-coral break-words' : 'break-words'}>{l}</p>)}
                    </div>
                  )}
                </Card>

                <Card title="ผู้ใช้และข้อมูลบนเซิร์ฟเวอร์">
                  {s.users.length === 0 && <p className="text-muted">ยังไม่มีข้อมูลบนเซิร์ฟเวอร์</p>}
                  {s.users.map(u => (
                    <div key={u.uid} className="rounded-2xl bg-mist p-4 space-y-2">
                      <p className="font-semibold break-all">{u.email || 'ไม่ทราบอีเมล'} <span className="text-sm text-muted font-normal">({u.uid.slice(0, 8)}…)</span></p>
                      <p className="text-sm">คลิป {u.clips} ไฟล์ ({gb(u.bytes)}) · งานรอ {u.waiting} · ประวัติ {u.finished} · บัญชีที่เก็บ {u.accounts}</p>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className="btn btn-soft btn-sm" disabled={busy} onClick={() => setConfirm({ action: 'user-clips', uid: u.uid, who: u.email || u.uid })}>ลบคลิป/งานรอ</button>
                        <button type="button" className="btn btn-soft btn-sm" disabled={busy} onClick={() => setConfirm({ action: 'user-accounts', uid: u.uid, who: u.email || u.uid })}>ลบบัญชีที่เก็บ</button>
                        <button type="button" className="btn btn-soft btn-sm" disabled={busy} onClick={() => setConfirm({ action: 'user-history', uid: u.uid, who: u.email || u.uid })}>ลบประวัติ</button>
                        <button type="button" className="btn btn-sm !bg-coral !text-white" disabled={busy} onClick={() => setConfirm({ action: 'user-all', uid: u.uid, who: u.email || u.uid })}>ลบทั้งหมด</button>
                      </div>
                    </div>
                  ))}
                </Card>

                <Card title="ตั้งค่าขีดจำกัดพื้นที่">
                  <div className="grid sm:grid-cols-3 gap-3">
                    {([['file', 'คลิปละไม่เกิน (GB)'], ['perUser', 'ต่อผู้ใช้ไม่เกิน (GB)'], ['total', 'ทั้งระบบไม่เกิน (GB)']] as const).map(([k, label]) => (
                      <label key={k} className="block">
                        <span className="field-label">{label}</span>
                        <input className="field" type="number" min="0.01" step="0.5" value={limits[k]} onChange={e => setLimits(l => ({ ...l, [k]: e.target.value }))} />
                      </label>
                    ))}
                  </div>
                  {total > 10 && <p className="note note-warn">เกิน 10 GB ส่วนที่เกินจะคิดเงินกับ Cloudflare (ประมาณ 0.015 ดอลลาร์ต่อ GB ต่อเดือน)</p>}
                  <div className="flex gap-2">
                    <button type="button" className="btn btn-ink" disabled={busy}
                      onClick={() => void run(async () => { await saveLimits(Number(limits.file), Number(limits.perUser), Number(limits.total)); return 'บันทึกขีดจำกัดแล้ว ใช้ทันที'; })}>บันทึก</button>
                    <button type="button" className="btn btn-soft" disabled={busy}
                      onClick={() => setLimits({ file: String(s.defaults.file / GB), perUser: String(s.defaults.perUser / GB), total: String(s.defaults.total / GB) })}>ใช้ค่าเริ่มต้น</button>
                  </div>
                </Card>
              </>
            ) : (
              <Card title="พื้นที่เก็บคลิป"><p className="note note-warn">เซิร์ฟเวอร์ยังไม่ได้ตั้งค่า R2 (ตัวแปร R2_* บน Vercel)</p></Card>
            )}

            <Card title="ข้อมูลที่จำไว้ในเครื่องนี้">
              <p className="text-sm text-muted">บัญชีที่เชื่อม ตำแหน่งการ์ด แคปชั่นที่ร่างไว้ และคลิปที่รอในคิวของเบราว์เซอร์นี้ ไม่กระทบข้อมูลบนเซิร์ฟเวอร์</p>
              <button type="button" className="btn btn-soft btn-sm"
                onClick={() => {
                  if (!window.confirm('ล้างบัญชีที่เชื่อม ตำแหน่งการ์ด ร่างแคปชั่น และคลิปในคิวของเบราว์เซอร์นี้? ต้องเชื่อมบัญชีใหม่หลังล้าง')) return;
                  Object.keys(localStorage).filter(k => k.startsWith('zautoport:')).forEach(k => localStorage.removeItem(k));
                  indexedDB.deleteDatabase('zautoport-queue').onsuccess = () => location.reload();
                  window.setTimeout(() => location.reload(), 1500);
                }}>ล้างข้อมูลในเครื่องนี้</button>
            </Card>
          </>
        )}
      </div>

      {moveAsk && (
        <div className="backdrop fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-label="ย้ายทั้งหมดไป Zbackup">
          <div className="sheet max-w-md w-full p-6 space-y-4 text-ink">
            <h2 className="text-xl">ย้ายทั้งหมดไป Zbackup</h2>
            <p>รวมคลิปที่ยังรอโพสต์ <strong>{data?.storage?.waitingClips ?? 0} ไฟล์</strong> งานรอเหล่านั้นจะถูก<strong>ยกเลิก</strong> เพราะคลิปออกจากที่เก็บแล้ว
              รายละเอียดงาน (แคปชั่น แพลตฟอร์ม เวลา) จะเก็บเป็นไฟล์ .json ข้างคลิปใน Zbackup เพื่อตั้งใหม่ภายหลัง</p>
            <div className="flex gap-2 justify-end">
              <button type="button" className="btn btn-soft" onClick={() => setMoveAsk(false)}>ยกเลิก</button>
              <button type="button" className="btn btn-go" onClick={() => { setMoveAsk(false); startMove('all'); }}>อนุมัติและย้าย</button>
            </div>
          </div>
        </div>
      )}

      {confirm && (
        <div className="backdrop fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-label="ยืนยันการลบ">
          <div className="sheet max-w-md w-full p-6 space-y-4 text-ink">
            <h2 className="text-xl">ยืนยันการลบ</h2>
            <p>{ACTION_TEXT[confirm.action]}{confirm.who ? ' — ' + confirm.who : ''}</p>
            <p className="text-sm text-muted">ลบแล้วกู้คืนไม่ได้</p>
            <div className="flex gap-2 justify-end">
              <button type="button" className="btn btn-soft" onClick={() => setConfirm(null)}>ยกเลิก</button>
              <button type="button" className="btn !bg-coral !text-white" disabled={busy}
                onClick={() => { const c = confirm; setConfirm(null); void run(async () => `ลบแล้ว ${(await deleteData(c.action, c.uid)).removed} รายการ`); }}>ลบ</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
