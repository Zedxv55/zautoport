import { useEffect, useRef, useState } from 'react';

const origin = location.origin === 'http://localhost:3100' ? 'http://localhost:3000'
  : location.origin === 'https://zport-three.vercel.app' ? 'https://zbackup.zeetos.workers.dev' : '';

type Receive = (file: File, batch: boolean, signal: AbortSignal) => Promise<void>;

export function useZbackup(uid: string, receive: Receive, onError: (message: string) => void) {
  const [status, setStatus] = useState('');
  const stop = useRef<(() => void) | undefined>(undefined);
  const receiveRef = useRef(receive);
  receiveRef.current = receive;

  function listen(source: Window, id: string) {
    const abort = new AbortController();
    let port: MessagePort | undefined;
    let index = 0;
    let total = 0;
    let busy = false;
    let lastActivity = Date.now();
    const end = (error?: string) => {
      if (abort.signal.aborted) return;
      abort.abort();
      clearInterval(timer);
      if (error) port?.postMessage({ type: 'cancel' });
      port?.close();
      stop.current = undefined;
      setStatus('');
      if (error) onError(error);
    };
    const timer = window.setInterval(() => {
      if (source.closed || Date.now() - lastActivity > 300_000) {
        end('ขาดการเชื่อมต่อกับ Zbackup กรุณาเลือกคลิปอีกครั้ง');
      }
    }, 1000);
    stop.current = () => end('ยกเลิกการรับคลิปแล้ว');
    setStatus('เลือกคลิปในแท็บ Zbackup');
    onError('');
    window.addEventListener('message', event => {
      if (port || event.origin !== origin || event.source !== source ||
          event.data?.type !== 'zbackup:offer' || event.data.id !== id) return;
      const channel = new MessageChannel();
      port = channel.port1;
      port.onmessage = async ({ data }) => {
        lastActivity = Date.now();
        if (data?.type === 'error') return end(data.error || 'ส่งคลิปไม่สำเร็จ');
        if (data?.type === 'progress') return setStatus(data.text);
        if (data?.type === 'done' && total && index === total) return end();
        if (data?.type !== 'clip' || busy || data.index !== index ||
            !(data.file instanceof File) || !Number.isSafeInteger(data.total) ||
            data.total <= index || (total && data.total !== total)) {
          return end('ข้อมูลคลิปไม่ครบ กรุณาเลือกใหม่');
        }
        total = data.total;
        busy = true;
        try {
          await receiveRef.current(data.file, total > 1, abort.signal);
          if (!abort.signal.aborted) port!.postMessage({ type: 'received', index: index++ });
        } catch (err) {
          end(err instanceof Error ? err.message : 'นำเข้าคลิปไม่สำเร็จ');
        } finally {
          busy = false;
        }
      };
      source.postMessage({ type: 'autoport:ready', id }, origin, [channel.port2]);
    }, { signal: abort.signal });
  }

  // Mounted only inside the verified user's composer. Never enqueue a post here.
  useEffect(() => {
    const id = location.hash.match(/^#zbackup=([a-f0-9-]{36})$/)?.[1];
    if (origin && id && window.opener) {
      history.replaceState(null, '', location.pathname + location.search);
      listen(window.opener, id);
    }
    return () => stop.current?.();
  }, [uid]);

  function pick() {
    if (stop.current || !origin) return;
    const id = crypto.randomUUID();
    const source = window.open(origin + '/#autoport=' + id, '_blank');
    if (!source) return onError('กรุณาอนุญาตป๊อปอัปเพื่อเลือกคลิปจาก Zbackup');
    listen(source, id);
  }

  return { enabled: !!origin, pick, status, cancel: () => stop.current?.() };
}
