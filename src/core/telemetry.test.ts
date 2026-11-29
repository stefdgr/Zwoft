import { beforeEach, expect, test } from 'vitest';
import { attach, avg, rate, reset, resample, series, latest } from './telemetry';
import type { Trainer, TrainerData } from './types';

beforeEach(() => reset());

test('buffer trims to 10 minutes', () => {
  for (let t = 0; t <= 700_000; t += 1000) series.power.push(t, 100);
  expect(series.power.firstT()).toBe(100_000);
  expect(series.power.length).toBe(601);
});

test('avg over window', () => {
  for (let t = 1000; t <= 10_000; t += 1000) series.power.push(t, t / 1000);
  // window (7000, 10000] -> 8, 9, 10
  expect(avg('power', 3000, 10_000)).toBe(9);
  expect(avg('cadence', 3000, 10_000)).toBeNull();
});

test('rate over 5 s', () => {
  for (let t = 5000; t <= 10_000; t += 100) series.power.push(t, 1);
  expect(rate('power', 10_000)).toBeCloseTo(10, 0);
  expect(rate('hr', 10_000)).toBe(0);
});

test('resample holds last value', () => {
  series.hr.push(1000, 60);
  series.hr.push(3000, 80);
  const out: (number | null)[] = new Array(3).fill(0);
  resample('hr', 4000, 4000, out); // t = 0, 2000, 4000
  expect(out).toEqual([null, 60, 80]);
});

test('compaction keeps data consistent', () => {
  for (let t = 0; t < 5000; t++) series.power.push(t * 1000, t);
  expect(series.power.valueAt(4_999_000)).toBe(4999);
  expect(series.power.length).toBe(601);
});

test('attach feeds the store', () => {
  let cb: (d: TrainerData) => void = () => {};
  const fake = {
    onData: (f: (d: TrainerData) => void) => {
      cb = f;
      return () => {};
    },
  } as unknown as Trainer;
  attach(fake, null);
  cb({ t: 10, power: 200, cadence: 90, speed: 8 });
  expect(latest.power).toBe(200);
  expect(latest.cadence).toBe(90);
  expect(series.power.length).toBe(1);
});
