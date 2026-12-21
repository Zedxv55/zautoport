import { useEffect } from 'react';
import { bangkokMinutes, useNow } from './Sky';

/** ยังไม่มืด (05:45–18:40 เวลาไทย) ใช้โลโก้ดำเหลือง กลางคืนใช้ขาวดำ */
const isDay = (minutes: number) => minutes >= 345 && minutes < 1120;

export function AutoportLogo({
  size = 'md',
  onDark = true,
  minutes,
}: {
  size?: 'md' | 'lg';
  onDark?: boolean;
  /** เวลาของท้องฟ้าที่โลโก้วางอยู่ ไม่ใส่ = เวลาจริง */
  minutes?: number;
}) {
  const big = size === 'lg';
  const now = bangkokMinutes(useNow());
  const tabSuffix = isDay(now) ? '-day' : '';
  useEffect(() => {
    document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.setAttribute('href', `/favicon${tabSuffix}.png`);
  }, [tabSuffix]);
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <img src={isDay(minutes ?? now) ? '/logo-day.png' : '/logo.png'} alt=""
        className={`${big ? 'w-14 h-14 rounded-[20px]' : 'w-12 h-12 rounded-2xl'} shadow-[0_8px_20px_-8px_rgb(20_24_58_/_0.7)]`} />
      <span
        className={`font-display font-medium ${big ? 'text-3xl' : 'text-2xl hidden sm:inline'} ${onDark ? 'text-white' : 'text-ink'}`}
      >
        zautoport
      </span>
    </span>
  );
}
