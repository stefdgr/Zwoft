export interface PhysicsParams {
  weightKg: number;
  bikeKg: number;
  cda: number;
  crr: number;
}

const G = 9.81;
const RHO = 1.225;
const EFF = 0.976;
const INERTIA = 1.05;

/** Resistive force (N) at speed v (m/s) on the given grade (%). */
function resistance(v: number, gradePct: number, p: PhysicsParams): number {
  const m = p.weightKg + p.bikeKg;
  const theta = Math.atan(gradePct / 100);
  return 0.5 * RHO * p.cda * v * v + p.crr * m * G * Math.cos(theta) + m * G * Math.sin(theta);
}

/** Steady-state speed (m/s) for constant power, by bisection on P*eff = F(v)*v. */
export function steadySpeed(powerW: number, gradePct: number, p: PhysicsParams): number {
  const drive = powerW * EFF;
  let lo = 0;
  let hi = 40;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (drive - resistance(mid, gradePct, p) * mid > 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export class VirtualBike {
  speed = 0; // m/s
  distance = 0; // m

  constructor(private readonly params: () => PhysicsParams) {}

  step(powerW: number, gradePct: number, dt: number): void {
    const p = this.params();
    const m = p.weightKg + p.bikeKg;
    const vSafe = Math.max(this.speed, 0.5);
    const a = ((powerW * EFF) / vSafe - resistance(this.speed, gradePct, p)) / (m * INERTIA);
    this.speed = Math.max(0, this.speed + a * dt);
    this.distance += this.speed * dt;
  }

  reset(speed = 0, distance = 0): void {
    this.speed = speed;
    this.distance = distance;
  }
}
