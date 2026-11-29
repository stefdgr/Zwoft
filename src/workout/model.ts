export type Block =
  | { type: 'steady'; duration: number; power: number; cadence?: number; label?: string }
  | { type: 'ramp'; duration: number; from: number; to: number; cadence?: number; label?: string }
  | {
      type: 'intervals';
      repeat: number;
      on: { duration: number; power: number; cadence?: number };
      off: { duration: number; power: number; cadence?: number };
      label?: string;
    }
  | { type: 'free'; duration: number; label?: string }; // no ERG: SIM grade 0
// durations in seconds; power = fraction of FTP (0.75 = 75 %) unless workout.absoluteWatts

export interface Workout {
  id: string;
  name: string;
  description?: string;
  author?: string;
  source: 'builtin' | 'user' | 'import';
  absoluteWatts?: boolean; // .erg without FTP header
  blocks: Block[];
  messages?: { at: number; text: string }[]; // seconds from workout start
}

export type StepKind = 'warmup' | 'work' | 'rest' | 'steady' | 'cooldown' | 'free';

export interface Step {
  start: number;
  duration: number;
  from: number;
  to: number;
  free: boolean;
  cadence?: number;
  label: string;
  kind: StepKind;
}

export const newWorkoutId = (): string => crypto.randomUUID();

export function blockDuration(b: Block): number {
  return b.type === 'intervals' ? b.repeat * (b.on.duration + b.off.duration) : b.duration;
}

/** Expands intervals and computes start times. */
export function flatten(w: Workout): Step[] {
  const steps: Step[] = [];
  let t = 0;
  const push = (s: Omit<Step, 'start'>) => {
    steps.push({ ...s, start: t });
    t += s.duration;
  };
  let firstUp = -1;
  let lastDown = -1;
  w.blocks.forEach((b, i) => {
    if (b.type !== 'ramp') return;
    if (b.to > b.from && firstUp < 0) firstUp = i;
    if (b.to < b.from) lastDown = i;
  });
  w.blocks.forEach((b, i) => {
    switch (b.type) {
      case 'steady':
        push({
          duration: b.duration,
          from: b.power,
          to: b.power,
          free: false,
          cadence: b.cadence,
          label: b.label ?? 'Steady',
          kind: !w.absoluteWatts && b.power >= 0.88 ? 'work' : 'steady',
        });
        break;
      case 'ramp':
        push({
          duration: b.duration,
          from: b.from,
          to: b.to,
          free: false,
          cadence: b.cadence,
          label: b.label ?? (i === firstUp ? 'Warm-up' : i === lastDown ? 'Cool-down' : 'Ramp'),
          kind: i === firstUp ? 'warmup' : i === lastDown ? 'cooldown' : 'steady',
        });
        break;
      case 'intervals':
        for (let r = 1; r <= b.repeat; r++) {
          const base = b.label ?? 'Interval';
          push({
            duration: b.on.duration,
            from: b.on.power,
            to: b.on.power,
            free: false,
            cadence: b.on.cadence,
            label: `${base} ${r}/${b.repeat}`,
            kind: 'work',
          });
          push({
            duration: b.off.duration,
            from: b.off.power,
            to: b.off.power,
            free: false,
            cadence: b.off.cadence,
            label: `${base} ${r}/${b.repeat} recovery`,
            kind: !w.absoluteWatts && b.off.power >= 0.88 ? 'work' : 'rest',
          });
        }
        break;
      case 'free':
        push({
          duration: b.duration,
          from: 0,
          to: 0,
          free: true,
          label: b.label ?? 'Free ride',
          kind: 'free',
        });
        break;
    }
  });
  return steps;
}

export function totalDuration(w: Workout): number {
  return w.blocks.reduce((a, b) => a + blockDuration(b), 0);
}

/** 1 Hz target profile as fractions of FTP (free steps count as 0.5). */
export function targetProfile(w: Workout, ftp = 250): number[] {
  const out: number[] = [];
  const k = w.absoluteWatts ? 1 / ftp : 1;
  for (const s of flatten(w)) {
    const n = Math.round(s.duration);
    for (let i = 0; i < n; i++) {
      const f = s.free ? 0.5 : (s.from + (s.to - s.from) * (n > 0 ? i / n : 0)) * k;
      out.push(f);
    }
  }
  return out;
}

/** TSS via NP of the 1 Hz target profile, FTP-relative (so IF = NP fraction). */
export function estimateTss(w: Workout, ftp = 250): number {
  const p = targetProfile(w, ftp);
  if (!p.length) return 0;
  const win = 30;
  let sum = 0;
  let acc = 0;
  let count = 0;
  const q: number[] = [];
  for (let i = 0; i < p.length; i++) {
    const v = p[i]!;
    q.push(v);
    acc += v;
    if (q.length > win) acc -= q.shift()!;
    if (i >= win - 1) {
      sum += Math.pow(acc / win, 4);
      count++;
    }
  }
  const np = count ? Math.pow(sum / count, 0.25) : p.reduce((a, b) => a + b, 0) / p.length;
  return Math.round((p.length / 3600) * np * np * 100);
}

/** Power (fraction of FTP, or watts if absolute) → watts at the given FTP. */
export const toWatts = (w: Workout, v: number, ftp: number): number =>
  Math.round(w.absoluteWatts ? v : v * ftp);
