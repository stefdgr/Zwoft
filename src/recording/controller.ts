export interface ControlOutput {
  targetPower?: number; // W (ERG)
  grade?: number; // %
  stepIndex?: number; // workout step (recorded on samples → FIT laps)
}

/** Drives the ride per tick. M3 workouts implement this; free ride uses FreeRideController. */
export interface RideController {
  tick(elapsedS: number): ControlOutput | undefined;
  /** Optional: fires when the output changed outside a tick (button press). */
  subscribe?(cb: () => void): () => void;
}

export const GRADE_MIN = -10;
export const GRADE_MAX = 20;
export const ERG_MIN = 50;
export const ERG_MAX = 1000;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export class FreeRideController implements RideController {
  mode: 'sim' | 'erg' = 'sim';
  grade = 0;
  target = 150;
  private listeners = new Set<() => void>();

  reset(): void {
    this.mode = 'sim';
    this.grade = 0;
    this.target = 150;
    this.emit();
  }
  setMode(mode: 'sim' | 'erg'): void {
    this.mode = mode;
    this.emit();
  }
  adjustGrade(delta: number): void {
    this.grade = clamp(Math.round((this.grade + delta) * 2) / 2, GRADE_MIN, GRADE_MAX);
    this.emit();
  }
  adjustTarget(delta: number): void {
    this.target = clamp(this.target + delta, ERG_MIN, ERG_MAX);
    this.emit();
  }
  tick(): ControlOutput {
    return { grade: this.grade, targetPower: this.mode === 'erg' ? this.target : undefined };
  }
  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  private emit(): void {
    this.listeners.forEach((cb) => cb());
  }
}
