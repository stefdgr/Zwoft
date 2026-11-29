import type { RideMeta } from '../recording/types';

export interface Totals {
  count: number;
  hours: number;
  km: number;
  kj: number;
}

/** Start of the current week (Monday 00:00 local) and month. */
export function periodStarts(now: number): { week: number; month: number } {
  const d = new Date(now);
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const sinceMonday = (day.getDay() + 6) % 7;
  const week = new Date(day.getFullYear(), day.getMonth(), day.getDate() - sinceMonday).getTime();
  const month = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  return { week, month };
}

export function totalsSince(rides: RideMeta[], since: number): Totals {
  const t: Totals = { count: 0, hours: 0, km: 0, kj: 0 };
  for (const r of rides) {
    if (r.status !== 'finished' || r.startedAt < since) continue;
    t.count++;
    t.hours += (r.summary?.movingS ?? 0) / 3600;
    t.km += (r.summary?.distanceM ?? 0) / 1000;
    t.kj += r.summary?.kj ?? 0;
  }
  return t;
}
