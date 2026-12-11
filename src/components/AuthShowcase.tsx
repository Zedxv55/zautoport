import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Play } from 'lucide-react';
import { PlatformLogo } from './PlatformLogos';
import type { PlatformId } from '../types/autoport';

interface ShowcasePlatform {
  id: PlatformId;
  label: string;
  sublabel: string;
  positionClass: string;
  floatDelay: number;
  dotColor: string;
}

const PLATFORMS: ShowcasePlatform[] = [
  {
    id: 'facebook',
    label: 'Facebook',
    sublabel: 'Reels & Pages',
    positionClass: 'top-3 left-2 xl:left-4',
    floatDelay: 0,
    dotColor: '#38BDF8',
  },
  {
    id: 'instagram',
    label: 'Instagram',
    sublabel: 'Reels',
    positionClass: 'bottom-3 left-2 xl:left-4',
    floatDelay: 0.7,
    dotColor: '#EC4899',
  },
  {
    id: 'youtube',
    label: 'YouTube',
    sublabel: 'Shorts & Video',
    positionClass: 'top-3 right-2 xl:right-4',
    floatDelay: 1.3,
    dotColor: '#F87171',
  },
  {
    id: 'tiktok',
    label: 'TikTok',
    sublabel: 'Direct Post',
    positionClass: 'bottom-3 right-2 xl:right-4',
    floatDelay: 2.0,
    dotColor: '#8B5CF6',
  },
];

const WIRE_PATHS: { id: string; d: string; color: string; delay: number }[] = [
  { id: 'fb', d: 'M 255 155 C 195 155, 180 65, 132 58', color: '#38BDF8', delay: 0 },
  { id: 'ig', d: 'M 255 190 C 195 190, 180 280, 132 287', color: '#EC4899', delay: 0.6 },
  { id: 'yt', d: 'M 365 155 C 425 155, 440 65, 488 58', color: '#F87171', delay: 1.1 },
  { id: 'tt', d: 'M 365 190 C 425 190, 440 280, 488 287', color: '#8B5CF6', delay: 1.6 },
];

export function AuthShowcase() {
  const prefersReducedMotion = useReducedMotion();
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true,
  );

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  if (!isDesktop) {
    return null;
  }

  return (
    <section
      aria-label="ภาพรวมการทำงานของ Autoport"
      className="hidden lg:flex lg:w-[55%] relative overflow-hidden bg-[#070B14] border-r border-slate-800/70 flex-col justify-between p-10 xl:p-14"
    >
      {/* Ambient studio glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-28 -left-24 w-[420px] h-[420px] rounded-full bg-[#38BDF8]/14 blur-[120px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 right-0 w-[440px] h-[440px] rounded-full bg-[#8B5CF6]/16 blur-[130px]"
      />

      {/* Subtle node-canvas dot grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 auth-node-grid opacity-55"
      />

      {/* Top studio label */}
      <div className="relative z-10 flex items-center gap-2.5">
        <span className="w-2 h-2 rounded-full bg-sky-400" />
        <span className="text-xs font-medium tracking-wider uppercase text-slate-400">
          Multi-Platform Video Studio
        </span>
      </div>

      {/* Animated Node Workflow Visual */}
      <div className="relative z-10 my-auto py-8 flex items-center justify-center">
        <div className="relative w-full max-w-[620px] h-[345px]">
          {/* Curved SVG connection wires + traveling light dots */}
          <svg
            viewBox="0 0 620 345"
            className="absolute inset-0 w-full h-full pointer-events-none"
            aria-hidden="true"
          >
            <defs>
              <filter id="wire-dot-glow" x="-80%" y="-80%" width="260%" height="260%">
                <feGaussianBlur stdDeviation="2.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {WIRE_PATHS.map((wire) => (
              <g key={wire.id}>
                <path
                  d={wire.d}
                  fill="none"
                  stroke="rgba(148, 163, 184, 0.2)"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <path
                  d={wire.d}
                  fill="none"
                  stroke={wire.color}
                  strokeOpacity="0.45"
                  strokeWidth="1.5"
                  strokeDasharray="5 7"
                  className={prefersReducedMotion ? '' : 'auth-wire-dash'}
                />
                {!prefersReducedMotion && (
                  <circle r="3.8" fill={wire.color} filter="url(#wire-dot-glow)">
                    <animateMotion
                      dur="2.8s"
                      begin={`${wire.delay}s`}
                      repeatCount="indefinite"
                      path={wire.d}
                    />
                  </circle>
                )}
              </g>
            ))}
          </svg>

          {/* Center 9:16 Vertical Video Node Card */}
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5, ease: 'easeOut' }}
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[132px]"
          >
            <div className="rounded-2xl border border-sky-400/35 bg-[#0D1424]/95 p-2 shadow-[0_20px_50px_-15px_rgba(56,189,248,0.28)] backdrop-blur-md">
              <div className="relative aspect-[9/16] rounded-xl overflow-hidden bg-gradient-to-br from-slate-800 via-[#121D35] to-violet-950/80 border border-slate-700/60 flex flex-col justify-between p-2.5">
                <div className="flex items-center justify-between">
                  <span className="px-1.5 py-0.5 rounded bg-slate-950/70 text-[10px] font-mono text-sky-300 border border-slate-700/70">
                    9:16
                  </span>
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                </div>

                <div className="mx-auto w-11 h-11 rounded-full bg-gradient-to-br from-sky-400 to-violet-500 flex items-center justify-center shadow-lg shadow-sky-500/25">
                  <Play className="w-5 h-5 text-slate-950 fill-slate-950 ml-0.5" />
                </div>

                <div className="space-y-1.5">
                  <div className="h-1.5 w-full rounded-full bg-slate-700/80 overflow-hidden">
                    <div className="h-full w-3/4 rounded-full bg-gradient-to-r from-sky-400 to-violet-400" />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-300 font-mono">
                    <span>วิดีโอหลัก</span>
                    <span>00:45</span>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>

          {/* Surrounding 4 Glass Platform Node Cards */}
          {PLATFORMS.map((item) => (
            <motion.div
              key={item.id}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
              animate={
                prefersReducedMotion
                  ? { opacity: 1 }
                  : {
                      opacity: 1,
                      y: [0, -6, 0],
                    }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0.2 }
                  : {
                      opacity: { duration: 0.45, delay: item.floatDelay * 0.15 },
                      y: {
                        duration: 4.2,
                        repeat: Infinity,
                        ease: 'easeInOut',
                        delay: item.floatDelay,
                      },
                    }
              }
              className={`absolute ${item.positionClass} w-[166px] rounded-xl border border-slate-700/70 bg-[#0F172A]/80 backdrop-blur-md px-3.5 py-2.5 shadow-xl shadow-black/30`}
            >
              <div className="flex items-center gap-2.5">
                <PlatformLogo platform={item.id} className="w-7 h-7 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-100 truncate">
                    {item.label}
                  </p>
                  <p className="text-[11px] text-slate-400 truncate">{item.sublabel}</p>
                </div>
              </div>
            </motion.div>
          ))}
        </div>
      </div>

      {/* Bottom Headline & Subcopy */}
      <div className="relative z-10 max-w-lg space-y-3">
        <h2 className="font-display text-3xl xl:text-[34px] font-bold text-slate-50 leading-snug text-balance">
          โพสต์ครั้งเดียว ไปครบทุกแพลตฟอร์ม
        </h2>
        <p className="text-slate-400 text-base leading-relaxed">
          ลากเส้น เลือกเวลา แล้วปล่อยให้ Autoport ทำงานแทนคุณ
        </p>
      </div>
    </section>
  );
}
