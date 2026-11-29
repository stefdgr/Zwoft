import { getSettings } from '../core/settings';
import { encodeActivity } from '../export/fit';
import { getRide, getSamples, getWorkout, listRides, setStrava } from '../recording/store';
import type { RideMeta, StravaState } from '../recording/types';
import { stravaFetch } from './api';
import { getAuthState, loadAuthState, subscribeAuth } from './auth';
import { isStravaConfigured } from './config';
import { AuthError, HttpError, NetworkError } from './errors';

export const BACKOFF_MS = [30_000, 120_000, 300_000, 900_000, 3_600_000];
const QUARTER = 15 * 60_000;
const POLL_MAX_MS = 120_000;
const TICK_MS = 60_000;

export interface UploaderOpts {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  pollMs?: number;
}

const listeners = new Set<() => void>();
export function subscribeUploads(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
const emit = () => listeners.forEach((cb) => cb());

const OPEN: StravaState['status'][] = ['pending', 'uploading', 'processing'];
const isOpen = (r: RideMeta) => r.strava !== undefined && OPEN.includes(r.strava.status);
const isDue = (r: RideMeta, now: number) =>
  !r.strava?.nextAttemptAt || r.strava.nextAttemptAt <= now;

async function put(id: string, s: StravaState): Promise<StravaState> {
  await setStrava(id, s);
  emit();
  return s;
}

/** Mark a finished ride for upload (Save with auto-upload, or the manual button / Retry). */
export async function queueUpload(id: string, opts?: UploaderOpts): Promise<void> {
  const ride = await getRide(id);
  if (!ride || ride.status !== 'finished' || ride.strava?.status === 'done') return;
  if (!ride.strava || ride.strava.status === 'error')
    await put(id, { status: 'pending', attempts: 0 });
  void processQueue(opts);
}

/** Queue a freshly saved ride if auto-upload is on. */
export async function queueAfterSave(id: string): Promise<void> {
  if (getSettings().autoUpload) await queueUpload(id);
}

const DUPLICATE = /duplicate of (?:activity )?(\d+)/i;

interface UploadReply {
  id?: number;
  activity_id?: number | null;
  error?: string | null;
  status?: string;
}

async function readReply(res: Response): Promise<UploadReply> {
  const body = (await res.json().catch(() => ({}))) as UploadReply & { message?: string };
  if (!res.ok && !body.error) body.error = body.message ?? `HTTP ${res.status}`;
  return body;
}

function failFromStatus(res: Response, reply: UploadReply): never {
  throw new HttpError(res.status, reply.error ?? `HTTP ${res.status}`);
}

async function uploadOne(ride: RideMeta, opts: Required<UploaderOpts>): Promise<StravaState> {
  let st: StravaState = ride.strava ?? { status: 'pending', attempts: 0 };
  const id = ride.id;

  if (st.uploadId === undefined) {
    const samples = await getSamples(id);
    const workout = ride.workoutId ? await getWorkout(ride.workoutId) : undefined;
    const fit = encodeActivity(ride, samples, { ftp: ride.summary?.ftp ?? getSettings().ftp });
    const form = new FormData();
    form.append(
      'file',
      new Blob([fit as BlobPart], { type: 'application/octet-stream' }),
      `zwoft-${id}.fit`,
    );
    form.append('data_type', 'fit');
    form.append('name', ride.name);
    form.append('description', `${workout?.name ?? 'Free ride'}\nRecorded with Zwoft`);
    form.append('trainer', '1');
    form.append('external_id', `zwoft-${id}`);
    st = await put(id, { ...st, status: 'uploading', error: undefined });
    const res = await stravaFetch('/api/uploads', { method: 'POST', body: form });
    const reply = await readReply(res);
    if (!res.ok) {
      const dup = DUPLICATE.exec(reply.error ?? '');
      if (dup) return { status: 'done', activityId: Number(dup[1]), attempts: st.attempts };
      failFromStatus(res, reply);
    }
    if (reply.id === undefined) throw new HttpError(502, 'Strava returned no upload id');
    st = await put(id, { ...st, status: 'processing', uploadId: reply.id });
    const done = interpret(reply, st);
    if (done) return done;
  }

  // Poll until Strava has processed the file.
  const started = opts.now();
  while (opts.now() - started < POLL_MAX_MS) {
    await opts.sleep(opts.pollMs);
    const res = await stravaFetch(`/api/uploads/${st.uploadId}`);
    const reply = await readReply(res);
    if (!res.ok) failFromStatus(res, reply);
    const done = interpret(reply, st);
    if (done) return done;
  }
  // Still processing: look again on the next tick.
  return { ...st, status: 'processing', nextAttemptAt: opts.now() + TICK_MS };
}

/** Final state if the reply is conclusive, otherwise undefined (keep polling). */
function interpret(reply: UploadReply, st: StravaState): StravaState | undefined {
  if (reply.activity_id)
    return {
      status: 'done',
      uploadId: st.uploadId,
      activityId: reply.activity_id,
      attempts: st.attempts,
    };
  if (reply.error) {
    const dup = DUPLICATE.exec(reply.error);
    if (dup)
      return {
        status: 'done',
        uploadId: st.uploadId,
        activityId: Number(dup[1]),
        attempts: st.attempts,
      };
    return { status: 'error', uploadId: st.uploadId, error: reply.error, attempts: st.attempts };
  }
  return undefined;
}

async function handleFailure(id: string, st: StravaState, e: unknown, now: number): Promise<void> {
  const base = { ...st, status: 'pending' as const };
  if (e instanceof AuthError) {
    // Not an attempt: wait for the user to reconnect.
    await put(id, { ...base, error: 'Reconnect Strava', nextAttemptAt: undefined });
  } else if (e instanceof HttpError && e.status === 429) {
    await put(id, {
      ...base,
      error: 'Strava rate limit — retrying later',
      attempts: st.attempts + 1,
      nextAttemptAt: Math.ceil((now + 1) / QUARTER) * QUARTER,
    });
  } else if (e instanceof NetworkError || (e instanceof HttpError && e.status >= 500)) {
    await put(id, {
      ...base,
      error: e.message,
      attempts: st.attempts + 1,
      nextAttemptAt: now + (BACKOFF_MS[Math.min(st.attempts, BACKOFF_MS.length - 1)] as number),
    });
  } else {
    const msg = e instanceof Error ? e.message : 'Upload failed';
    await put(id, {
      ...st,
      status: 'error',
      error: msg,
      attempts: st.attempts + 1,
      nextAttemptAt: undefined,
    });
  }
}

let running: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Upload due rides one at a time. Does nothing when Strava is unconfigured or not connected. */
export function processQueue(o: UploaderOpts = {}): Promise<void> {
  if (running) return running;
  if (!isStravaConfigured()) return Promise.resolve();
  if (!getAuthState().connected) return Promise.resolve();
  const opts: Required<UploaderOpts> = {
    now: o.now ?? Date.now,
    sleep: o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
    pollMs: o.pollMs ?? 2000,
  };
  clearTimeout(timer);
  running = run(o, opts).finally(() => {
    running = null;
  });
  return running;
}

async function run(o: UploaderOpts, opts: Required<UploaderOpts>): Promise<void> {
  {
    for (;;) {
      const rides = (await listRides('finished')).filter(isOpen);
      const next = rides.find((r) => isDue(r, opts.now()));
      if (!next) {
        // Schedule a re-check only while there is something waiting.
        if (rides.length && getAuthState().connected && o.now === undefined)
          timer = setTimeout(() => void processQueue(), TICK_MS);
        return;
      }
      try {
        const final = await uploadOne(next, opts);
        await put(next.id, final);
      } catch (e) {
        const cur = (await getRide(next.id))?.strava ??
          next.strava ?? { status: 'pending' as const, attempts: 0 };
        await handleFailure(next.id, cur, e, opts.now());
        if (e instanceof AuthError) {
          await loadAuthState();
          return; // wait for the user to reconnect
        }
      }
    }
  }
}

let started = false;
/** Start the queue: process now, when back online and when (re)connected. No-op when unconfigured. */
export function startUploader(): void {
  if (started || !isStravaConfigured()) return;
  started = true;
  window.addEventListener('online', () => void processQueue());
  let wasConnected = false;
  subscribeAuth(() => {
    const c = getAuthState().connected;
    if (c && !wasConnected) void processQueue();
    wasConnected = c;
  });
  void loadAuthState().then(() => processQueue());
}
