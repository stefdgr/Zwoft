import { describe, expect, it } from 'vitest';
import type { RideMeta } from '../recording/types';
import { periodStarts, totalsSince } from './totals';

const ride = (startedAt: number, movingS: number, distanceM: number, kj: number): RideMeta => ({
  id: String(startedAt),
  startedAt,
  status: 'finished',
  name: 'r',
  summary: { elapsedS: movingS, movingS, distanceM, avgSpeed: 0, maxSpeed: 0, kj, ftp: 250 },
});

describe('totals', () => {
  it('week starts on Monday, month on the 1st', () => {
    const wed = new Date(2026, 10, 11, 15).getTime(); // Wed 11 Nov 2026
    const { week, month } = periodStarts(wed);
    expect(new Date(week)).toEqual(new Date(2026, 10, 9));
    expect(new Date(month)).toEqual(new Date(2026, 10, 1));
  });
  it('sums rides since a date', () => {
    const since = new Date(2026, 10, 9).getTime();
    const t = totalsSince(
      [ride(since + 1000, 3600, 30000, 500), ride(since - 1000, 3600, 99000, 999)],
      since,
    );
    expect(t).toEqual({ count: 1, hours: 1, km: 30, kj: 500 });
  });
});
