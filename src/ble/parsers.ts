// Pure byte parsers for FTMS, Cycling Power and Heart Rate characteristics.
// All values little-endian. Parsers never throw on truncated packets: they return what was read.

class Reader {
  private o = 0;
  constructor(private readonly v: DataView) {}
  has(n: number): boolean {
    return this.o + n <= this.v.byteLength;
  }
  skip(n: number): boolean {
    if (!this.has(n)) return false;
    this.o += n;
    return true;
  }
  u8(): number | undefined {
    if (!this.has(1)) return undefined;
    const x = this.v.getUint8(this.o);
    this.o += 1;
    return x;
  }
  u16(): number | undefined {
    if (!this.has(2)) return undefined;
    const x = this.v.getUint16(this.o, true);
    this.o += 2;
    return x;
  }
  s16(): number | undefined {
    if (!this.has(2)) return undefined;
    const x = this.v.getInt16(this.o, true);
    this.o += 2;
    return x;
  }
  u24(): number | undefined {
    if (!this.has(3)) return undefined;
    const x = this.v.getUint16(this.o, true) | (this.v.getUint8(this.o + 2) << 16);
    this.o += 3;
    return x;
  }
  u32(): number | undefined {
    if (!this.has(4)) return undefined;
    const x = this.v.getUint32(this.o, true);
    this.o += 4;
    return x;
  }
  remaining(): number {
    return this.v.byteLength - this.o;
  }
}

export function toDataView(bytes: ArrayLike<number> | DataView): DataView {
  if (bytes instanceof DataView) return bytes;
  return new DataView(Uint8Array.from(bytes).buffer);
}

const kmhToMs = (centiKmh: number) => centiKmh / 100 / 3.6;

export interface IndoorBikeData {
  speed?: number; // m/s
  cadence?: number; // rpm
  power?: number; // W
  distance?: number; // m
  heartRate?: number; // bpm
  elapsed?: number; // s
}

export function parseIndoorBikeData(input: DataView | ArrayLike<number>): IndoorBikeData {
  const r = new Reader(toDataView(input));
  const out: IndoorBikeData = {};
  const flags = r.u16();
  if (flags === undefined) return out;
  const bit = (n: number) => (flags & (1 << n)) !== 0;

  if (!bit(0)) {
    const v = r.u16();
    if (v === undefined) return out;
    out.speed = kmhToMs(v);
  }
  if (bit(1) && !r.skip(2)) return out; // average speed
  if (bit(2)) {
    const v = r.u16();
    if (v === undefined) return out;
    out.cadence = v / 2;
  }
  if (bit(3) && !r.skip(2)) return out; // average cadence
  if (bit(4)) {
    const v = r.u24();
    if (v === undefined) return out;
    out.distance = v;
  }
  if (bit(5) && !r.skip(2)) return out; // resistance level
  if (bit(6)) {
    const v = r.s16();
    if (v === undefined) return out;
    out.power = v;
  }
  if (bit(7) && !r.skip(2)) return out; // average power
  if (bit(8) && !r.skip(5)) return out; // expended energy
  if (bit(9)) {
    const v = r.u8();
    if (v === undefined) return out;
    out.heartRate = v;
  }
  if (bit(10) && !r.skip(1)) return out; // MET
  if (bit(11)) {
    const v = r.u16();
    if (v === undefined) return out;
    out.elapsed = v;
  }
  return out;
}

export interface CyclingPowerMeasurement {
  power: number; // W
  wheelRevs?: number;
  wheelEventTime?: number; // s
  crankRevs?: number;
  crankEventTime?: number; // s
}

export function parseCyclingPowerMeasurement(
  input: DataView | ArrayLike<number>,
): CyclingPowerMeasurement | undefined {
  const r = new Reader(toDataView(input));
  const flags = r.u16();
  const power = r.s16();
  if (flags === undefined || power === undefined) return undefined;
  const out: CyclingPowerMeasurement = { power };
  const bit = (n: number) => (flags & (1 << n)) !== 0;
  if (bit(0) && !r.skip(1)) return out; // pedal power balance
  if (bit(2) && !r.skip(2)) return out; // accumulated torque
  if (bit(4)) {
    const revs = r.u32();
    const t = r.u16();
    if (revs === undefined || t === undefined) return out;
    out.wheelRevs = revs;
    out.wheelEventTime = t / 2048;
  }
  if (bit(5)) {
    const revs = r.u16();
    const t = r.u16();
    if (revs === undefined || t === undefined) return out;
    out.crankRevs = revs;
    out.crankEventTime = t / 1024;
  }
  return out;
}

export interface HeartRateMeasurement {
  hr: number;
  rr?: number[]; // seconds
}

export function parseHeartRate(
  input: DataView | ArrayLike<number>,
): HeartRateMeasurement | undefined {
  const r = new Reader(toDataView(input));
  const flags = r.u8();
  if (flags === undefined) return undefined;
  const hr = flags & 0x01 ? r.u16() : r.u8();
  if (hr === undefined) return undefined;
  const out: HeartRateMeasurement = { hr };
  if (flags & 0x08 && !r.skip(2)) return out; // energy expended
  if (flags & 0x10) {
    const rr: number[] = [];
    while (r.remaining() >= 2) rr.push((r.u16() as number) / 1024);
    if (rr.length) out.rr = rr;
  }
  return out;
}

export interface FtmsFeatures {
  erg: boolean;
  sim: boolean;
  resistance: boolean;
}

export function parseFtmsFeature(input: DataView | ArrayLike<number>): FtmsFeatures | undefined {
  const r = new Reader(toDataView(input));
  const machine = r.u32();
  const target = r.u32();
  if (machine === undefined || target === undefined) return undefined;
  return {
    resistance: (target & (1 << 2)) !== 0,
    erg: (target & (1 << 3)) !== 0,
    sim: (target & (1 << 13)) !== 0,
  };
}

export function parsePowerRange(
  input: DataView | ArrayLike<number>,
): { min: number; max: number; step: number } | undefined {
  const r = new Reader(toDataView(input));
  const min = r.s16();
  const max = r.s16();
  const step = r.u16();
  if (min === undefined || max === undefined || step === undefined) return undefined;
  return { min, max, step };
}

export enum CpResult {
  Success = 1,
  NotSupported = 2,
  InvalidParameter = 3,
  Failed = 4,
  ControlNotPermitted = 5,
}

export interface CpResponse {
  opcode: number;
  result: CpResult;
}

export function parseControlPointResponse(
  input: DataView | ArrayLike<number>,
): CpResponse | undefined {
  const r = new Reader(toDataView(input));
  const code = r.u8();
  const opcode = r.u8();
  const result = r.u8();
  if (code !== 0x80 || opcode === undefined || result === undefined) return undefined;
  return { opcode, result };
}

/** Cadence from cumulative crank revolutions (CPS). Handles 16-bit wraparound of revs and 64 s event time. */
export class CrankCadence {
  private prev?: { revs: number; time: number; seenAt: number };
  private last = 0;

  /** @param now monotonic ms (performance.now) */
  update(revs: number, eventTime: number, now: number): number {
    const p = this.prev;
    if (!p) {
      this.prev = { revs, time: eventTime, seenAt: now };
      return this.last;
    }
    if (revs === p.revs && eventTime === p.time) {
      if (now - p.seenAt > 3000) this.last = 0;
      return this.last;
    }
    const dRevs = (revs - p.revs + 65536) % 65536;
    const dTime = (eventTime - p.time + 64) % 64;
    this.prev = { revs, time: eventTime, seenAt: now };
    if (dTime > 0) {
      const c = (dRevs / dTime) * 60;
      if (c < 250) this.last = c; // ignore absurd values after reconnect gaps
    }
    return this.last;
  }

  reset(): void {
    this.prev = undefined;
    this.last = 0;
  }
}
