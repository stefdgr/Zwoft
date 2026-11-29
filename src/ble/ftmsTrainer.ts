// Trainer over Bluetooth FTMS (0x1826), with Cycling Power (0x1818) as data fallback.
import type {
  ConnState,
  SimParams,
  Trainer,
  TrainerCapabilities,
  TrainerData,
} from '../core/types';
import { ManagedConnection } from './connection';
import * as cp from './ftmsControl';
import { GattQueue, withTimeout } from './gattQueue';
import {
  CpResult,
  CrankCadence,
  parseControlPointResponse,
  parseCyclingPowerMeasurement,
  parseFtmsFeature,
  parseIndoorBikeData,
  parsePowerRange,
} from './parsers';
import * as U from './uuids';

export class TrainerCommandError extends Error {
  constructor(
    message: string,
    readonly result?: CpResult,
  ) {
    super(message);
    this.name = 'TrainerCommandError';
  }
}

type Mode =
  | { type: 'erg'; watts: number }
  | { type: 'sim'; params: SimParams }
  | { type: 'resistance'; pct: number }
  | undefined;

const FALLBACK_MS = 2000;
const RESPONSE_TIMEOUT_MS = 3000;

export class FtmsTrainer implements Trainer {
  readonly kind = 'ftms' as const;
  readonly name: string;
  capabilities: TrainerCapabilities = { erg: false, sim: false, resistance: false };

  private readonly conn: ManagedConnection;
  private readonly dataListeners = new Set<(d: TrainerData) => void>();
  private queue = new GattQueue();
  private controlPoint?: BluetoothRemoteGATTCharacteristic;
  private pending?: { opcode: number; resolve: (r: CpResult) => void };
  private cmdChain: Promise<unknown> = Promise.resolve();
  private mode: Mode;
  private lastErg?: { watts: number; at: number };
  private readonly crank = new CrankCadence();
  private ibdPowerAt = -Infinity;
  private ibdCadenceAt = -Infinity;
  private resistanceMax = 25.5;

  /** Opens the Chrome device chooser (must be called from a user gesture). */
  static async connect(): Promise<FtmsTrainer> {
    const device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [U.FTMS_SERVICE] }, { services: [U.CYCLING_POWER_SERVICE] }],
      optionalServices: [U.FTMS_SERVICE, U.CYCLING_POWER_SERVICE, U.DEVICE_INFORMATION_SERVICE],
    });
    const t = new FtmsTrainer(device);
    await t.start();
    return t;
  }

  constructor(
    device: BluetoothDevice,
    private readonly now: () => number = () => performance.now(),
    reconnectDelaysS?: number[],
  ) {
    this.name = device.name ?? 'Trainer';
    this.conn = new ManagedConnection(device, (s) => this.setup(s), reconnectDelaysS);
  }

  start(): Promise<void> {
    return this.conn.start();
  }

  get state(): ConnState {
    return this.conn.state;
  }

  onState(cb: (s: ConnState) => void): () => void {
    return this.conn.onState(cb);
  }

  onData(cb: (d: TrainerData) => void): () => void {
    this.dataListeners.add(cb);
    return () => this.dataListeners.delete(cb);
  }

  async disconnect(): Promise<void> {
    this.mode = undefined;
    await this.conn.stop();
  }

  async setTargetPower(watts: number): Promise<void> {
    const range = this.capabilities.powerRange;
    let w = Math.round(watts);
    if (range) w = Math.min(range.max, Math.max(range.min, w));
    this.mode = { type: 'erg', watts: w };
    const last = this.lastErg;
    if (last && last.watts === w && this.now() - last.at < 10000) return;
    await this.command(cp.setTargetPower(w));
    this.lastErg = { watts: w, at: this.now() };
  }

  async setSimulation(params: SimParams): Promise<void> {
    this.mode = { type: 'sim', params };
    this.lastErg = undefined;
    await this.command(cp.setSimulation(params));
  }

  async setResistance(pct: number): Promise<void> {
    const p = Math.min(100, Math.max(0, pct));
    this.mode = { type: 'resistance', pct: p };
    this.lastErg = undefined;
    await this.command(cp.setTargetResistance((p / 100) * this.resistanceMax));
  }

  // ---- connection setup (runs on every (re)connect) ----

  private async setup(server: BluetoothRemoteGATTServer): Promise<void> {
    const q = (this.queue = new GattQueue());
    this.controlPoint = undefined;
    this.pending = undefined;
    this.crank.reset();

    const ftms = await q.run(() => server.getPrimaryService(U.FTMS_SERVICE)).catch(() => undefined);
    const cps = await q
      .run(() => server.getPrimaryService(U.CYCLING_POWER_SERVICE))
      .catch(() => undefined);
    if (!ftms && !cps) throw new Error('Trainer exposes neither FTMS nor Cycling Power');

    if (ftms) {
      const caps: TrainerCapabilities = { erg: true, sim: true, resistance: true };
      try {
        const feat = await q.run(() =>
          ftms.getCharacteristic(U.FTMS_FEATURE).then((c) => c.readValue()),
        );
        const f = parseFtmsFeature(feat);
        if (f) Object.assign(caps, f);
      } catch {
        /* assume defaults */
      }
      try {
        const pr = await q.run(() =>
          ftms.getCharacteristic(U.SUPPORTED_POWER_RANGE).then((c) => c.readValue()),
        );
        const range = parsePowerRange(pr);
        if (range) caps.powerRange = range;
      } catch {
        /* optional */
      }
      try {
        const rr = await q.run(() =>
          ftms.getCharacteristic(U.SUPPORTED_RESISTANCE_RANGE).then((c) => c.readValue()),
        );
        const range = parsePowerRange(rr); // same layout: sint16 min, sint16 max, uint16 step (0.1 units)
        if (range && range.max > 0) this.resistanceMax = range.max / 10;
      } catch {
        /* optional */
      }
      this.capabilities = caps;

      const ibd = await q.run(() => ftms.getCharacteristic(U.INDOOR_BIKE_DATA));
      ibd.addEventListener('characteristicvaluechanged', this.onIndoorBikeData);
      await q.run(() => ibd.startNotifications());

      try {
        const cpChar = await q.run(() => ftms.getCharacteristic(U.FTMS_CONTROL_POINT));
        cpChar.addEventListener('characteristicvaluechanged', this.onControlPoint);
        await q.run(() => cpChar.startNotifications()); // indications must be on before the first write
        this.controlPoint = cpChar;
      } catch {
        this.capabilities = { erg: false, sim: false, resistance: false };
      }
    }

    if (cps) {
      try {
        const m = await q.run(() => cps.getCharacteristic(U.CYCLING_POWER_MEASUREMENT));
        m.addEventListener('characteristicvaluechanged', this.onCyclingPower);
        await q.run(() => m.startNotifications());
      } catch {
        if (!ftms) throw new Error('Could not subscribe to Cycling Power');
      }
    }

    if (this.controlPoint) {
      await this.sendOnce(cp.requestControl());
      await this.sendOnce(cp.startOrResume()).catch(() => undefined);
      await this.reapplyMode();
    }
  }

  private async reapplyMode(): Promise<void> {
    const m = this.mode;
    this.lastErg = undefined;
    if (!m) return;
    try {
      if (m.type === 'erg') await this.sendOnce(cp.setTargetPower(m.watts));
      else if (m.type === 'sim') await this.sendOnce(cp.setSimulation(m.params));
      else await this.sendOnce(cp.setTargetResistance((m.pct / 100) * this.resistanceMax));
      if (m.type === 'erg') this.lastErg = { watts: m.watts, at: this.now() };
    } catch {
      /* next command will retry */
    }
  }

  // ---- control point ----

  /** Serialised command with one automatic re-request of control on "control not permitted". */
  private command(data: Uint8Array<ArrayBuffer>): Promise<void> {
    const run = async () => {
      if (!this.controlPoint) throw new TrainerCommandError('Trainer control not available');
      let result = await this.sendOnce(data);
      if (result === CpResult.ControlNotPermitted) {
        await this.sendOnce(cp.requestControl());
        result = await this.sendOnce(data);
      }
      if (result !== CpResult.Success) {
        throw new TrainerCommandError(
          `Trainer rejected command 0x${data[0]?.toString(16)} (${CpResult[result]})`,
          result,
        );
      }
    };
    const p = this.cmdChain.then(run);
    this.cmdChain = p.catch(() => undefined);
    return p;
  }

  /** Write one command and wait for its 0x80 response indication. */
  private async sendOnce(data: Uint8Array<ArrayBuffer>): Promise<CpResult> {
    const c = this.controlPoint;
    if (!c) throw new TrainerCommandError('Trainer control not available');
    const opcode = data[0] as number;
    const response = new Promise<CpResult>((resolve) => {
      this.pending = { opcode, resolve };
    });
    await this.queue.run(() => c.writeValueWithResponse(data));
    try {
      return await withTimeout(
        response,
        RESPONSE_TIMEOUT_MS,
        () => new TrainerCommandError('No response from trainer'),
      );
    } finally {
      if (this.pending?.opcode === opcode) this.pending = undefined;
    }
  }

  private readonly onControlPoint = (ev: Event) => {
    const v = (ev.target as BluetoothRemoteGATTCharacteristic).value;
    if (!v) return;
    const r = parseControlPointResponse(v);
    if (r && this.pending && this.pending.opcode === r.opcode) {
      const p = this.pending;
      this.pending = undefined;
      p.resolve(r.result);
    }
  };

  // ---- data ----

  private readonly onIndoorBikeData = (ev: Event) => {
    const v = (ev.target as BluetoothRemoteGATTCharacteristic).value;
    if (!v) return;
    const d = parseIndoorBikeData(v);
    const t = this.now();
    const out: TrainerData = { t };
    if (d.power !== undefined) {
      out.power = d.power;
      this.ibdPowerAt = t;
    }
    if (d.cadence !== undefined) {
      out.cadence = d.cadence;
      this.ibdCadenceAt = t;
    }
    if (d.speed !== undefined) out.speed = d.speed;
    this.emit(out);
  };

  private readonly onCyclingPower = (ev: Event) => {
    const v = (ev.target as BluetoothRemoteGATTCharacteristic).value;
    if (!v) return;
    const m = parseCyclingPowerMeasurement(v);
    if (!m) return;
    const t = this.now();
    const out: TrainerData = { t };
    if (t - this.ibdPowerAt > FALLBACK_MS) out.power = m.power;
    if (m.crankRevs !== undefined && m.crankEventTime !== undefined) {
      const c = this.crank.update(m.crankRevs, m.crankEventTime, t);
      if (t - this.ibdCadenceAt > FALLBACK_MS) out.cadence = c;
    }
    if (out.power !== undefined || out.cadence !== undefined) this.emit(out);
  };

  private emit(d: TrainerData): void {
    for (const cb of this.dataListeners) cb(d);
  }
}
