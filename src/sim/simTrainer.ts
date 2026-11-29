import type {
  ConnState,
  SimParams,
  Trainer,
  TrainerCapabilities,
  TrainerData,
} from '../core/types';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export class SimTrainer implements Trainer {
  readonly kind = 'sim' as const;
  readonly name = 'Simulated trainer';
  readonly capabilities: TrainerCapabilities = {
    erg: true,
    sim: true,
    resistance: true,
    powerRange: { min: 0, max: 2000, step: 1 },
  };

  private _state: ConnState = 'disconnected';
  private dataCbs = new Set<(d: TrainerData) => void>();
  private stateCbs = new Set<(s: ConnState) => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private pending: ReturnType<typeof setTimeout> | null = null;
  private _rateHz = 4;
  private target = 150;
  private power = 0;
  private cadence = 90;
  private last = 0;

  get state(): ConnState {
    return this._state;
  }
  get rateHz(): number {
    return this._rateHz;
  }
  get targetPower(): number {
    return this.target;
  }

  setRate(hz: number): void {
    this._rateHz = clamp(Math.round(hz), 1, 50);
    if (this.timer) this.startTimer();
  }

  /** Simulated connect (500 ms). */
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

  async setTargetPower(watts: number): Promise<void> {
    this.target = clamp(watts, 0, 2000);
  }
  async setSimulation(p: SimParams): Promise<void> {
    this.target = clamp(150 + p.grade * 20, 0, 2000);
  }
  async setResistance(pct: number): Promise<void> {
    this.target = clamp(pct, 0, 100) * 3;
  }

  async disconnect(): Promise<void> {
    this.stopTimer();
    if (this.pending) clearTimeout(this.pending);
    this.pending = null;
    this.setState('disconnected');
  }

  onData(cb: (d: TrainerData) => void): () => void {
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
    this.power += (this.target - this.power) * (1 - Math.exp(-dt / 2000));
    this.cadence = clamp(this.cadence + (Math.random() - 0.5) * 1.5, 85, 95);
    const power = Math.max(0, this.power * (1 + (Math.random() * 2 - 1) * 0.03));
    const speed = 8.5 * Math.cbrt(power / 200);
    const d: TrainerData = {
      t: now,
      power: Math.round(power),
      cadence: Math.round(this.cadence),
      speed,
    };
    this.dataCbs.forEach((cb) => cb(d));
  }
}
