import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CHUNK_SIZE,
  closeDb,
  createRide,
  deleteWorkout,
  getWorkout,
  listWorkouts,
  putWorkout,
  discardRide,
  finishRide,
  findActiveRide,
  finishStoredRide,
  getAuth,
  putAuth,
  deleteAuth,
  getRide,
  getSamples,
  listRides,
  putChunk,
} from './store';
import type { RideMeta, Sample } from './types';

const sample = (i: number): Sample => ({
  ts: 1000 * i,
  power: 100 + i,
  speed: 5,
  distance: i * 5,
  grade: 0,
});
const meta = (id: string, startedAt: number): RideMeta => ({
  id,
  startedAt,
  status: 'active',
  name: 'Zwoft — Free ride',
});

afterEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
});

describe('store', () => {
  it('round-trips rides and chunked samples in order', async () => {
    await createRide(meta('a', 1));
    await putChunk('a', 1, [sample(3), sample(4)]);
    await putChunk('a', 0, [sample(0), sample(1), sample(2)]);
    await putChunk('b', 0, [sample(9)]);
    expect((await getSamples('a')).map((s) => s.ts)).toEqual([0, 1000, 2000, 3000, 4000]);
    expect(CHUNK_SIZE).toBeGreaterThan(0);
  });
  it('rewriting a chunk replaces it', async () => {
    await putChunk('a', 0, [sample(0)]);
    await putChunk('a', 0, [sample(0), sample(1)]);
    expect(await getSamples('a')).toHaveLength(2);
  });
  it('lists newest first, finish/discard change status, active is found', async () => {
    await createRide(meta('old', 1));
    await createRide(meta('new', 2));
    await createRide(meta('gone', 3));
    expect((await listRides()).map((r) => r.id)).toEqual(['gone', 'new', 'old']);
    expect((await findActiveRide())?.id).toBe('gone');
    await putChunk('gone', 0, [sample(0)]);
    await discardRide('gone');
    expect(await getSamples('gone')).toEqual([]);
    expect((await listRides()).map((r) => r.id)).toEqual(['new', 'old']);
    await putChunk('old', 0, [sample(0), sample(1), sample(2)]);
    await finishStoredRide('old', 250);
    const old = await getRide('old');
    expect(old?.status).toBe('finished');
    expect(old?.summary?.movingS).toBe(3);
    await finishRide('new', { ...old!.summary!, movingS: 1 }, 'Named');
    expect((await getRide('new'))?.name).toBe('Named');
    expect((await listRides('finished')).length).toBe(2);
    expect(await findActiveRide()).toBeUndefined();
  });
});

describe('v1 → v2 upgrade', () => {
  it('keeps existing rides and samples and adds the workouts store', async () => {
    const v1 = await openDB('zwoft', 1, {
      upgrade(d) {
        d.createObjectStore('rides', { keyPath: 'id' });
        d.createObjectStore('samples', { keyPath: ['rideId', 'chunk'] });
      },
    });
    await v1.put('rides', meta('old', 5));
    await v1.put('samples', { rideId: 'old', chunk: 0, samples: [sample(0), sample(1)] });
    v1.close();

    expect((await listRides()).map((r) => r.id)).toEqual(['old']);
    expect(await getSamples('old')).toHaveLength(2);
    expect(await listWorkouts()).toEqual([]);
    const w = { id: 'w1', name: 'W', source: 'user' as const, blocks: [] };
    await putWorkout(w);
    expect(await getWorkout('w1')).toEqual(w);
    await deleteWorkout('w1');
    expect(await listWorkouts()).toEqual([]);
  });
  it('fresh installs get all stores', async () => {
    await putWorkout({ id: 'a', name: 'A', source: 'user', blocks: [] });
    await createRide(meta('r', 1));
    expect(await listWorkouts()).toHaveLength(1);
    expect(await listRides()).toHaveLength(1);
  });
});

describe('v2 → v3 upgrade', () => {
  it('keeps rides, samples and workouts and adds the auth store', async () => {
    const v2 = await openDB('zwoft', 2, {
      upgrade(d) {
        d.createObjectStore('rides', { keyPath: 'id' });
        d.createObjectStore('samples', { keyPath: ['rideId', 'chunk'] });
        d.createObjectStore('workouts', { keyPath: 'id' });
      },
    });
    await v2.put('rides', meta('old', 5));
    await v2.put('samples', { rideId: 'old', chunk: 0, samples: [sample(0)] });
    await v2.put('workouts', { id: 'w', name: 'W', source: 'user', blocks: [] });
    v2.close();

    expect((await listRides()).map((r) => r.id)).toEqual(['old']);
    expect(await getSamples('old')).toHaveLength(1);
    expect((await listWorkouts()).map((w) => w.id)).toEqual(['w']);
    expect(await getAuth()).toBeUndefined();
    await putAuth({ access_token: 'a', refresh_token: 'r', expires_at: 1 });
    expect((await getAuth())?.refresh_token).toBe('r');
    await deleteAuth();
    expect(await getAuth()).toBeUndefined();
  });
});
