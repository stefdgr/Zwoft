import type { HeartRateSource, Trainer } from './types';

export type Metric = 'power' | 'cadence' | 'hr';

export const BUFFER_MS = 10 * 60 * 1000;
const RATE_WINDOW_MS = 5000;

/** Time-ordered {t, v} buffer stored as two parallel arrays with a moving head. */
export class Series {
  private ts: number[] = [];
  private vs: number[] = [];
  private head = 0;

  constructor(private readonly keepMs = BUFFER_MS) {}

  get length(): number {
    return this.ts.length - this.head;
  }

  push(t: number, v: number): void {
    this.ts.push(t);
    this.vs.push(v);
    const cutoff = t - this.keepMs;
    while (this.head < this.ts.length && this.ts[this.head]! < cutoff) this.head++;
    if (this.head > 2048 && this.head * 2 > this.ts.length) {
      this.ts.splice(0, this.head);
      this.vs.splice(0, this.head);
      this.head = 0;
    }
  }

  clear(): void {
    this.ts = [];
    this.vs = [];
    this.head = 0;
  }

  /** First valid index (>= head) whose t > time, or ts.length. */
  private upperBound(time: number): number {
    let lo = this.head;
    let hi = this.ts.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.ts[mid]! <= time) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** Last value with t <= time, or null. */
  valueAt(time: number): number | null {
    const i = this.upperBound(time) - 1;
    return i >= this.head ? this.vs[i]! : null;
  }

  /** Mean of samples with from < t <= to, or null if none. */
  mean(from: number, to: number): number | null {
    const end = this.upperBound(to);
    let sum = 0;
    let n = 0;
    for (let i = end - 1; i >= this.head && this.ts[i]! > from; i--) {
      sum += this.vs[i]!;
      n++;
    }
    return n ? sum / n : null;
  }

  /** Count of samples with from < t <= to. */
  count(from: number, to: number): number {
    const end = this.upperBound(to);
    let n = 0;
    for (let i = end - 1; i >= this.head && this.ts[i]! > from; i--) n++;
    return n;
  }

  firstT(): number | null {
    return this.length ? this.ts[this.head]! : null;
  }
}

export interface Latest {
  power: number | null;
  cadence: number | null;
  hr: number | null;
  speed: number | null;
  tPower: number;
  tCadence: number;
  tHr: number;
  tSpeed: number;
}

/** Mutable latest values. Read from rAF loops; never put into React state. */
export const latest: Latest = {
  power: null,
  cadence: null,
  hr: null,
  speed: null,
  tPower: 0,
  tCadence: 0,
  tHr: 0,
  tSpeed: 0,
};

export const series: Record<Metric, Series> = {
  power: new Series(),
  cadence: new Series(),
  hr: new Series(),
};

const updateListeners = new Set<() => void>();

export function onUpdate(cb: () => void): () => void {
  updateListeners.add(cb);
  return () => updateListeners.delete(cb);
}

function notify(): void {
  updateListeners.forEach((cb) => cb());
}

/** Mean of a metric over the last windowMs (relative to `now`). null if no samples. */
export function avg(metric: Metric, windowMs: number, now = performance.now()): number | null {
  return series[metric].mean(now - windowMs, now);
}

/** Updates per second over the last 5 s. */
export function rate(metric: Metric, now = performance.now()): number {
  const s = series[metric];
  const first = s.firstT();
  if (first === null) return 0;
  const span = Math.min(RATE_WINDOW_MS, Math.max(1000, now - first));
  return s.count(now - RATE_WINDOW_MS, now) / (span / 1000);
}

/** Fill `out` with n values sampled (last-value-held) at times now-windowMs .. now. */
export function resample(
  metric: Metric,
  now: number,
  windowMs: number,
  out: (number | null)[],
): void {
  const n = out.length;
  const s = series[metric];
  for (let i = 0; i < n; i++) {
    out[i] = s.valueAt(now - windowMs + (windowMs * i) / (n - 1));
  }
}

export function reset(): void {
  for (const m of ['power', 'cadence', 'hr'] as const) series[m].clear();
  latest.power = latest.cadence = latest.hr = latest.speed = null;
  latest.tPower = latest.tCadence = latest.tHr = latest.tSpeed = 0;
}

let detach: (() => void) | null = null;

/** Subscribe the store to the given sources (replaces any previous subscription). */
export function attach(trainer: Trainer | null, hrm: HeartRateSource | null): void {
  detach?.();
  const offs: (() => void)[] = [];
  if (trainer) {
    offs.push(
      trainer.onData((d) => {
        if (d.power !== undefined) {
          latest.power = d.power;
          latest.tPower = d.t;
          series.power.push(d.t, d.power);
        }
        if (d.cadence !== undefined) {
          latest.cadence = d.cadence;
          latest.tCadence = d.t;
          series.cadence.push(d.t, d.cadence);
        }
        if (d.speed !== undefined) {
          latest.speed = d.speed;
          latest.tSpeed = d.t;
        }
        notify();
      }),
    );
  }
  if (hrm) {
    offs.push(
      hrm.onData((d) => {
        latest.hr = d.hr;
        latest.tHr = d.t;
        series.hr.push(d.t, d.hr);
        notify();
      }),
    );
  }
  detach = () => offs.forEach((f) => f());
}
