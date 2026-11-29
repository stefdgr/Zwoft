export interface Settings {
  ftp: number;
  weightKg: number;
  bikeKg: number;
  maxHr: number;
  cda: number;
  crr: number;
  units: 'metric' | 'imperial';
  beeps: boolean;
  /** Added beyond the spec's list: the spec mentions an auto-pause setting without naming it. */
  autoPause: boolean;
  /** Queue a finished ride for Strava as soon as it is saved. */
  autoUpload: boolean;
  /** Ride-screen power tile: 3 s rolling average or the latest instantaneous value. */
  powerDisplay: '3s' | 'instant';
}

export const DEFAULT_SETTINGS: Settings = {
  ftp: 250,
  weightKg: 75,
  bikeKg: 9,
  maxHr: 190,
  cda: 0.3,
  crr: 0.004,
  units: 'metric',
  beeps: true,
  autoPause: true,
  autoUpload: true,
  powerDisplay: '3s',
};

const KEY = 'zwoft.settings';

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Settings>;
      return { ...DEFAULT_SETTINGS, ...parsed };
    }
  } catch {
    /* storage unavailable or corrupt: defaults */
  }
  return { ...DEFAULT_SETTINGS };
}

let current: Settings = load();
const listeners = new Set<() => void>();

export const getSettings = (): Settings => current;

export function updateSettings(patch: Partial<Settings>): void {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* ignore */
  }
  listeners.forEach((cb) => cb());
}

export function subscribeSettings(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
