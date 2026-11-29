import type { Sample } from '../recording/types';

/** Incrementally built uPlot columns: seconds (moving), 3 s mean power, HR. */
export class ChartData {
  x: number[] = [];
  power: (number | null)[] = [];
  hr: (number | null)[] = [];

  sync(samples: Sample[]): void {
    if (samples.length < this.x.length) {
      this.x = [];
      this.power = [];
      this.hr = [];
    }
    for (let i = this.x.length; i < samples.length; i++) {
      let sum = 0;
      let n = 0;
      for (let j = Math.max(0, i - 2); j <= i; j++) {
        const p = samples[j]!.power;
        if (p !== undefined) {
          sum += p;
          n++;
        }
      }
      this.x.push(i);
      this.power.push(n ? sum / n : null);
      this.hr.push(samples[i]!.hr ?? null);
    }
  }

  /** Columns for uPlot; `recentS` keeps only the last N seconds. */
  columns(recentS?: number): [number[], (number | null)[], (number | null)[]] {
    const from = recentS ? Math.max(0, this.x.length - recentS) : 0;
    return [this.x.slice(from), this.power.slice(from), this.hr.slice(from)];
  }
}
