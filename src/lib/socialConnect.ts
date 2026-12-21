import { auth } from './firebase';
import type { SocialPlatform, SocialSession } from './socialPost';

/** Opens the platform's consent window. Call it directly from a click so Chrome allows the popup. */
export async function connectSocial(platform: SocialPlatform, signal: AbortSignal): Promise<SocialSession> {
  const popup = window.open('about:blank', '_blank', 'popup,width=600,height=720');
  if (!popup) throw Error('กรุณาอนุญาตป๊อปอัปใน Chrome แล้วกดเชื่อมอีกครั้ง');
  const done = new AbortController();
  const stop = AbortSignal.any([signal, done.signal, AbortSignal.timeout(600000)]);
  const post = async (step: string, body: object) => {
    const token = await auth.currentUser?.getIdToken();
    const res = await fetch('/api/connect/' + platform + '/' + step, {
      method: 'POST', signal: stop, body: JSON.stringify(body),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Error(data.error || 'เชื่อมไม่สำเร็จ');
    return data;
  };
  try {
    const { state, url } = await post('start', {});
    const code = await new Promise<string>((resolve, reject) => {
      stop.throwIfAborted();
      stop.addEventListener('abort', () => reject(Error('ยกเลิกการเชื่อมบัญชี')), { once: true });
      const receive = (data: any) => {
        if (data?.type !== 'autoport:connect' || data.platform !== platform || data.state !== state) return;
        data.code ? resolve(data.code) : reject(Error('ยกเลิกการให้สิทธิ์'));
      };
      // Some consent pages cut the link to the opener, so the return page also broadcasts.
      // popup.closed is unreliable in that case and is deliberately not used.
      const channel = new BroadcastChannel('zautoport-connect');
      channel.onmessage = e => receive(e.data);
      stop.addEventListener('abort', () => channel.close(), { once: true });
      window.addEventListener('message', e => { if (e.origin === location.origin) receive(e.data); }, { signal: stop });
      popup.location.replace(url);
    });
    return await post('finish', { state, code });
  } finally {
    done.abort();
    popup.close();
  }
}
