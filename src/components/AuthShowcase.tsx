import { useState, type ReactNode } from 'react';
import { PLATFORM_LABELS, type PlatformId } from '../types/autoport';
import { AutoportLogo } from './AutoportLogo';
import { PlatformLogo } from './PlatformLogos';
import { PlaneShape, Sky, SkyDial, bangkokMinutes, timeOf } from './Sky';

const BALLOONS: { id: PlatformId; pos: string; a: string; b: string; delay: string }[] = [
  { id: 'facebook', pos: 'left-[4%] top-[30%] w-[19%]', a: '#1877F2', b: '#62A5FF', delay: '0s' },
  { id: 'instagram', pos: 'left-[29%] top-[6%] w-[15%]', a: '#DD2A7B', b: '#F9A44A', delay: '-2s' },
  { id: 'youtube', pos: 'left-[56%] top-[24%] w-[21%]', a: '#E3262B', b: '#FF8A73', delay: '-4s' },
  { id: 'tiktok', pos: 'left-[82%] top-[2%] w-[14%]', a: '#14183A', b: '#25D9D4', delay: '-1s' },
];

function Balloon({ id, a, b }: { id: PlatformId; a: string; b: string }) {
  return (
    <div className="relative">
      <svg viewBox="0 0 100 140" className="w-full drop-shadow-xl" aria-hidden="true">
        <path d="M36 94l6 24M64 94l-6 24" stroke="#14183A" strokeWidth="1.500" />
        <path d="M50 2C22 2 4 22 4 47c0 24 20 37 32 48h28c12-11 32-24 32-48C96 22 78 2 50 2z" fill={a} />
        <path d="M50 2c-9 0-18 20-18 45 0 24 7 37 11 48h14c4-11 11-24 11-48C68 22 59 2 50 2z" fill={b} />
        <path d="M22 13C10 21 4 33 4 47c0 8 2 15 6 21 0-22 3-42 12-55z" fill="#fff" opacity=".22" />
        <rect x="40" y="117" width="20" height="17" rx="5" fill="#B4713A" />
        <path d="M40 122h20" stroke="#8A5226" strokeWidth="2.500" />
      </svg>
      <span className="absolute left-1/2 top-[34%] -translate-x-1/2 -translate-y-1/2 w-[46%] aspect-square rounded-full bg-white grid place-items-center">
        <PlatformLogo platform={id} className="w-[68%] h-[68%]" />
      </span>
      <span className="sr-only">{PLATFORM_LABELS[id]}</span>
    </div>
  );
}

const ROUTE = 'M-60 330C120 300 130 120 290 150S470 330 600 220 760 60 960 40';

/** ฉากหน้าล็อกอิน: ท้องฟ้าตามเวลาไทยจริง ลากเปลี่ยนเวลาเล่นได้ */
export function AuthShowcase({
  children,
  footer,
  legal,
}: {
  children: ReactNode;
  footer?: ReactNode;
  legal?: ReactNode;
}) {
  const [minutes, setMinutes] = useState(() => bangkokMinutes());
  const wide = window.matchMedia('(min-width: 1024px)').matches;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  return (
    <Sky minutes={minutes} arcRange={wide ? [46, 61] : [80, 90]} className="relative min-h-dvh overflow-hidden">
      <div className="relative min-h-dvh max-w-[1360px] mx-auto flex flex-col lg:flex-row lg:items-stretch gap-4 lg:gap-12 p-4 sm:p-6 lg:p-8">
        <section className="relative flex-1 flex flex-col min-w-0">
          <AutoportLogo size="lg" minutes={minutes} />

          <div className="mt-4 lg:mt-10 text-white">
            <p className="font-display font-medium text-[30px] sm:text-5xl xl:text-[64px] leading-[1.25] lg:leading-[1.2]">
              ปล่อยคลิปครั้งเดียว
              <br />
              ลงจอดทุกช่อง
            </p>
            <p className="hidden lg:block mt-4 text-xl max-w-[44ch] leading-relaxed">
              เลือกคลิป เชื่อมช่อง แล้วส่งตรงไป YouTube จากแท็บนี้
            </p>
          </div>

          <div className="hidden lg:block relative flex-1 min-h-[300px] mt-4">
            <svg
              viewBox="0 0 900 380"
              preserveAspectRatio="none"
              className="absolute inset-0 w-full h-full overflow-visible"
              aria-hidden="true"
            >
              <path d={ROUTE} fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" className="contrail" />
              {!still && (
                <g>
                  <PlaneShape scale={1.9} />
                  <animateMotion dur="11s" repeatCount="indefinite" rotate="auto" path={ROUTE} />
                </g>
              )}
            </svg>
            {BALLOONS.map((bl) => (
              <div
                key={bl.id}
                className={`balloon absolute ${bl.pos}`}
                style={{ animationDelay: bl.delay }}
              >
                <Balloon id={bl.id} a={bl.a} b={bl.b} />
              </div>
            ))}
          </div>

          <div className="hidden lg:block relative w-full max-w-[430px]">
            <p className="text-white mb-2 font-semibold [text-shadow:0_1px_8px_rgb(20_24_58_/_0.7)]">
              ลองเลื่อนเวลาดูสิ ตอนนี้ {timeOf(minutes)} น.
            </p>
            <SkyDial label="เลื่อนเปลี่ยนเวลาท้องฟ้า" value={minutes} onChange={setMinutes} />
          </div>
        </section>

        <main className="relative w-full max-w-[440px] mx-auto lg:mx-0 lg:w-[440px] shrink-0 flex flex-col lg:justify-center">
          <div className="sheet rise">
            <div className="p-5 sm:p-7">{children}</div>
            {footer && (
              <>
                <div className="perf" />
                <div className="px-6 py-3">{footer}</div>
              </>
            )}
          </div>
          {legal && (
            <div className="flex justify-center gap-5 mt-2 text-sm text-white [text-shadow:0_1px_6px_rgb(20_24_58_/_0.9)]">
              {legal}
            </div>
          )}
        </main>
      </div>
    </Sky>
  );
}
