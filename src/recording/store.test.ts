import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CHUNK_SIZE,
  closeDb,
  createRide,
  discardRide,
  finishRide,
  findActiveRide,
  finishStoredRide,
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
