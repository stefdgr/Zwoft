import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../core/settings';
import { RideSession, type Inputs } from './session';
import { WorkoutEngine } from '../workout/engine';
import type { RideStore } from './store';
import type { RideMeta, Sample } from './types';

function makeStore() {
  const rides = new Map<string, RideMeta>();
  const chunks = new Map<string, Sample[]>();
  const store: RideStore = {
    createRide: async (m) => void rides.set(m.id, m),
    putChunk: async (id, c, s) => void chunks.set(`${id}:${c}`, s),
    finishRide: async (id, summary) => {
      rides.set(id, { ...rides.get(id)!, status: 'finished', summary });
    },
    getRide: async (id) => rides.get(id),
    getSamples: async (id) =>
      [...chunks.entries()]
        .filter(([k]) => k.startsWith(id + ':'))
        .sort((a, b) => Number(a[0].split(':')[1]) - Number(b[0].split(':')[1]))
        .flatMap(([, v]) => v),
  };
  return { store, rides, chunks };
}

let inputs: Inputs;
let env: ReturnType<typeof makeStore>;
let s: RideSession;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_700_000_000_000);
  inputs = { power: 200, cadence: 90, hr: 140 };
  env = makeStore();
  s = new RideSession({
    store: env.store,
    inputs: () => inputs,
    getTrainer: () => null,
    settings: () => DEFAULT_SETTINGS,
    wakeLock: { acquire: () => undefined, release: () => undefined },
  });
});
afterEach(() => vi.useRealTimers());

describe('RideSession', () => {
  it('records one sample per second while running', () => {
    s.start();
    expect(s.state).toBe('running');
    vi.advanceTimersByTime(10_000);
    expect(s.samples).toHaveLength(10);
    expect(s.samples[0]).toMatchObject({ power: 200, cadence: 90, hr: 140, grade: 0 });
    expect(s.samples[9]!.distance).toBeGreaterThan(s.samples[0]!.distance);
    expect(s.live.movingS).toBe(10);
  });

  it('ticks are anchored to the start time (no accumulated drift)', () => {
    s.start();
    vi.advanceTimersByTime(60_000);
    expect(s.samples).toHaveLength(60);
    expect(s.samples[59]!.ts - s.samples[0]!.ts).toBe(59_000);
  });

  it('does not record while paused; resume continues', () => {
    s.start();
    vi.advanceTimersByTime(3000);
    s.pause();
    vi.advanceTimersByTime(5000);
    expect(s.samples).toHaveLength(3);
    s.resume();
    vi.advanceTimersByTime(2000);
    expect(s.samples).toHaveLength(5);
    expect(s.samples[3]!.ts - s.samples[2]!.ts).toBeGreaterThan(1500); // gap marks the pause
  });

  it('auto-pauses after 5 s of no power/cadence and resumes on power', () => {
    s.start();
    vi.advanceTimersByTime(3000);
    inputs = { power: 0, cadence: 0 };
    vi.advanceTimersByTime(5000);
    expect(s.state).toBe('paused');
    expect(s.autoPaused).toBe(true);
    const n = s.samples.length;
    vi.advanceTimersByTime(4000);
    expect(s.samples).toHaveLength(n);
    inputs = { power: 150, cadence: 80 };
    vi.advanceTimersByTime(1000);
    expect(s.state).toBe('running');
    vi.advanceTimersByTime(2000);
    expect(s.samples.length).toBeGreaterThan(n);
  });

  it('flushes every 10 s and finish persists a summary', async () => {
    s.start();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(env.chunks.get(`${s.rideId}:0`)).toHaveLength(10);
    await vi.advanceTimersByTimeAsync(3000);
    const id = await s.finish();
    expect(s.state).toBe('finished');
    expect(env.chunks.get(`${id}:0`)).toHaveLength(13);
    expect(env.rides.get(id!)?.status).toBe('finished');
    expect(env.rides.get(id!)?.summary?.movingS).toBe(13);
  });

  it('restores an active ride as paused with metrics', async () => {
    s.start();
    vi.advanceTimersByTime(12_000);
    await s.flush();
    const id = s.rideId!;
    const s2 = new RideSession({
      store: env.store,
      inputs: () => inputs,
      getTrainer: () => null,
      settings: () => DEFAULT_SETTINGS,
      wakeLock: { acquire: () => undefined, release: () => undefined },
    });
    expect(await s2.restore(id)).toBe(true);
    expect(s2.state).toBe('paused');
    expect(s2.samples).toHaveLength(12);
    expect(s2.live.avgPower).toBeCloseTo(200);
    expect(s2.bike.distance).toBeCloseTo(s.bike.distance);
  });

  it('workout mode records stepIndex/targetPower, names the ride and keeps the workout id', () => {
    const engine = new WorkoutEngine(
      {
        id: 'wk',
        name: 'Two Steps',
        source: 'user',
        blocks: [
          { type: 'steady', duration: 3, power: 0.5 },
          { type: 'steady', duration: 3, power: 1 },
        ],
      },
      { ftp: 200 },
    );
    s.start({ mode: 'workout', workout: { id: 'wk', name: 'Two Steps' }, controller: engine });
    expect(s.name).toBe('Two Steps');
    expect(env.rides.get(s.rideId!)?.workoutId).toBe('wk');
    vi.advanceTimersByTime(6_000);
    expect(s.samples.map((x) => [x.stepIndex, x.targetPower])).toEqual([
      [0, 100],
      [0, 100],
      [0, 100],
      [1, 200],
      [1, 200],
      [1, 200],
    ]);
    // pausing holds workout time; skipping keeps ride time continuous
    engine.skip(s.movingS);
    vi.advanceTimersByTime(1_000);
    expect(s.samples.at(-1)).toMatchObject({ stepIndex: undefined });
  });
});
