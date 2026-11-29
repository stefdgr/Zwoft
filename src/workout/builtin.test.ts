import { describe, expect, it } from 'vitest';
import { BUILTIN_WORKOUTS } from './builtin';
import { flatten, totalDuration } from './model';

describe('builtin workouts', () => {
  it('has 8 unique workouts with sane durations', () => {
    expect(BUILTIN_WORKOUTS).toHaveLength(8);
    expect(new Set(BUILTIN_WORKOUTS.map((w) => w.id)).size).toBe(8);
    const d = Object.fromEntries(BUILTIN_WORKOUTS.map((w) => [w.name, totalDuration(w)]));
    expect(d['Endurance 60']).toBe(3600);
    expect(d['Sweet Spot 3×10']).toBe(600 + 3 * 900 + 300);
    expect(d['VO2max 5×3']).toBe(600 + 5 * 360 + 300);
    expect(d['Recovery 30']).toBe(1800);
  });
  it('VO2max 5×3 flattens to warmup + 10 steps + cooldown', () => {
    const steps = flatten(BUILTIN_WORKOUTS.find((w) => w.name === 'VO2max 5×3')!);
    expect(steps).toHaveLength(12);
    expect(steps[1]).toMatchObject({ start: 600, from: 1.18, kind: 'work' });
  });
  it('ramp test climbs 0.40 → 1.96 in 1-minute steps', () => {
    const w = BUILTIN_WORKOUTS.find((x) => x.name === 'Ramp Test')!;
    const steps = flatten(w);
    expect(steps[0]).toMatchObject({ duration: 300, from: 0.4 });
    expect(steps[1]).toMatchObject({ duration: 60, from: 0.4 });
    expect(steps[2]!.from).toBeCloseTo(0.46);
    expect(steps.at(-1)!.from).toBeCloseTo(1.96);
  });
});
