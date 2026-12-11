import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';

/** ท้องฟ้าที่เปลี่ยนสีตามเวลา (นาทีของวัน ตามเวลาไทย) */
const KEYFRAMES: [number, string, string, string][] = [
  [0, '#070B2A', '#131A4D', '#2B2A6B'],
  [300, '#0B1038', '#232465', '#5A3F86'],
  [360, '#2B3A8C', '#C46A8F', '#FFB56B'],
  [480, '#1E6FD9', '#6CB6F7', '#D8F0FF'],
  [720, '#0F62D6', '#4FA6F8', '#C9ECFF'],
  [960, '#1A5FCB', '#6FAEF0', '#FFE3B0'],
  [1080, '#3B2A8F', '#E0567A', '#FFB24D'],
  [1140, '#1E1A66', '#7A3A8E', '#F0725C'],
  [1230, '#0A0E36', '#1A1D5A', '#37307A'],
  [1440, '#070B2A', '#131A4D', '#2B2A6B'],
];

function mix(a: string, b: string, t: number): string {
  const n = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const ch = [0, 1, 2].map((i) =>
    Math.round(n(a, i) + (n(b, i) - n(a, i)) * t)
      .toString(16)
      .padStart(2, '0'),
  );
  return `#${ch.join('')}`;
}

export function skyColors(minutes: number): [string, string, string] {
  const m = Math.min(1440, Math.max(0, minutes));
  const i = Math.max(
    1,
    KEYFRAMES.findIndex((k) => k[0] >= m),
  );
  const a = KEYFRAMES[i - 1];
  const b = KEYFRAMES[i];
  const t = (m - a[0]) / (b[0] - a[0]);
  return [mix(a[1], b[1], t), mix(a[2], b[2], t), mix(a[3], b[3], t)];
}

export function minutesOf(time: string): number {
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

export function timeOf(minutes: number): string {
  const m = Math.min(1439, Math.max(0, Math.round(minutes)));
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export function bangkokMinutes(now = Date.now()): number {
  const d = new Date(now + 7 * 60 * 60 * 1000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

export function useNow(intervalMs = 20000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return now;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

function Cloud({ className, style }: { className: string; style?: CSSProperties }) {
  return (
    <svg viewBox="0 -16 170 84" className={`sky-cloud ${className}`} style={style}>
      <path
        d="M30 64a24 24 0 0 1 2-48 34 34 0 0 1 63-4 26 26 0 0 1 38 18 18 18 0 0 1 1 34z"
        fill="#fff"
      />
    </svg>
  );
}

const STARS = Array.from({ length: 46 }, (_, i) => ({
  left: Math.abs(Math.sin(i * 12.9898) * 43758.5) % 100,
  top: Math.abs(Math.sin(i * 78.233) * 23421.6) % 62,
  size: 1.5 + ((i * 7) % 3) * 0.8,
  delay: (i % 9) * 0.45,
}));

/** ขอบฟ้ากรุงเทพฯ: พระปรางค์ สะพานขึง และตึก */
function Horizon() {
  return (
    <svg
      viewBox="0 0 1440 220"
      preserveAspectRatio="xMidYMax slice"
      className="absolute inset-x-0 bottom-0 w-full h-[24%] min-h-[120px]"
    >
      <g className="sky-far">
        <path d="M0 220V150h46v-28h40v44h34v-62h30v40h44v76zM1220 220v-96h36V84h30v60h40v-34h34v54h80v56zM470 220v-50h34v-34h28v60h44v24zM840 220v-74h26v-30h34v52h40v52z" />
        <path d="M268 220l8-64 6-6 5-44 5-5 5-38 4-5 3-30 2-18 2 18 3 30 4 5 5 38 5 5 5 44 6 6 8 64z" />
        <path d="M236 220l5-38 4-4 4-28 3-18 3 18 4 28 4 4 5 38zM346 220l5-38 4-4 4-28 3-18 3 18 4 28 4 4 5 38z" />
        <path d="M1050 220l26-150 4-34 4 34 26 150h-9l-19-104h-4l-19 104z" />
        <path
          d="M1080 60L880 190M1080 70L930 190M1080 82L975 190M1080 94L1015 190M1080 60l200 130M1080 70l150 120M1080 82l105 108M1080 94l65 96"
          className="sky-cable"
        />
        <path d="M860 188h440v7H860z" />
      </g>
      <path
        className="sky-near"
        d="M0 220v-34c150-36 300-40 470-12 160 26 260 22 420-4 190-30 360-26 550 18v32z"
      />
    </svg>
  );
}

export function Sky({
  minutes,
  children,
  className = '',
  arcRange = [6, 92],
}: {
  minutes: number;
  /** ช่วงแนวนอน (%) ที่ดวงอาทิตย์/ดวงจันทร์เคลื่อนผ่าน */
  arcRange?: [number, number];
  children?: ReactNode;
  className?: string;
}) {
  const [a, b, c] = skyColors(minutes);
  const night =
    minutes < 720 ? 1 - clamp01((minutes - 300) / 100) : clamp01((minutes - 1080) / 120);
  const sunT = (minutes - 345) / 780;
  const moonT = ((minutes < 345 ? minutes + 1440 : minutes) - 1115) / 680;
  const arc = (t: number): CSSProperties => ({
    left: `${arcRange[0] + (arcRange[1] - arcRange[0]) * t}%`,
    top: `${70 - 60 * Math.sin(Math.PI * clamp01(t))}%`,
    opacity: t > -0.02 && t < 1.02 ? 1 : 0,
  });

  return (
    <div
      className={`sky ${className}`}
      style={{ '--sky-a': a, '--sky-b': b, '--sky-c': c } as CSSProperties}
    >
      <div aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute inset-0 transition-opacity duration-1000" style={{ opacity: night }}>
          {STARS.map((s, i) => (
            <span
              key={i}
              className="sky-star"
              style={{
                left: `${s.left}%`,
                top: `${s.top}%`,
                width: `${s.size}px`,
                height: `${s.size}px`,
                animationDelay: `${s.delay}s`,
              }}
            />
          ))}
        </div>
        <div className="sky-sun" style={arc(sunT)} />
        <div className="sky-moon" style={arc(moonT)} />
        <Cloud className="w-48 top-[15%] left-[6%]" style={{ opacity: 0.85 - night * 0.7 }} />
        <Cloud
          className="w-72 top-[44%] left-[64%]"
          style={{ opacity: 0.7 - night * 0.6, animationDelay: '-18s' }}
        />
        <Cloud
          className="w-36 top-[8%] left-[78%]"
          style={{ opacity: 0.75 - night * 0.6, animationDelay: '-30s' }}
        />
        <Cloud
          className="w-56 top-[62%] left-[-4%]"
          style={{ opacity: 0.6 - night * 0.5, animationDelay: '-9s' }}
        />
        <Horizon />
      </div>
      {children}
    </div>
  );
}

/** เครื่องบินมองจากบน หันขวา จุดกลางอยู่ที่ 0,0 สำหรับ animateMotion */
export function PlaneShape({ scale = 1 }: { scale?: number }) {
  return (
    <g transform={`scale(${scale})`}>
      <path
        d="M2-3L-7-19h6L12-3zM2 3L-7 19h6L12 3zM-15-2l-5-8h4l8 8zM-15 2l-5 8h4l8-8z"
        fill="#FFC72C"
      />
      <path
        d="M-20 0c0-3 4-4.600 9-4.600H13c6 0 10 2.400 10 4.600s-4 4.600-10 4.600h-24c-5 0-9-1.600-9-4.600z"
        fill="#fff"
        stroke="#14183A"
        strokeOpacity=".2"
      />
      <path d="M15-3c3 .5 5 1.600 5.500 3-.5 1.400-2.500 2.500-5.500 3z" fill="#14183A" />
    </g>
  );
}

export function PlaneIcon({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg viewBox="-24 -24 48 48" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        d="M22 0c0 2.400-3 4.200-7 4.200H6L-5 20h-6l5-15.800h-7L-17 10h-4l2-10-2-10h4l4 5.800h7L-11-20h6L6-4.200h9c4 0 7 1.800 7 4.200z"
      />
    </svg>
  );
}

/** แถบเลื่อนเวลา: ลากแล้วท้องฟ้าทั้งจอเปลี่ยนตาม */
export function SkyDial({
  value,
  onChange,
  label,
}: {
  value: number;
  onChange: (minutes: number) => void;
  label: string;
}) {
  const stops = [0, 300, 360, 480, 720, 960, 1080, 1140, 1230, 1439]
    .map((m) => `${skyColors(m)[1]} ${(m / 1439) * 100}%`)
    .join(', ');
  const isDay = value >= 345 && value < 1120;
  return (
    <input
      type="range"
      min={0}
      max={1435}
      step={5}
      value={Math.min(1435, value)}
      aria-label={label}
      aria-valuetext={`${timeOf(value)} น.`}
      onChange={(e) => onChange(Number(e.target.value))}
      className={`sky-dial nodrag nopan ${isDay ? 'is-day' : 'is-night'}`}
      style={{ backgroundImage: `linear-gradient(90deg, ${stops})` }}
    />
  );
}

/** ตัวเลขแบบป้ายพลิกในสนามบิน */
export function Flaps({ text, size = 'md' }: { text: string; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span className={`flaps flaps-${size}`}>
      <span className="sr-only">{text}</span>
      {text.split('').map((ch, i) =>
        ch === ':' ? (
          <span key={i} aria-hidden="true" className="flap-sep">
            :
          </span>
        ) : (
          <span
            key={`${i}-${ch}`}
            aria-hidden="true"
            className="flap"
            style={{ animationDelay: `${i * 45}ms` }}
          >
            {ch}
          </span>
        ),
      )}
    </span>
  );
}
