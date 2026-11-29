import { attach } from './telemetry';
import type { HeartRateSource, Trainer } from './types';

let trainer: Trainer | null = null;
let hrm: HeartRateSource | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  attach(trainer, hrm);
  listeners.forEach((cb) => cb());
}

export const getTrainer = (): Trainer | null => trainer;
export const getHrm = (): HeartRateSource | null => hrm;
export function setTrainer(t: Trainer | null): void {
  trainer = t;
  emit();
}
export function setHrm(h: HeartRateSource | null): void {
  hrm = h;
  emit();
}
export function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
