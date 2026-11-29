export type ConnState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface TrainerData {
  t: number; // performance.now() ms when received
  power?: number; // W, instantaneous
  cadence?: number; // rpm
  speed?: number; // m/s as reported by trainer (informational)
}

export interface TrainerCapabilities {
  erg: boolean;
  sim: boolean;
  resistance: boolean;
  powerRange?: { min: number; max: number; step: number };
}

export interface SimParams {
  grade: number /* % */;
  windSpeed?: number /* m/s */;
  crr?: number;
  cw?: number; /* kg/m */
}

export interface Trainer {
  readonly kind: 'ftms' | 'sim';
  readonly name: string;
  readonly state: ConnState;
  readonly capabilities: TrainerCapabilities;
  setTargetPower(watts: number): Promise<void>; // ERG
  setSimulation(p: SimParams): Promise<void>; // SIM
  setResistance(pct: number): Promise<void>; // 0–100
  disconnect(): Promise<void>;
  onData(cb: (d: TrainerData) => void): () => void; // returns unsubscribe
  onState(cb: (s: ConnState) => void): () => void;
}

export interface HeartRateData {
  t: number;
  hr: number;
  rr?: number[]; /* seconds */
}

export interface HeartRateSource {
  readonly kind: 'ble' | 'sim';
  readonly name: string;
  readonly state: ConnState;
  disconnect(): Promise<void>;
  onData(cb: (d: HeartRateData) => void): () => void;
  onState(cb: (s: ConnState) => void): () => void;
}
