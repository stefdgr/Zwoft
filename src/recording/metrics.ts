import type { RideSummary, Sample } from './types';

export interface LiveSnapshot {
  movingS: number;
  distanceM: number;
  avgSpeed: number;
  maxSpeed: number;
  avgPower?: number;
  maxPower?: number;
  np?: number;
  intensityFactor?: number;
  tss?: number;
  kj: number;
  avgHr?: number;
  maxHr?: number;
  avgCadence?: number;
  maxCadence?: number;
}

const NP_WINDOW = 30;

/** Incremental ride metrics, O(1) per sample. */
export class LiveMetrics {
  private n = 0;
  private powerSeen = false;
  private sumP = 0;
  private maxP = 0;
  private win: number[] = [];
  private winSum = 0;
  private sum4 = 0;
  private cnt4 = 0;
  private hrN = 0;
  private hrSum = 0;
  private hrMax = 0;
  private cadN = 0;
  private cadSum = 0;
  private cadMax = 0;
  private sumSpeed = 0;
  private maxSpeed = 0;
  private distance = 0;

  add(s: Sample): void {
    this.n++;
    const p = s.power ?? 0; // missing power counts as 0 W
    if (s.power !== undefined) this.powerSeen = true;
    this.sumP += p;
    this.maxP = Math.max(this.maxP, p);
    this.win.push(p);
    this.winSum += p;
    if (this.win.length > NP_WINDOW) this.winSum -= this.win.shift()!;
    if (this.win.length === NP_WINDOW) {
      this.sum4 += (this.winSum / NP_WINDOW) ** 4;
      this.cnt4++;
    }
    if (s.hr !== undefined && s.hr > 0) {
      this.hrN++;
      this.hrSum += s.hr;
      this.hrMax = Math.max(this.hrMax, s.hr);
    }
    if (s.cadence !== undefined && s.cadence > 0) {
      this.cadN++;
      this.cadSum += s.cadence;
      this.cadMax = Math.max(this.cadMax, s.cadence);
    }
    this.sumSpeed += s.speed;
    this.maxSpeed = Math.max(this.maxSpeed, s.speed);
    this.distance = s.distance;
  }

  snapshot(ftp: number): LiveSnapshot {
    const np = this.cnt4 ? (this.sum4 / this.cnt4) ** 0.25 : undefined;
    const intensityFactor = np !== undefined && ftp > 0 ? np / ftp : undefined;
    const tss =
      np !== undefined && intensityFactor !== undefined
        ? ((this.n * np * intensityFactor) / (ftp * 3600)) * 100
        : undefined;
    return {
      movingS: this.n,
      distanceM: this.distance,
      avgSpeed: this.n ? this.sumSpeed / this.n : 0,
      maxSpeed: this.maxSpeed,
      avgPower: this.powerSeen ? this.sumP / this.n : undefined,
      maxPower: this.powerSeen ? this.maxP : undefined,
      np,
      intensityFactor,
      tss,
      kj: this.sumP / 1000,
      avgHr: this.hrN ? this.hrSum / this.hrN : undefined,
      maxHr: this.hrN ? this.hrMax : undefined,
      avgCadence: this.cadN ? this.cadSum / this.cadN : undefined,
      maxCadence: this.cadN ? this.cadMax : undefined,
    };
  }
}

/** Build the persisted summary from a full sample list. */
export function summarize(samples: Sample[], ftp: number): RideSummary {
  const m = new LiveMetrics();
  for (const s of samples) m.add(s);
  const snap = m.snapshot(ftp);
  const first = samples[0];
  const last = samples[samples.length - 1];
  return {
    elapsedS: first && last ? Math.round((last.ts - first.ts) / 1000) + 1 : 0,
    movingS: snap.movingS,
    distanceM: snap.distanceM,
    avgSpeed: snap.avgSpeed,
    maxSpeed: snap.maxSpeed,
    avgPower: snap.avgPower,
    maxPower: snap.maxPower,
    np: snap.np,
    intensityFactor: snap.intensityFactor,
    tss: snap.tss,
    kj: snap.kj,
    avgHr: snap.avgHr,
    maxHr: snap.maxHr,
    avgCadence: snap.avgCadence,
    maxCadence: snap.maxCadence,
    ftp,
  };
}
