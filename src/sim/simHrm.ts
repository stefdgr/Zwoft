import { latest } from '../core/telemetry';
import type { ConnState, HeartRateData, HeartRateSource } from '../core/types';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export class SimHrm implements HeartRateSource {
  readonly kind = 'sim' as const;
  readonly name = 'Simulated HRM';

  private _state: ConnState = 'disconnected';
  private dataCbs = new Set<(d: HeartRateData) => void>();
  private stateCbs = new Set<(s: ConnState) => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private pending: ReturnType<typeof setTimeout> | null = null;
  private _rateHz = 1;
  private hr = 65;
  private last = 0;

  /** getPower defaults to the latest trainer power in the telemetry store. */
  constructor(private readonly getPower: () => number = () => latest.power ?? 0) {}

  get state(): ConnState {
    return this._state;
  }
  get rateHz(): number {
    return this._rateHz;
  }

  setRate(hz: number): void {
    this._rateHz = clamp(Math.round(hz), 1, 50);
    if (this.timer) this.startTimer();
  }

  connect(): Promise<void> {
    this.setState('connecting');
    return new Promise((resolve) => {
      this.pending = setTimeout(() => {
        this.pending = null;
        this.setState('connected');
        this.startTimer();
        resolve();
      }, 500);
    });
  }

  simulateDrop(): void {
    if (this._state !== 'connected') return;
    this.stopTimer();
    this.setState('reconnecting');
    this.pending = setTimeout(() => {
      this.pending = null;
      this.setState('connected');
      this.startTimer();
    }, 3000);
  }

  async disconnect(): Promise<void> {
    this.stopTimer();
    if (this.pending) clearTimeout(this.pending);
    this.pending = null;
    this.setState('disconnected');
  }

  onData(cb: (d: HeartRateData) => void): () => void {
    this.dataCbs.add(cb);
    return () => this.dataCbs.delete(cb);
  }
  onState(cb: (s: ConnState) => void): () => void {
    this.stateCbs.add(cb);
    return () => this.stateCbs.delete(cb);
  }

  private setState(s: ConnState): void {
    if (s === this._state) return;
    this._state = s;
    this.stateCbs.forEach((cb) => cb(s));
  }

  private startTimer(): void {
    this.stopTimer();
    this.last = performance.now();
    this.timer = setInterval(() => this.tick(), 1000 / this._rateHz);
  }
  private stopTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private tick(): void {
    const now = performance.now();
    const dt = Math.max(1, now - this.last);
    this.last = now;
    const target = 60 + this.getPower() * 0.4;
    this.hr += (target - this.hr) * (1 - Math.exp(-dt / 30000));
    const hr = Math.round(this.hr + (Math.random() * 2 - 1));
    const d: HeartRateData = { t: now, hr };
    this.dataCbs.forEach((cb) => cb(d));
  }
}
