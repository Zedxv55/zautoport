import type { IntervalUnit, ScheduleMode, WorkspaceDoc } from '../types/autoport';

const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface ScheduleInput {
  mode: ScheduleMode;
  scheduledDate?: string; // YYYY-MM-DD in Asia/Bangkok
  scheduledTime?: string; // HH:mm in Asia/Bangkok
  staggerInterval?: number;
  staggerUnit?: IntervalUnit;
  recurringSlots?: WorkspaceDoc['recurringSlots'];
}

/**
 * Converts a YYYY-MM-DD and HH:mm wall-clock string in Asia/Bangkok (UTC+7)
 * into a UTC ISO-8601 string.
 */
export function bangkokLocalToUtcIso(dateStr: string, timeStr: string): string {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(timeStr.trim());
  if (!dateMatch || !timeMatch) {
    throw new Error('รูปแบบวันที่หรือเวลาไม่ถูกต้อง (ต้องเป็น YYYY-MM-DD และ HH:mm)');
  }
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) {
    throw new Error('ค่าวันที่หรือเวลาไม่ถูกต้อง');
  }

  const utcMillis = Date.UTC(year, month - 1, day, hour, minute, 0, 0) - BANGKOK_OFFSET_MS;
  return new Date(utcMillis).toISOString();
}

/**
 * Formats a UTC ISO string into Asia/Bangkok parts and Thai display string.
 */
export function utcIsoToBangkokParts(isoUtc: string): {
  date: string;
  time: string;
  dayOfWeek: number;
  display: string;
  shortDisplay: string;
} {
  const parsed = new Date(isoUtc);
  if (Number.isNaN(parsed.getTime())) {
    return {
      date: '',
      time: '',
      dayOfWeek: 0,
      display: '-',
      shortDisplay: '-',
    };
  }
  const bkkMs = parsed.getTime() + BANGKOK_OFFSET_MS;
  const bkk = new Date(bkkMs);
  const year = bkk.getUTCFullYear();
  const month = String(bkk.getUTCMonth() + 1).padStart(2, '0');
  const day = String(bkk.getUTCDate()).padStart(2, '0');
  const hour = String(bkk.getUTCHours()).padStart(2, '0');
  const minute = String(bkk.getUTCMinutes()).padStart(2, '0');

  const thaiMonths = [
    'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
    'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
  ];
  const thaiYear = year + 543;
  const monthLabel = thaiMonths[bkk.getUTCMonth()];

  return {
    date: `${year}-${month}-${day}`,
    time: `${hour}:${minute}`,
    dayOfWeek: bkk.getUTCDay(),
    display: `${Number(day)} ${monthLabel} ${thaiYear} · ${hour}:${minute} น.`,
    shortDisplay: `${Number(day)} ${monthLabel} ${hour}:${minute}`,
  };
}

export function getBangkokNowDateAndTime(now: Date = new Date()): { date: string; time: string } {
  const parts = utcIsoToBangkokParts(now.toISOString());
  return { date: parts.date, time: parts.time };
}

function getIntervalMs(interval: number, unit: IntervalUnit): number {
  const safe = Math.max(1, Math.floor(interval));
  if (unit === 'minutes') return safe * 60 * 1000;
  if (unit === 'hours') return safe * 60 * 60 * 1000;
  return safe * 24 * 60 * 60 * 1000;
}

/**
 * Generates UTC ISO timestamps for each video in a batch (length = videoCount).
 */
export function computeScheduledTimes(
  videoCount: number,
  input: ScheduleInput,
  now: Date = new Date(),
): string[] {
  if (videoCount <= 0) return [];

  if (input.mode === 'now') {
    const nowIso = now.toISOString();
    return Array.from({ length: videoCount }, () => nowIso);
  }

  if (input.mode === 'scheduled') {
    if (!input.scheduledDate || !input.scheduledTime) {
      throw new Error('กรุณาระบุวันที่และเวลาที่ต้องการโพสต์');
    }
    const utcIso = bangkokLocalToUtcIso(input.scheduledDate, input.scheduledTime);
    return Array.from({ length: videoCount }, () => utcIso);
  }

  if (input.mode === 'staggered') {
    if (!input.scheduledDate || !input.scheduledTime) {
      throw new Error('กรุณาระบุวันและเวลาเริ่มต้นสำหรับการทยอยโพสต์');
    }
    const startMs = new Date(
      bangkokLocalToUtcIso(input.scheduledDate, input.scheduledTime),
    ).getTime();
    const stepMs = getIntervalMs(input.staggerInterval ?? 60, input.staggerUnit ?? 'minutes');
    return Array.from({ length: videoCount }, (_, idx) =>
      new Date(startMs + idx * stepMs).toISOString(),
    );
  }

  // mode === 'recurring'
  const slots = input.recurringSlots;
  if (!slots) {
    throw new Error('กรุณาตั้งค่าช่วงเวลาของคิวประจำอย่างน้อย 1 ช่วงเวลา');
  }

  const normalizedByDay: Record<number, string[]> = {
    0: [],
    1: [],
    2: [],
    3: [],
    4: [],
    5: [],
    6: [],
  };
  let totalSlotsPerWeek = 0;
  for (let d = 0; d <= 6; d += 1) {
    const key = String(d) as keyof WorkspaceDoc['recurringSlots'];
    const dayTimes = Array.isArray(slots[key]) ? slots[key] : [];
    const validSorted = Array.from(
      new Set(dayTimes.filter((t) => /^\d{2}:\d{2}$/.test(t))),
    ).sort();
    normalizedByDay[d] = validSorted;
    totalSlotsPerWeek += validSorted.length;
  }

  if (totalSlotsPerWeek === 0) {
    throw new Error('กรุณาเลือกวันและเวลาในคิวประจำอย่างน้อย 1 รอบ');
  }

  const results: string[] = [];
  const nowMs = now.getTime();
  const startBkkMs = nowMs + BANGKOK_OFFSET_MS;
  const startBkkDayMidnightMs = Date.UTC(
    new Date(startBkkMs).getUTCFullYear(),
    new Date(startBkkMs).getUTCMonth(),
    new Date(startBkkMs).getUTCDate(),
    0,
    0,
    0,
    0,
  );

  // Search up to 365 days ahead for sequential slots
  for (let dayOffset = 0; dayOffset < 365 && results.length < videoCount; dayOffset += 1) {
    const dayBkkMs = startBkkDayMidnightMs + dayOffset * 24 * 60 * 60 * 1000;
    const dayDate = new Date(dayBkkMs);
    const dow = dayDate.getUTCDay();
    const dateStr = `${dayDate.getUTCFullYear()}-${String(dayDate.getUTCMonth() + 1).padStart(2, '0')}-${String(dayDate.getUTCDate()).padStart(2, '0')}`;
    const times = normalizedByDay[dow] || [];
    for (const timeStr of times) {
      const candidateIso = bangkokLocalToUtcIso(dateStr, timeStr);
      if (new Date(candidateIso).getTime() > nowMs) {
        results.push(candidateIso);
        if (results.length >= videoCount) break;
      }
    }
  }

  if (results.length < videoCount) {
    throw new Error('ไม่สามารถคำนวณรอบเวลาในคิวประจำได้ครบตามจำนวนวิดีโอ');
  }

  return results;
}
