import type { Block, Workout } from './model';

const MIN = 60;
const steady = (min: number, power: number, label?: string): Block => ({
  type: 'steady',
  duration: min * MIN,
  power,
  label,
});
const ramp = (min: number, from: number, to: number): Block => ({
  type: 'ramp',
  duration: min * MIN,
  from,
  to,
});
const warmup = (min = 10): Block => ramp(min, 0.5, 0.75);
const cooldown = (min = 5): Block => ramp(min, 0.6, 0.4);
const intervals = (
  repeat: number,
  onS: number,
  onP: number,
  offS: number,
  offP: number,
  label?: string,
): Block => ({
  type: 'intervals',
  repeat,
  on: { duration: onS, power: onP },
  off: { duration: offS, power: offP },
  label,
});

function rampTest(): Block[] {
  const blocks: Block[] = [steady(5, 0.4, 'Warm-up')];
  for (let p = 0.4; p <= 2.0 + 1e-9; p += 0.06) {
    blocks.push({ type: 'steady', duration: MIN, power: Math.round(p * 100) / 100 });
  }
  return blocks;
}

const mk = (id: string, name: string, description: string, blocks: Block[]): Workout => ({
  id: `builtin-${id}`,
  name,
  description,
  source: 'builtin',
  blocks,
});

export const RAMP_TEST_ID = 'builtin-ramp-test';

export const BUILTIN_WORKOUTS: Workout[] = [
  mk('endurance-60', 'Endurance 60', 'Steady aerobic hour.', [
    ramp(10, 0.45, 0.65),
    steady(45, 0.68),
    ramp(5, 0.65, 0.4),
  ]),
  mk('sweet-spot-3x10', 'Sweet Spot 3×10', 'Three 10-minute blocks just below threshold.', [
    warmup(),
    intervals(3, 10 * MIN, 0.9, 5 * MIN, 0.55, 'Sweet spot'),
    cooldown(),
  ]),
  mk('threshold-2x20', 'Threshold 2×20', 'Two 20-minute efforts at threshold.', [
    warmup(),
    intervals(2, 20 * MIN, 0.97, 5 * MIN, 0.55, 'Threshold'),
    cooldown(),
  ]),
  mk('vo2max-5x3', 'VO2max 5×3', 'Five 3-minute VO2max intervals.', [
    warmup(),
    intervals(5, 3 * MIN, 1.18, 3 * MIN, 0.5, 'VO2max'),
    cooldown(),
  ]),
  mk('over-unders-3x9', 'Over-Unders 3×9', 'Three sets of 3×(2 min under / 1 min over).', [
    warmup(),
    intervals(3, 2 * MIN, 0.95, 1 * MIN, 1.08, 'Over-under'),
    steady(5, 0.55),
    intervals(3, 2 * MIN, 0.95, 1 * MIN, 1.08, 'Over-under'),
    steady(5, 0.55),
    intervals(3, 2 * MIN, 0.95, 1 * MIN, 1.08, 'Over-under'),
    cooldown(),
  ]),
  mk('40-20s', '40/20s', 'Two sets of ten 40 s hard / 20 s easy.', [
    warmup(),
    intervals(10, 40, 1.3, 20, 0.5, '40/20'),
    steady(5, 0.55),
    intervals(10, 40, 1.3, 20, 0.5, '40/20'),
    cooldown(),
  ]),
  mk('recovery-30', 'Recovery 30', 'Easy spin.', [steady(30, 0.5)]),
  mk(
    'ramp-test',
    'Ramp Test',
    'Steps of +6 % FTP every minute until you cannot continue. Estimated FTP = 75 % of your best 1-minute power.',
    rampTest(),
  ),
];
