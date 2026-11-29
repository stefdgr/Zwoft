import { describe, expect, it, vi } from 'vitest';
import { WorkoutEngine } from './engine';
import type { Workout } from './model';

const wo: Workout = {
  id: 'w',
  name: 'W',
  source: 'user',
  blocks: [
    { type: 'ramp', duration: 100, from: 0.5, to: 0.7 },
    {
      type: 'intervals',
      repeat: 2,
      on: { duration: 60, power: 1.2 },
      off: { duration: 30, power: 0.5 },
    },
    { type: 'free', duration: 20 },
  ],
  messages: [{ at: 10, text: 'hi' }],
};
// steps: 0 ramp[0,100) 1 on[100,160) 2 off[160,190) 3 on[190,250) 4 off[250,280) 5 free[280,300)

const make = (o = {}) => new WorkoutEngine(wo, { ftp: 200, ...o });

describe('tick', () => {
  it('interpolates ramps and scales by ftp', () => {
    const e = make();
    expect(e.tick(0)).toEqual({ targetPower: 100, stepIndex: 0 });
    expect(e.tick(50)).toEqual({ targetPower: 120, stepIndex: 0 });
    expect(e.tick(100)).toEqual({ targetPower: 240, stepIndex: 1 });
  });
  it('free steps give grade 0, done gives grade 0 with no step', () => {
    const e = make();
    expect(e.tick(285)).toEqual({ grade: 0, stepIndex: 5 });
    expect(e.tick(300)).toEqual({ grade: 0, stepIndex: undefined });
    expect(e.status(400).done).toBe(true);
  });
  it('absolute watts ignore ftp', () => {
    const e = new WorkoutEngine(
      { ...wo, absoluteWatts: true, blocks: [{ type: 'steady', duration: 10, power: 180 }] },
      { ftp: 300 },
    );
    expect(e.tick(1).targetPower).toBe(180);
  });
  it('applies intensity (clamped, 0.01 steps)', () => {
    const e = make({ intensity: 1.1 });
    expect(e.tick(100).targetPower).toBe(264);
    e.setIntensity(3);
    expect(e.intensity).toBe(1.5);
    e.setIntensity(0.1);
    expect(e.intensity).toBe(0.5);
    e.setIntensity(1);
    e.adjustIntensity(0.05);
    expect(e.intensity).toBe(1.05);
  });
});

describe('skip/back', () => {
  it('skip jumps to the next step start while ride time stays continuous', () => {
    const e = make();
    e.tick(30);
    e.skip(30);
    expect(e.status(30).stepIndex).toBe(1);
    expect(e.status(30).stepElapsed).toBe(0);
    expect(e.status(40).stepElapsed).toBe(10);
    expect(e.tick(30).targetPower).toBe(240);
  });
  it('back restarts the current step', () => {
    const e = make();
    e.skip(0);
    e.back(25);
    expect(e.status(25).stepIndex).toBe(1);
    expect(e.status(25).stepElapsed).toBe(0);
    e.back(30);
    expect(e.status(30).stepElapsed).toBe(0);
  });
  it('skipping the last step finishes; back from done restarts the last step', () => {
    const e = make();
    for (let i = 0; i < 6; i++) e.skip(i);
    expect(e.status(6).done).toBe(true);
    e.back(7);
    expect(e.status(7)).toMatchObject({ stepIndex: 5, done: false, stepElapsed: 0 });
  });
  it('notifies subscribers', () => {
    const e = make();
    const cb = vi.fn();
    e.subscribe(cb);
    e.skip(0);
    e.setIntensity(1.2);
    expect(cb).toHaveBeenCalledTimes(2);
  });
});

describe('status', () => {
  it('reports remaining, next and messages (10 s window)', () => {
    const e = make();
    const s = e.status(15);
    expect(s.stepIndex).toBe(0);
    expect(s.stepRemaining).toBe(85);
    expect(s.totalRemaining).toBe(285);
    expect(s.next?.start).toBe(100);
    expect(s.message).toBe('hi');
  });
  it('message disappears after 10 s', () => {
    const e = make();
    expect(e.status(19).message).toBe('hi');
    expect(e.status(20).message).toBeUndefined();
  });
});

describe('beeps', () => {
  it('fires 880 at 3/2/1 s before a change and 1320 on it, once each', () => {
    const e = make();
    const f: number[] = [];
    e.onBeep((x) => f.push(x));
    for (let t = 90; t <= 100; t++) {
      e.tick(t);
      e.tick(t); // repeated calls in the same second must not double-beep
    }
    expect(f).toEqual([880, 880, 880, 1320]);
  });
});
