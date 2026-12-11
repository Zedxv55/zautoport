import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bangkokLocalToUtcIso,
  computeScheduledTimes,
  utcIsoToBangkokParts,
} from './scheduling';

test('bangkokLocalToUtcIso converts UTC+7 wall clock to UTC accurately', () => {
  const utc = bangkokLocalToUtcIso('2026-12-15', '09:30');
  assert.equal(utc, '2026-12-15T02:30:00.000Z');

  const parts = utcIsoToBangkokParts(utc);
  assert.equal(parts.date, '2026-12-15');
  assert.equal(parts.time, '09:30');
});

test('computeScheduledTimes handles staggered intervals in hours and days', () => {
  const times = computeScheduledTimes(3, {
    mode: 'staggered',
    scheduledDate: '2026-12-20',
    scheduledTime: '10:00',
    staggerInterval: 2,
    staggerUnit: 'hours',
  });
  assert.deepEqual(times, [
    '2026-12-20T03:00:00.000Z',
    '2026-12-20T05:00:00.000Z',
    '2026-12-20T07:00:00.000Z',
  ]);
});

test('computeScheduledTimes assigns recurring slots sequentially in Asia/Bangkok', () => {
  // 2026-12-11 06:00:00Z = 2026-12-11 13:00:00 ICT (Friday, dayOfWeek = 5)
  const now = new Date('2026-12-11T06:00:00.000Z');
  const times = computeScheduledTimes(
    3,
    {
      mode: 'recurring',
      recurringSlots: {
        '0': [],
        '1': ['09:00'],
        '2': [],
        '3': [],
        '4': [],
        '5': ['10:00', '18:00'], // 10:00 ICT already passed, 18:00 ICT upcoming
        '6': ['12:00'],
      },
    },
    now,
  );
  assert.deepEqual(times, [
    '2026-12-11T11:00:00.000Z', // Fri 18:00 ICT
    '2026-12-12T05:00:00.000Z', // Sat 12:00 ICT
    '2026-12-14T02:00:00.000Z', // Mon 09:00 ICT
  ]);
});
