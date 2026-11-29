import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeDb, createRide, getAuth, getRide, putAuth, putChunk } from '../recording/store';
import type { RideMeta, Sample } from '../recording/types';
import { stravaFetch } from './api';
import { getAccessToken, getAuthState, loadAuthState } from './auth';
import { AuthError } from './errors';
import { processQueue, queueUpload } from './uploader';

const W = 'https://worker.test';
const NOW = Date.UTC(2026, 0, 1, 10, 7, 0);
const nowS = NOW / 1000;

type Handler = (url: string, init: RequestInit, n: number) => Response | Promise<Response>;
let calls: { path: string; init: RequestInit }[];
function mockFetch(h: Handler) {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = url.replace(W, '');
      calls.push({ path, init });
      return h(path, init, calls.length);
    }),
  );
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const count = (p: string) => calls.filter((c) => c.path === p).length;
const bearer = (c: { init: RequestInit }) =>
  (c.init.headers as Record<string, string>).Authorization;

async function connected(expiresInS = 3600) {
  await putAuth({
    access_token: 'A1',
    refresh_token: 'R1',
    expires_at: nowS + expiresInS,
    athlete: { id: 1, firstname: 'Ann' },
  });
  await loadAuthState();
}

const opts = { now: () => NOW, sleep: async () => {}, pollMs: 0 };

async function finishedRide(id = 'r1'): Promise<void> {
  const meta: RideMeta = {
    id,
    startedAt: NOW - 100_000,
    status: 'finished',
    name: 'Zwoft — Free ride',
    summary: { elapsedS: 3, movingS: 3, distanceM: 15, avgSpeed: 5, maxSpeed: 5, kj: 1, ftp: 250 },
  };
  await createRide(meta);
  const samples: Sample[] = [0, 1, 2].map((i) => ({
    ts: NOW - 100_000 + i * 1000,
    power: 200,
    speed: 5,
    distance: i * 5,
    grade: 0,
  }));
  await putChunk(id, 0, samples);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  vi.stubEnv('VITE_STRAVA_CLIENT_ID', '123');
  vi.stubEnv('VITE_AUTH_WORKER_URL', W + '/');
});
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
  await loadAuthState();
});

describe('tokens', () => {
  it('returns the stored token while fresh, with no network', async () => {
    mockFetch(() => json({}));
    await connected();
    expect(await getAccessToken(NOW)).toBe('A1');
    expect(calls).toHaveLength(0);
  });

  it('refreshes near expiry and persists the rotated refresh token', async () => {
    mockFetch(() => json({ access_token: 'A2', refresh_token: 'R2', expires_at: nowS + 21600 }));
    await connected(60);
    expect(await getAccessToken(NOW)).toBe('A2');
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({ refresh_token: 'R1' });
    const a = await getAuth();
    expect(a).toMatchObject({
      access_token: 'A2',
      refresh_token: 'R2',
      athlete: { firstname: 'Ann' },
    });
  });

  it('runs a single refresh for concurrent callers', async () => {
    mockFetch(async () => {
      await new Promise((r) => setTimeout(r, 10));
      return json({ access_token: 'A2', refresh_token: 'R2', expires_at: nowS + 21600 });
    });
    await connected(0);
    const tokens = await Promise.all([
      getAccessToken(NOW),
      getAccessToken(NOW),
      getAccessToken(NOW),
    ]);
    expect(tokens).toEqual(['A2', 'A2', 'A2']);
    expect(count('/refresh')).toBe(1);
  });

  it('flags reconnect when the refresh token is rejected', async () => {
    mockFetch(() => json({ error: 'bad' }, 400));
    await connected(0);
    await expect(getAccessToken(NOW)).rejects.toBeInstanceOf(AuthError);
    expect(getAuthState()).toMatchObject({ connected: false, reconnect: true });
  });

  it('401 from the API: refresh once and retry', async () => {
    mockFetch((path) => {
      if (path === '/refresh')
        return json({ access_token: 'A2', refresh_token: 'R2', expires_at: nowS + 21600 });
      return bearer(calls.at(-1)!) === 'Bearer A2' ? json({ ok: 1 }) : json({}, 401);
    });
    await connected();
    const res = await stravaFetch('/api/athlete');
    expect(res.status).toBe(200);
    expect(calls.map((c) => c.path)).toEqual(['/api/athlete', '/refresh', '/api/athlete']);
    expect((await getAuth())?.refresh_token).toBe('R2');
  });
});

describe('upload queue', () => {
  it('uploads, polls and ends on done', async () => {
    let polls = 0;
    mockFetch((path) => {
      if (path === '/api/uploads')
        return json({ id: 77, status: 'Your activity is still being processed.' }, 201);
      polls++;
      return polls < 2
        ? json({ id: 77, activity_id: null, error: null })
        : json({ id: 77, activity_id: 999, error: null });
    });
    await connected();
    await finishedRide();
    await queueUpload('r1', opts);
    await processQueue(opts);
    const r = await getRide('r1');
    expect(r?.strava).toMatchObject({ status: 'done', activityId: 999, uploadId: 77 });
    const form = calls[0]!.init.body as FormData;
    expect(form.get('data_type')).toBe('fit');
    expect(form.get('external_id')).toBe('zwoft-r1');
    expect(form.get('trainer')).toBe('1');
    expect((form.get('file') as File).name).toBe('zwoft-r1.fit');
    expect(bearer(calls[0]!)).toBe('Bearer A1');
    expect(JSON.stringify(calls.map((c) => c.path))).not.toContain('A1');
  });

  it('treats a duplicate error as done with that activity', async () => {
    mockFetch((path) =>
      path === '/api/uploads'
        ? json({ id: 5, error: null }, 201)
        : json({ id: 5, activity_id: null, error: 'zwoft-r1.fit duplicate of activity 4242' }),
    );
    await connected();
    await finishedRide();
    await queueUpload('r1', opts);
    await processQueue(opts);
    expect((await getRide('r1'))?.strava).toMatchObject({ status: 'done', activityId: 4242 });
  });

  it('a processing error from Strava becomes error, and Retry re-queues', async () => {
    mockFetch((path) =>
      path === '/api/uploads' ? json({ id: 5 }, 201) : json({ id: 5, error: 'Bad file' }),
    );
    await connected();
    await finishedRide();
    await queueUpload('r1', opts);
    await processQueue(opts);
    expect((await getRide('r1'))?.strava).toMatchObject({ status: 'error', error: 'Bad file' });
    mockFetch(() => json({}, 500));
    await queueUpload('r1', opts);
    await processQueue(opts);
    expect((await getRide('r1'))?.strava?.status).toBe('pending');
  });

  it('5xx backs off 30 s, then 2 min, without hammering', async () => {
    mockFetch(() => json({ message: 'boom' }, 503));
    await connected();
    await finishedRide();
    await queueUpload('r1', opts);
    await processQueue(opts);
    let s = (await getRide('r1'))?.strava;
    expect(s).toMatchObject({ status: 'pending', attempts: 1, nextAttemptAt: NOW + 30_000 });
    await processQueue(opts); // not due yet
    expect(count('/api/uploads')).toBe(1);
    const later = { ...opts, now: () => NOW + 31_000 };
    await processQueue(later);
    s = (await getRide('r1'))?.strava;
    expect(s).toMatchObject({ attempts: 2, nextAttemptAt: NOW + 31_000 + 120_000 });
  });

  it('network failure backs off too', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await connected();
    await finishedRide();
    await queueUpload('r1', opts);
    await processQueue(opts);
    expect((await getRide('r1'))?.strava).toMatchObject({
      status: 'pending',
      nextAttemptAt: NOW + 30_000,
    });
  });

  it('429 waits for the next quarter hour', async () => {
    mockFetch(() => json({ message: 'Rate Limit Exceeded' }, 429));
    await connected();
    await finishedRide();
    await queueUpload('r1', opts);
    await processQueue(opts);
    expect((await getRide('r1'))?.strava?.nextAttemptAt).toBe(Date.UTC(2026, 0, 1, 10, 15, 0));
  });

  it('does nothing when unconfigured', async () => {
    vi.stubEnv('VITE_STRAVA_CLIENT_ID', '');
    mockFetch(() => json({}));
    await connected();
    await finishedRide();
    await queueUpload('r1', opts);
    await processQueue(opts);
    expect(calls).toHaveLength(0);
    expect((await getRide('r1'))?.strava?.status).toBe('pending');
  });

  it('needs a reconnect when the refresh is rejected, without counting an attempt', async () => {
    mockFetch(() => json({ error: 'x' }, 400));
    await connected(0);
    await finishedRide();
    await queueUpload('r1', opts);
    await processQueue(opts);
    expect((await getRide('r1'))?.strava).toMatchObject({
      status: 'pending',
      error: 'Reconnect Strava',
      attempts: 0,
    });
    expect(getAuthState().reconnect).toBe(true);
  });
});
