import { describe, expect, it } from 'vitest';
import { LiveMetrics, summarize } from './metrics';
import type { Sample } from './types';

const mk = (n: number, f: (i: number) => number): Sample[] =>
  Array.from({ length: n }, (_, i) => ({
    ts: i * 1000,
    power: f(i),
    cadence: 90,
    hr: 140,
    speed: 9,
    distance: i * 9,
    grade: 0,
  }));

describe('LiveMetrics', () => {
  it('constant 200 W for 600 s: avg = NP = 200, kJ = 120', () => {
    const m = new LiveMetrics();
    for (const s of mk(600, () => 200)) m.add(s);
    const r = m.snapshot(250);
    expect(r.avgPower).toBeCloseTo(200);
    expect(r.np).toBeCloseTo(200);
    expect(r.kj).toBeCloseTo(120);
    expect(r.intensityFactor).toBeCloseTo(0.8);
    expect(r.tss).toBeCloseTo(((600 * 200 * 0.8) / (250 * 3600)) * 100);
    expect(r.avgHr).toBe(140);
    expect(r.avgCadence).toBe(90);
  });
  it('NP undefined before 30 s', () => {
    const m = new LiveMetrics();
    for (const s of mk(29, () => 200)) m.add(s);
    expect(m.snapshot(250).np).toBeUndefined();
  });
  it('alternating 100/300 W 30 s blocks: NP > avg', () => {
    const m = new LiveMetrics();
    for (const s of mk(600, (i) => (Math.floor(i / 30) % 2 ? 300 : 100))) m.add(s);
    const r = m.snapshot(250);
    expect(r.avgPower).toBeCloseTo(200);
    expect(r.np!).toBeGreaterThan(r.avgPower! + 5);
  });
  it('summarize: elapsed, zero cadence excluded', () => {
    const samples = mk(10, () => 100);
    samples[0]!.cadence = 0;
    const s = summarize(samples, 250);
    expect(s.movingS).toBe(10);
    expect(s.elapsedS).toBe(10);
    expect(s.avgCadence).toBe(90);
    expect(s.ftp).toBe(250);
  });
});
