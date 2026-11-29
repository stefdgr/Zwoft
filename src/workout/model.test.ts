import { describe, expect, it } from 'vitest';
import { estimateTss, flatten, totalDuration, type Workout } from './model';

const w = (blocks: Workout['blocks']): Workout => ({ id: 'x', name: 'x', source: 'user', blocks });

describe('flatten', () => {
  it('expands intervals and computes starts', () => {
    const steps = flatten(
      w([
        { type: 'ramp', duration: 300, from: 0.5, to: 0.75 },
        {
          type: 'intervals',
          repeat: 2,
          on: { duration: 60, power: 1.1 },
          off: { duration: 30, power: 0.5 },
        },
        { type: 'ramp', duration: 120, from: 0.6, to: 0.4 },
      ]),
    );
    expect(steps.map((s) => [s.start, s.duration, s.kind])).toEqual([
      [0, 300, 'warmup'],
      [300, 60, 'work'],
      [360, 30, 'rest'],
      [390, 60, 'work'],
      [450, 30, 'rest'],
      [480, 120, 'cooldown'],
    ]);
  });
  it('classifies steady by intensity and free blocks', () => {
    const k = flatten(
      w([
        { type: 'steady', duration: 10, power: 0.88 },
        { type: 'steady', duration: 10, power: 0.7 },
        { type: 'free', duration: 10 },
      ]),
    ).map((s) => [s.kind, s.free]);
    expect(k).toEqual([
      ['work', false],
      ['steady', false],
      ['free', true],
    ]);
  });
  it('totalDuration sums blocks', () => {
    expect(
      totalDuration(
        w([
          { type: 'steady', duration: 100, power: 1 },
          {
            type: 'intervals',
            repeat: 3,
            on: { duration: 10, power: 1 },
            off: { duration: 5, power: 0.5 },
          },
        ]),
      ),
    ).toBe(145);
  });
});

describe('estimateTss', () => {
  it('one hour at FTP is ~100 TSS', () => {
    expect(estimateTss(w([{ type: 'steady', duration: 3600, power: 1 }]))).toBe(100);
  });
  it('half intensity is a quarter of the load per hour', () => {
    expect(estimateTss(w([{ type: 'steady', duration: 3600, power: 0.5 }]))).toBe(25);
  });
  it('absolute watts are scaled by ftp', () => {
    const a: Workout = {
      ...w([{ type: 'steady', duration: 3600, power: 200 }]),
      absoluteWatts: true,
    };
    expect(estimateTss(a, 200)).toBe(100);
  });
});
