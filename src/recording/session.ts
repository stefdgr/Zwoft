import { getTrainer } from '../core/devices';
import { VirtualBike } from '../core/physics';
import { getSettings, type Settings } from '../core/settings';
import { avg, latest, type Metric } from '../core/telemetry';
import type { Trainer } from '../core/types';
import { FreeRideController, type ControlOutput, type RideController } from './controller';
import { LiveMetrics, summarize, type LiveSnapshot } from './metrics';
import * as realStore from './store';
import { CHUNK_SIZE, type RideStore } from './store';
import type { RideMeta, Sample } from './types';
import { acquireWakeLock, releaseWakeLock } from './wakeLock';

export type SessionState = 'idle' | 'running' | 'paused' | 'finished';
export type SessionEvent = 'state' | 'tick';
export type StartOptions =
  | { mode: 'free' }
  | {
      mode: 'workout';
      workout: { id: string; name: string };
      controller: RideController;
    };

export interface Inputs {
  power?: number;
  cadence?: number;
  hr?: number;
}

export interface SessionDeps {
  store: RideStore;
  inputs: () => Inputs;
  getTrainer: () => Trainer | null;
  settings: () => Settings;
  wakeLock: { acquire: () => void; release: () => void };
}

const STALE_MS = 3000;
const FLUSH_EVERY = 10;
const AUTO_PAUSE_S = 5;

/** Mean of notifications in the last 1 s, else the last value if fresher than 3 s, else undefined. */
export function telemetryInputs(): Inputs {
  const now = performance.now();
  const pick = (m: Metric, v: number | null, t: number): number | undefined => {
    const a = avg(m, 1000, now);
    if (a !== null) return Math.round(a);
    return v !== null && now - t <= STALE_MS ? Math.round(v) : undefined;
  };
  return {
    power: pick('power', latest.power, latest.tPower),
    cadence: pick('cadence', latest.cadence, latest.tCadence),
    hr: pick('hr', latest.hr, latest.tHr),
  };
}

export class RideSession {
  readonly free = new FreeRideController();
  readonly bike: VirtualBike;
  samples: Sample[] = [];
  live: LiveSnapshot;
  state: SessionState = 'idle';
  autoPaused = false;
  rideId: string | null = null;
  startedAt = 0;
  name = 'Zwoft — Free ride';

  private metrics = new LiveMetrics();
  private controller: RideController = this.free;
  private mode: StartOptions['mode'] = 'free';
  private listeners = new Set<(e: SessionEvent) => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private anchor = 0;
  private ticks = 0;
  private idleTicks = 0;
  private flushed = 0;
  private flushChain: Promise<void> = Promise.resolve();
  private lastCmd = '';
  private offController: (() => void) | null = null;

  constructor(private readonly deps: SessionDeps) {
    this.bike = new VirtualBike(() => deps.settings());
    this.live = this.metrics.snapshot(deps.settings().ftp);
  }

  subscribe(cb: (e: SessionEvent) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  private emit(e: SessionEvent): void {
    this.listeners.forEach((cb) => cb(e));
  }

  /** The active controller (free ride, or a workout engine). */
  get activeController(): RideController {
    return this.controller;
  }

  get movingS(): number {
    return this.samples.length;
  }

  /** Begin a new ride from idle/finished. */
  start(opts: StartOptions = { mode: 'free' }): void {
    if (this.state === 'running' || this.state === 'paused') return;
    this.reset();
    this.mode = opts.mode;
    this.startedAt = Date.now();
    this.rideId = crypto.randomUUID();
    this.name = opts.mode === 'workout' ? opts.workout.name : 'Zwoft — Free ride';
    if (opts.mode === 'free') this.free.reset();
    else this.controller = opts.controller;
    const meta: RideMeta = {
      id: this.rideId,
      startedAt: this.startedAt,
      status: 'active',
      name: this.name,
      workoutId: opts.mode === 'workout' ? opts.workout.id : undefined,
    };
    void this.deps.store.createRide(meta).catch(() => undefined);
    this.begin();
  }

  pause(): void {
    if (this.state !== 'running') return;
    this.stopTimer();
    this.state = 'paused';
    this.autoPaused = false;
    this.flush();
    this.emit('state');
  }

  resume(): void {
    if (this.state !== 'paused') return;
    this.begin();
  }

  /** Stop the ride and persist it as finished. Resolves with the ride id. */
  async finish(): Promise<string | null> {
    if (this.state !== 'running' && this.state !== 'paused') return null;
    this.stopTimer();
    this.offController?.();
    this.offController = null;
    this.state = 'finished';
    this.autoPaused = false;
    this.deps.wakeLock.release();
    this.emit('state');
    const id = this.rideId;
    if (!id) return null;
    await this.flush();
    await this.deps.store.finishRide(id, summarize(this.samples, this.deps.settings().ftp));
    return id;
  }

  /** Back to idle (after a finished ride has been handed to the summary screen). */
  reset(): void {
    this.stopTimer();
    this.offController?.();
    this.offController = null;
    this.samples = [];
    this.metrics = new LiveMetrics();
    this.live = this.metrics.snapshot(this.deps.settings().ftp);
    this.bike.reset();
    this.state = 'idle';
    this.autoPaused = false;
    this.rideId = null;
    this.flushed = 0;
    this.idleTicks = 0;
    this.lastCmd = '';
    this.controller = this.free;
    this.emit('state');
  }

  /** Crash recovery: reload an active ride into the paused state. */
  async restore(id: string): Promise<boolean> {
    if (this.state !== 'idle' && this.state !== 'finished') return false;
    const ride = await this.deps.store.getRide(id);
    if (!ride) return false;
    const samples = await this.deps.store.getSamples(id);
    this.reset();
    this.rideId = id;
    this.startedAt = ride.startedAt;
    this.name = ride.name;
    this.mode = ride.workoutId ? 'workout' : 'free';
    this.samples = samples;
    for (const s of samples) this.metrics.add(s);
    this.live = this.metrics.snapshot(this.deps.settings().ftp);
    const last = samples[samples.length - 1];
    if (last) this.bike.reset(last.speed, last.distance);
    this.flushed = samples.length;
    this.state = 'paused';
    this.emit('state');
    this.emit('tick');
    return true;
  }

  /** Flush the in-memory tail to the store (serialised). */
  flush(): Promise<void> {
    const id = this.rideId;
    if (!id || this.samples.length === this.flushed) return this.flushChain;
    const count = this.samples.length;
    const firstChunk = Math.floor(this.flushed / CHUNK_SIZE);
    const lastChunk = Math.floor((count - 1) / CHUNK_SIZE);
    const snapshot = this.samples.slice(firstChunk * CHUNK_SIZE, count);
    this.flushed = count;
    this.flushChain = this.flushChain
      .then(async () => {
        for (let c = firstChunk; c <= lastChunk; c++) {
          const from = (c - firstChunk) * CHUNK_SIZE;
          await this.deps.store.putChunk(id, c, snapshot.slice(from, from + CHUNK_SIZE));
        }
      })
      .catch(() => {
        this.flushed = Math.min(this.flushed, firstChunk * CHUNK_SIZE);
      });
    return this.flushChain;
  }

  /** Re-acquire the wake lock (tab became visible again). */
  reacquireWakeLock(): void {
    if (this.state === 'running' || this.state === 'paused') this.deps.wakeLock.acquire();
  }

  // ---- internals ----

  private begin(): void {
    this.state = 'running';
    this.autoPaused = false;
    this.idleTicks = 0;
    this.lastCmd = ''; // resend trainer command after a pause
    this.deps.wakeLock.acquire();
    this.offController?.();
    this.offController = this.controller.subscribe?.(() => this.applyControl()) ?? null;
    this.applyControl();
    this.startTimer();
    this.emit('state');
  }

  private startTimer(): void {
    this.stopTimer();
    this.anchor = Date.now();
    this.ticks = 0;
    this.schedule();
  }
  private stopTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
  /** Schedule against the anchor, so timer lateness never accumulates. */
  private schedule(): void {
    const due = this.anchor + (this.ticks + 1) * 1000;
    this.timer = setTimeout(() => this.tick(), Math.max(0, due - Date.now()));
  }

  private output(): ControlOutput | undefined {
    return this.controller.tick(this.movingS);
  }

  private applyControl(): void {
    const out = this.output();
    const trainer = this.deps.getTrainer();
    if (!out || !trainer || trainer.state !== 'connected') return;
    const st = this.deps.settings();
    const key = out.targetPower !== undefined ? `erg:${out.targetPower}` : `sim:${out.grade ?? 0}`;
    if (key === this.lastCmd) return;
    this.lastCmd = key;
    const run = (p: Promise<void>) => void p.catch(() => (this.lastCmd = ''));
    if (out.targetPower !== undefined) {
      if (trainer.capabilities.erg) run(trainer.setTargetPower(out.targetPower));
    } else if (trainer.capabilities.sim) {
      run(trainer.setSimulation({ grade: out.grade ?? 0, crr: st.crr, cw: 0.5 * 1.225 * st.cda }));
    }
  }

  private tick(): void {
    this.ticks++;
    const st = this.deps.settings();
    const { power, cadence, hr } = this.deps.inputs();

    if (this.state === 'paused') {
      // Watching for auto-resume.
      if (this.autoPaused && (power ?? 0) > 0) this.begin();
      else this.schedule();
      return;
    }

    const out = this.output();
    const grade = out?.grade ?? 0;
    this.applyControl();
    this.bike.step(power ?? 0, grade, 1);
    const sample: Sample = {
      ts: Date.now(),
      power,
      cadence,
      hr,
      speed: this.bike.speed,
      distance: this.bike.distance,
      grade,
      targetPower: out?.targetPower,
      stepIndex: out?.stepIndex,
    };
    this.samples.push(sample);
    this.metrics.add(sample);
    this.live = this.metrics.snapshot(st.ftp);
    if (this.samples.length % FLUSH_EVERY === 0) void this.flush();

    this.idleTicks = (power ?? 0) <= 0 && (cadence ?? 0) <= 0 ? this.idleTicks + 1 : 0;
    if (this.mode === 'free' && st.autoPause && this.idleTicks >= AUTO_PAUSE_S) {
      this.state = 'paused';
      this.autoPaused = true;
      void this.flush();
      this.emit('tick');
      this.emit('state');
    } else {
      this.emit('tick');
    }
    this.schedule();
  }
}

export const session = new RideSession({
  store: realStore,
  inputs: telemetryInputs,
  getTrainer,
  settings: getSettings,
  wakeLock: { acquire: () => void acquireWakeLock(), release: releaseWakeLock },
});

let lifecycleInstalled = false;
/** Flush on hide/pagehide; re-acquire the wake lock when visible again. Idempotent. */
export function installLifecycle(): void {
  if (lifecycleInstalled || typeof document === 'undefined') return;
  lifecycleInstalled = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void session.flush();
    else session.reacquireWakeLock();
  });
  window.addEventListener('pagehide', () => void session.flush());
}
