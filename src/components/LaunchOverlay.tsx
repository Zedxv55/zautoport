import { useEffect, useRef } from 'react';
import type { PlatformId } from '../types/autoport';
import { PlatformLogo } from './PlatformLogos';
import { PlaneShape, Sky } from './Sky';

/** ฉากเครื่องขึ้นหลังกดโพสต์สำเร็จ แตะเพื่อข้ามได้ */
export function LaunchOverlay({
  text,
  platforms,
  minutes,
  onDone,
}: {
  text: string;
  platforms: PlatformId[];
  minutes: number;
  onDone: () => void;
}) {
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  useEffect(() => {
    const t = window.setTimeout(() => doneRef.current(), 3200);
    return () => window.clearTimeout(t);
  }, []);

  return (
    <div className="backdrop fixed inset-0 z-[60]" role="status">
      <Sky minutes={minutes} className="absolute inset-0 overflow-hidden grid place-items-center">
        <button type="button" onClick={onDone} aria-label="ไปหน้าคิว" className="absolute inset-0" />
        <svg
          viewBox="-60 -40 100 80"
          className="takeoff absolute w-[340px] max-w-[60vw] pointer-events-none"
          aria-hidden="true"
        >
          <path d="M-58 0h34" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeDasharray="1 7" />
          <PlaneShape scale={1.3} />
        </svg>
        <div className="relative pointer-events-none text-center px-6">
          <div className="flex justify-center gap-3 mb-5">
            {platforms.map((p, i) => (
              <span
                key={p}
                className="pop w-16 h-16 rounded-full bg-white grid place-items-center shadow-xl"
                style={{ animationDelay: `${700 + i * 160}ms` }}
              >
                <PlatformLogo platform={p} className="w-9 h-9" />
              </span>
            ))}
          </div>
          <div className="pop sheet px-8 py-6 max-w-md" style={{ animationDelay: '500ms' }}>
            <p className="font-display text-4xl">ออกเดินทางแล้ว!</p>
            <p className="mt-2 text-muted leading-relaxed">{text}</p>
          </div>
        </div>
      </Sky>
    </div>
  );
}
