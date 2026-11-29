// Shared recording types: used by the ride session (M2), workouts (M3), FIT export and Strava (M4).

/** One recorded second. Samples exist only while the ride is running; a gap > 1.5 s between
 *  consecutive `ts` values means the ride was paused. */
export interface Sample {
  ts: number; // epoch ms
  power?: number; // W
  cadence?: number; // rpm
  hr?: number; // bpm
  speed: number; // m/s (virtual)
  distance: number; // m, cumulative (virtual)
  grade: number; // %
  targetPower?: number; // W (ERG / workout)
  stepIndex?: number; // workout step, for laps
}

export interface RideSummary {
  elapsedS: number; // wall clock, first sample → last sample
  movingS: number; // number of samples
  distanceM: number;
  avgSpeed: number; // m/s over moving time
  maxSpeed: number;
  avgPower?: number;
  maxPower?: number;
  np?: number;
  intensityFactor?: number;
  tss?: number;
  kj: number;
  avgHr?: number;
  maxHr?: number;
  avgCadence?: number; // non-zero samples only
  maxCadence?: number;
  ftp: number; // FTP used for IF/TSS
}

export type StravaStatus = 'pending' | 'uploading' | 'processing' | 'done' | 'error';

export interface StravaState {
  status: StravaStatus;
  uploadId?: number;
  activityId?: number;
  error?: string;
  attempts: number;
  nextAttemptAt?: number; // epoch ms
}

export interface RideMeta {
  id: string;
  startedAt: number; // epoch ms
  status: 'active' | 'finished' | 'discarded';
  name: string;
  workoutId?: string;
  summary?: RideSummary;
  strava?: StravaState;
}
