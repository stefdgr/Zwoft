import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { summarize } from './metrics';
import type { Workout } from '../workout/model';
import type { RideMeta, RideSummary, Sample, StravaState } from './types';

export const CHUNK_SIZE = 600;
export const DB_VERSION = 3;

/** Strava tokens (single record under key `strava`). */
export interface AuthRecord {
  access_token: string;
  refresh_token: string;
  expires_at: number; // epoch seconds
  athlete?: { id: number; firstname?: string };
  /** Set when the refresh token was rejected: the user must connect again. */
  reconnect?: boolean;
}

interface SampleChunk {
  rideId: string;
  chunk: number;
  samples: Sample[];
}

interface ZwoftDB extends DBSchema {
  rides: { key: string; value: RideMeta };
  samples: { key: [string, number]; value: SampleChunk };
  workouts: { key: string; value: Workout };
  auth: { key: string; value: AuthRecord };
}

/** The persistence surface the ride session needs (swappable in tests). */
export interface RideStore {
  createRide(meta: RideMeta): Promise<void>;
  putChunk(rideId: string, chunk: number, samples: Sample[]): Promise<void>;
  finishRide(id: string, summary: RideSummary, name?: string): Promise<void>;
  getRide(id: string): Promise<RideMeta | undefined>;
  getSamples(id: string): Promise<Sample[]>;
}

let dbPromise: Promise<IDBPDatabase<ZwoftDB>> | null = null;

function db(): Promise<IDBPDatabase<ZwoftDB>> {
  dbPromise ??= openDB<ZwoftDB>('zwoft', DB_VERSION, {
    upgrade(d, oldVersion) {
      // Each step only adds stores, so existing data survives every upgrade path.
      if (oldVersion < 1) {
        d.createObjectStore('rides', { keyPath: 'id' });
        d.createObjectStore('samples', { keyPath: ['rideId', 'chunk'] });
      }
      if (oldVersion < 2) d.createObjectStore('workouts', { keyPath: 'id' });
      if (oldVersion < 3) d.createObjectStore('auth');
    },
  });
  return dbPromise;
}

/** Test helper: close and forget the connection. */
export async function closeDb(): Promise<void> {
  if (dbPromise) (await dbPromise).close();
  dbPromise = null;
}

export async function createRide(meta: RideMeta): Promise<void> {
  await (await db()).put('rides', meta);
}

export async function putChunk(rideId: string, chunk: number, samples: Sample[]): Promise<void> {
  await (await db()).put('samples', { rideId, chunk, samples });
}

/** Rides newest first. Discarded rides are always excluded. */
export async function listRides(status?: RideMeta['status']): Promise<RideMeta[]> {
  const all = await (await db()).getAll('rides');
  return all
    .filter((r) => r.status !== 'discarded' && (!status || r.status === status))
    .sort((a, b) => b.startedAt - a.startedAt);
}

export async function getRide(id: string): Promise<RideMeta | undefined> {
  return (await db()).get('rides', id);
}

export async function getSamples(id: string): Promise<Sample[]> {
  const chunks = await (await db()).getAll('samples', IDBKeyRange.bound([id, 0], [id, Infinity]));
  chunks.sort((a, b) => a.chunk - b.chunk);
  return chunks.flatMap((c) => c.samples);
}

async function update(id: string, patch: Partial<RideMeta>): Promise<void> {
  const d = await db();
  const ride = await d.get('rides', id);
  if (ride) await d.put('rides', { ...ride, ...patch });
}

export const finishRide = (id: string, summary: RideSummary, name?: string): Promise<void> =>
  update(id, { status: 'finished', summary, ...(name !== undefined ? { name } : {}) });

/** Replace (or clear, with undefined) a ride's Strava upload state. */
export async function setStrava(id: string, strava: StravaState | undefined): Promise<void> {
  const d = await db();
  const ride = await d.get('rides', id);
  if (!ride) return;
  const next = { ...ride };
  if (strava) next.strava = strava;
  else delete next.strava;
  await d.put('rides', next);
}

export const renameRide = (id: string, name: string): Promise<void> => update(id, { name });

export async function discardRide(id: string): Promise<void> {
  const d = await db();
  const ride = await d.get('rides', id);
  if (ride) await d.put('rides', { ...ride, status: 'discarded' });
  await d.delete('samples', IDBKeyRange.bound([id, 0], [id, Infinity]));
}

/** The most recent ride left in `active` status (crash recovery). */
export async function findActiveRide(): Promise<RideMeta | undefined> {
  return (await listRides('active'))[0];
}

/** Finish a stored ride that is not loaded in the session (recovery → "Finish & save"). */
export async function finishStoredRide(id: string, ftp: number): Promise<void> {
  await finishRide(id, summarize(await getSamples(id), ftp));
}

// ---- workouts (v2) ----

export async function putWorkout(w: Workout): Promise<void> {
  await (await db()).put('workouts', w);
}

export async function listWorkouts(): Promise<Workout[]> {
  return (await db()).getAll('workouts');
}

export async function getWorkout(id: string): Promise<Workout | undefined> {
  return (await db()).get('workouts', id);
}

export async function deleteWorkout(id: string): Promise<void> {
  await (await db()).delete('workouts', id);
}

// ---- Strava tokens (v3) ----

export async function getAuth(): Promise<AuthRecord | undefined> {
  return (await db()).get('auth', 'strava');
}

export async function putAuth(a: AuthRecord): Promise<void> {
  await (await db()).put('auth', a, 'strava');
}

export async function deleteAuth(): Promise<void> {
  await (await db()).delete('auth', 'strava');
}
