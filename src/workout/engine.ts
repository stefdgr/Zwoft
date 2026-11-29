import type { ControlOutput, RideController } from '../recording/controller';
import { flatten, totalDuration, type Step, type Workout } from './model';

export interface EngineOptions {
  ftp: number;
  intensity?: number;
}

export interface EngineStatus {
  stepIndex: number; // steps.length when done
  step: Step; // the last step once done
  stepElapsed: number;
  stepRemaining: number;
  next?: Step;
  totalRemaining: number;
  done: boolean;
  message?: string;
}

export const INTENSITY_MIN = 0.5;
export const INTENSITY_MAX = 1.5;
const MESSAGE_WINDOW_S = 10;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Beep pitch: 880 Hz at 3/2/1 s before a step change, 1320 Hz on the change. */
export type BeepListener = (freq: number) => void;

export class WorkoutEngine implements RideController {
  readonly steps: Step[];
  readonly total: number;
  private ftp: number;
  private _intensity: number;
  /** workout time = ride time + offset (skip/back move this, ride time stays continuous). */
  private offset = 0;
  private lastElapsed = 0;
  private listeners = new Set<() => void>();
  private beepListeners = new Set<BeepListener>();
  private lastIdx = -1;
  private lastBeepKey = '';

  constructor(
    readonly workout: Workout,
    opts: EngineOptions,
  ) {
    this.steps = flatten(workout);
    this.total = totalDuration(workout);
    this.ftp = opts.ftp;
    this._intensity = clamp(
      Math.round((opts.intensity ?? 1) * 100) / 100,
      INTENSITY_MIN,
      INTENSITY_MAX,
    );
  }

  get intensity(): number {
    return this._intensity;
  }

  private time(elapsedS: number): number {
    return Math.max(0, elapsedS + this.offset);
  }

  private indexAt(wt: number): number {
    if (wt >= this.total) return this.steps.length;
    for (let i = this.steps.length - 1; i >= 0; i--) if (wt >= this.steps[i]!.start) return i;
    return 0;
  }

  /** Power for a value of the workout (fraction of FTP, or watts if absolute), with intensity. */
  stepWatts(v: number): number {
    return Math.round(v * (this.workout.absoluteWatts ? 1 : this.ftp) * this._intensity);
  }

  tick(elapsedS: number): ControlOutput {
    this.lastElapsed = elapsedS;
    const wt = this.time(elapsedS);
    this.beep(wt, this.indexAt(wt));
    return this.peek(elapsedS);
  }

  /** Same output as tick() without side effects (for display). */
  peek(elapsedS: number): ControlOutput {
    const wt = this.time(elapsedS);
    const idx = this.indexAt(wt);
    const step = this.steps[idx];
    if (!step || step.free) return { grade: 0, stepIndex: step ? idx : undefined };
    const progress = step.duration > 0 ? clamp((wt - step.start) / step.duration, 0, 1) : 0;
    return { targetPower: this.stepWatts(lerp(step.from, step.to, progress)), stepIndex: idx };
  }

  status(elapsedS: number): EngineStatus {
    const wt = this.time(elapsedS);
    const idx = this.indexAt(wt);
    const done = idx >= this.steps.length;
    const step = this.steps[done ? this.steps.length - 1 : idx]!;
    const msg = this.workout.messages
      ?.filter((m) => m.at <= wt && wt - m.at < MESSAGE_WINDOW_S)
      .at(-1);
    return {
      stepIndex: idx,
      step,
      stepElapsed: done ? step.duration : wt - step.start,
      stepRemaining: done ? 0 : step.start + step.duration - wt,
      next: done ? undefined : this.steps[idx + 1],
      totalRemaining: Math.max(0, this.total - wt),
      done,
      message: msg?.text,
    };
  }

  /** Jump to the start of the next step (finishes the workout from the last one). */
  skip(elapsedS = this.lastElapsed): void {
    const idx = this.indexAt(this.time(elapsedS));
    const target = idx + 1 >= this.steps.length ? this.total : this.steps[idx + 1]!.start;
    this.offset = target - elapsedS;
    this.changed();
  }

  /** Restart the current step (or the last one once done). */
  back(elapsedS = this.lastElapsed): void {
    const idx = Math.min(this.indexAt(this.time(elapsedS)), this.steps.length - 1);
    this.offset = (this.steps[idx]?.start ?? 0) - elapsedS;
    this.changed();
  }

  setIntensity(x: number): void {
    this._intensity = clamp(Math.round(x * 100) / 100, INTENSITY_MIN, INTENSITY_MAX);
    this.changed();
  }
  adjustIntensity(delta: number): void {
    this.setIntensity(this._intensity + delta);
  }
  setFtp(ftp: number): void {
    this.ftp = ftp;
    this.changed();
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  onBeep(cb: BeepListener): () => void {
    this.beepListeners.add(cb);
    return () => this.beepListeners.delete(cb);
  }

  private changed(): void {
    this.listeners.forEach((cb) => cb());
  }

  private beep(wt: number, idx: number): void {
    if (this.beepListeners.size === 0) {
      this.lastIdx = idx;
      return;
    }
    let freq = 0;
    let key = '';
    if (this.lastIdx >= 0 && idx !== this.lastIdx) {
      freq = 1320;
      key = `c${idx}`;
    } else if (idx < this.steps.length) {
      const s = this.steps[idx]!;
      const rem = Math.ceil(s.start + s.duration - wt - 1e-6);
      if (rem >= 1 && rem <= 3 && s.duration > 3) {
        freq = 880;
        key = `${idx}:${rem}`;
      }
    }
    this.lastIdx = idx;
    if (!freq || key === this.lastBeepKey) return;
    this.lastBeepKey = key;
    this.beepListeners.forEach((cb) => cb(freq));
  }
}
