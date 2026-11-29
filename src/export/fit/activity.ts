import type { RideMeta, Sample } from '../../recording/types';
import { FitWriter, fitTime, type FieldDef } from './writer';

export interface EncodeOpts {
  ftp?: number;
  tzOffsetMin?: number;
}

const f = (num: number, type: FieldDef['type']): FieldDef => ({ num, type });

const FILE_ID = [f(0, 'enum'), f(1, 'uint16'), f(2, 'uint16'), f(3, 'uint32z'), f(4, 'uint32')];
const EVENT = [f(253, 'uint32'), f(0, 'enum'), f(1, 'enum')];
const RECORD = [
  f(253, 'uint32'), f(3, 'uint8'), f(4, 'uint8'), f(5, 'uint32'), f(6, 'uint16'), f(7, 'uint16'),
];
const LAP = [
  f(253, 'uint32'), f(0, 'enum'), f(1, 'enum'), f(2, 'uint32'), f(7, 'uint32'), f(8, 'uint32'),
  f(9, 'uint32'), f(11, 'uint16'), f(13, 'uint16'), f(14, 'uint16'), f(15, 'uint8'), f(16, 'uint8'),
  f(17, 'uint8'), f(19, 'uint16'), f(20, 'uint16'), f(25, 'enum'), f(39, 'enum'), f(254, 'uint16'),
];
const SESSION = [
  f(253, 'uint32'), f(0, 'enum'), f(1, 'enum'), f(2, 'uint32'), f(5, 'enum'), f(6, 'enum'),
  f(7, 'uint32'), f(8, 'uint32'), f(9, 'uint32'), f(11, 'uint16'), f(14, 'uint16'), f(15, 'uint16'),
  f(16, 'uint8'), f(17, 'uint8'), f(18, 'uint8'), f(20, 'uint16'), f(21, 'uint16'), f(25, 'uint16'),
  f(26, 'uint16'), f(34, 'uint16'), f(35, 'uint16'), f(36, 'uint16'), f(45, 'uint16'), f(254, 'uint16'),
];
const ACTIVITY = [
  f(253, 'uint32'), f(0, 'uint32'), f(1, 'uint16'), f(2, 'enum'), f(3, 'enum'), f(4, 'enum'), f(5, 'uint32'),
];

interface Agg {
  startTs: number;
  elapsedS: number;
  timerS: number;
  distanceM: number;
  kj: number;
  avgSpeed: number;
  maxSpeed: number;
  avgHr?: number;
  maxHr?: number;
  avgCadence?: number;
  avgPower?: number;
  maxPower?: number;
}

function aggregate(seg: Sample[], baseDistance: number): Agg {
  const first = seg[0] as Sample;
  const last = seg[seg.length - 1] as Sample;
  let pSum = 0, pN = 0, pMax = 0, hSum = 0, hN = 0, hMax = 0, cSum = 0, cN = 0, sMax = 0;
  for (const s of seg) {
    if (s.power !== undefined) { pSum += s.power; pN++; pMax = Math.max(pMax, s.power); }
    if (s.hr !== undefined && s.hr > 0) { hSum += s.hr; hN++; hMax = Math.max(hMax, s.hr); }
    if (s.cadence !== undefined && s.cadence > 0) { cSum += s.cadence; cN++; }
    sMax = Math.max(sMax, s.speed);
  }
  const timerS = seg.length;
  const distanceM = Math.max(0, last.distance - baseDistance);
  return {
    startTs: first.ts,
    elapsedS: (last.ts - first.ts) / 1000 + 1,
    timerS,
    distanceM,
    kj: pSum / 1000,
    avgSpeed: distanceM / timerS,
    maxSpeed: sMax,
    avgHr: hN ? hSum / hN : undefined,
    maxHr: hN ? hMax : undefined,
    avgCadence: cN ? cSum / cN : undefined,
    avgPower: pN ? pSum / pN : undefined,
    maxPower: pN ? pMax : undefined,
  };
}

/** Normalized power: 30 s rolling mean of power, 4th-power mean, 4th root. */
function normalizedPower(samples: Sample[]): number | undefined {
  const p: number[] = samples.map((s) => s.power ?? 0);
  if (!samples.some((s) => s.power !== undefined)) return undefined;
  if (p.length < 30) return p.reduce((a, b) => a + b, 0) / p.length;
  let win = 0, sum4 = 0, n = 0;
  for (let i = 0; i < p.length; i++) {
    win += p[i] as number;
    if (i >= 30) win -= p[i - 30] as number;
    if (i >= 29) { sum4 += (win / 30) ** 4; n++; }
  }
  return (sum4 / n) ** 0.25;
}

export function encodeActivity(ride: RideMeta, samples: Sample[], opts: EncodeOpts = {}): Uint8Array {
  const w = new FitWriter();
  const tz = opts.tzOffsetMin ?? -new Date().getTimezoneOffset();
  const t = (ms: number) => fitTime(ms);
  const firstS = samples[0];
  const lastS = samples[samples.length - 1];
  const created = firstS ? firstS.ts : ride.startedAt;

  w.message(0, 0, FILE_ID, [4, 255, 1, 1, t(created)]);

  if (!firstS || !lastS) {
    const ts = t(ride.startedAt);
    w.message(1, 34, ACTIVITY, [ts, 0, 1, 0, 26, 1, ts + tz * 60]);
    return w.finish();
  }

  // Split into laps (stepIndex changes), emitting records/events in time order.
  const lapSegs: Sample[][] = [];
  let cur: Sample[] = [];
  w.message(1, 21, EVENT, [t(firstS.ts), 0, 0]);
  samples.forEach((s, i) => {
    const prev = samples[i - 1];
    if (prev) {
      if (s.ts - prev.ts > 1500) {
        w.message(1, 21, EVENT, [t(prev.ts), 0, 4]);
        w.message(1, 21, EVENT, [t(s.ts), 0, 0]);
      }
      if (s.stepIndex !== prev.stepIndex) {
        lapSegs.push(cur);
        cur = [];
      }
    }
    cur.push(s);
    w.message(2, 20, RECORD, [t(s.ts), s.hr, s.cadence, s.distance * 100, s.speed * 1000, s.power]);
  });
  lapSegs.push(cur);

  // Laps are written after all records of the file's ride body to keep this single-pass simple;
  // FIT permits laps anywhere before session.
  const aggs: Agg[] = [];
  let base = 0; // sample distance is cumulative from ride start
  lapSegs.forEach((seg, i) => {
    const a = aggregate(seg, base);
    base = (seg[seg.length - 1] as Sample).distance;
    aggs.push(a);
    w.message(3, 19, LAP, [
      t((seg[seg.length - 1] as Sample).ts), 9, 1, t(a.startTs), a.elapsedS * 1000, a.timerS * 1000,
      a.distanceM * 100, a.kj, a.avgSpeed * 1000, a.maxSpeed * 1000, a.avgHr, a.maxHr,
      a.avgCadence, a.avgPower, a.maxPower, 2, 58, i,
    ]);
  });

  const lastTs = lastS.ts;
  w.message(1, 21, EVENT, [t(lastTs), 0, 4]);

  const total = aggregate(samples, 0);
  const sum = ride.summary;
  const ftp = opts.ftp ?? sum?.ftp;
  let np = sum?.np;
  let tss = sum?.tss;
  let ifac = sum?.intensityFactor;
  if (np === undefined) np = normalizedPower(samples);
  if (np !== undefined && ftp) {
    ifac ??= np / ftp;
    tss ??= (total.timerS * np * ifac) / (ftp * 3600) * 100;
  }
  w.message(4, 18, SESSION, [
    t(lastTs), 8, 1, t(total.startTs), 2, 58, total.elapsedS * 1000, total.timerS * 1000,
    total.distanceM * 100, total.kj, total.avgSpeed * 1000, total.maxSpeed * 1000, total.avgHr,
    total.maxHr, total.avgCadence, total.avgPower, total.maxPower, 0, lapSegs.length, np,
    tss === undefined ? undefined : tss * 10, ifac === undefined ? undefined : ifac * 1000, ftp, 0,
  ]);

  const ts = t(lastTs);
  w.message(5, 34, ACTIVITY, [ts, total.timerS * 1000, 1, 0, 26, 1, ts + tz * 60]);
  return w.finish();
}
