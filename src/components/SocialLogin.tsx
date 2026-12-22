import { PLATFORM_LABELS, type PlatformId } from '../types/autoport';
import type { SocialSession } from '../lib/socialPost';

export function SocialLogin({ platform, nodeKey, session, busy, error, onConnect, onRemove }: {
  platform: PlatformId;
  nodeKey: string;
  session?: SocialSession;
  busy: boolean;
  error: string;
  onConnect: (key: string) => void;
  onRemove: () => void;
}) {
  return <section className="space-y-2">
    {session && <p>บัญชีที่เชื่อม · {session.accountName}</p>}
    {error && <p className="note note-bad" role="alert">{error}</p>}
    <button className="btn btn-ink w-full" onClick={() => onConnect(nodeKey)}>
      {busy ? 'รอการอนุญาต… กดเพื่อเปิดใหม่' : (session ? 'เชื่อมใหม่ ' : 'เชื่อม ') + PLATFORM_LABELS[platform]}
    </button>
    {session && <button className="underline" onClick={onRemove}>ถอดบัญชีออกจากเครื่องนี้</button>}
  </section>;
}
