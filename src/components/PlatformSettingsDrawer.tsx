import { PlatformApiSettings } from './PlatformApiSettings';
import { SocialLogin } from './SocialLogin';
import type { SocialSession } from '../lib/socialPost';
import { X } from 'lucide-react';
import { useState } from 'react';
import { PLATFORM_LABELS, type PlatformConnectionDoc, type PlatformId, type VideoAssetDoc } from '../types/autoport';
import { PlatformLogo } from './PlatformLogos';

const tools = {
  facebook: 'https://business.facebook.com/latest/home',
  instagram: 'https://www.instagram.com/',
  youtube: 'https://studio.youtube.com/',
  tiktok: 'https://www.tiktok.com/tiktokstudio/upload',
};

export function PlatformSettingsDrawer({ platform, nodeKey, connection, onClose, onConnect, onDisconnect,
  error, busy, video, caption, session, onRemoveSocial }: {
  platform: PlatformId;
  nodeKey: string;
  connection?: PlatformConnectionDoc;
  onClose: () => void;
  onConnect: (key: string) => void;
  onDisconnect: () => void;
  error: string;
  busy: boolean;
  video?: VideoAssetDoc;
  caption: string;
  session?:SocialSession;
  onRemoveSocial:()=>void;
}) {
  const [copied, setCopied] = useState('');
  const name = PLATFORM_LABELS[platform] + (nodeKey.includes('#') ? ' ' + nodeKey.split('#')[1] : '');
  return (
    <div role="dialog" aria-modal="true" aria-label={'จัดการ ' + name}
      className="backdrop fixed inset-0 z-50 flex justify-end">
      <div className="sheet w-full max-w-md overflow-y-auto p-6 space-y-5">
        <header className="flex items-center gap-3">
          <PlatformLogo platform={platform} className="w-10 h-10" />
          <h2 className="flex-1 text-2xl">{name}</h2>
          <button type="button" onClick={onClose} aria-label="ปิด" className="icon-btn"><X /></button>
        </header>
        {platform === 'youtube' && (
          <>
            {connection && <div className="p-4 bg-mist rounded-2xl">
              <strong>{connection.accountName}</strong>
              <p className="text-sm text-muted break-all">{connection.accountId}</p>
            </div>}
            <p>Google จะให้คุณเลือกช่องและอนุญาตให้อ่านข้อมูลช่องกับอัปโหลดคลิป
              สิทธิ์จำไว้ในเครื่องนี้ประมาณ 1 ชั่วโมง เมื่อหมดอายุให้เชื่อมใหม่</p>
            {error && <p className="note note-bad" role="alert">{error}</p>}
            <button type="button" className="btn btn-ink w-full" disabled={busy} onClick={() => onConnect(nodeKey)}>
              {busy ? 'กำลังเชื่อม…' : connection ? 'เปลี่ยนช่องผ่าน Google' : 'เชื่อมผ่าน Google'}
            </button>
            {connection && <button className="btn btn-soft w-full" onClick={onDisconnect}>ถอดช่องออกจากเครื่องนี้</button>}
            <a href="https://myaccount.google.com/connections" target="_blank" rel="noreferrer"
              className="block text-sm underline">จัดการหรือเพิกถอนสิทธิ์ที่ Google</a>
          </>
        )}
        {platform !== 'youtube' && <SocialLogin key={nodeKey + "-login"} platform={platform} nodeKey={nodeKey} session={session} busy={busy} error={error} onConnect={onConnect} onRemove={onRemoveSocial}/>}
        <hr className="border-line" />
        <h3 className="text-lg">โพสต์ด้วยตนเอง</h3>
        <p className="text-muted">เปิด {name} ในแท็บใหม่ แล้วเลือกไฟล์และตรวจบัญชีก่อนโพสต์
          ระบบจะไม่ส่งไฟล์หรือข้อความให้เอง</p>
        {video?.previewUrl && (
          <a className="block underline break-all" href={video.previewUrl} download={video.fileName}>
            บันทึกคลิป · {video.fileName}
          </a>
        )}
        {caption && <button className="btn btn-soft w-full" onClick={async () => {
          try { await navigator.clipboard.writeText(caption); setCopied('คัดลอกแล้ว'); }
          catch { setCopied('คัดลอกไม่ได้ กรุณาเลือกข้อความในช่องแคปชั่น'); }
        }}>{copied || 'คัดลอกแคปชั่น'}</button>}
        <a href={tools[platform]} target="_blank" rel="noreferrer" className="btn btn-ink w-full">
          เปิด {platform === 'youtube' ? 'YouTube Studio' : name} ↗
        </a>
        {platform !== 'youtube' && <PlatformApiSettings key={platform + "-api"} platform={platform} />}
      </div>
    </div>
  );
}
