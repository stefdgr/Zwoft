import { describe, expect, it } from 'vitest';
import { FtmsTrainer } from './ftmsTrainer';
import type { TrainerData } from '../core/types';
import * as U from './uuids';

// ---- minimal fake Web Bluetooth device ----

class FakeChar extends EventTarget {
  value?: DataView;
  writes: number[][] = [];
  notifying = false;
  constructor(
    private readonly readData?: number[],
    private readonly onWrite?: (data: number[], ch: FakeChar) => void,
  ) {
    super();
  }
  readValue() {
    if (!this.readData) return Promise.reject(new Error('not readable'));
    return Promise.resolve(new DataView(Uint8Array.from(this.readData).buffer));
  }
  startNotifications() {
    this.notifying = true;
    return Promise.resolve(this);
  }
  writeValueWithResponse(data: Uint8Array) {
    const arr = Array.from(data);
    this.writes.push(arr);
    if (!this.notifying) return Promise.reject(new Error('indications not enabled'));
    setTimeout(() => this.onWrite?.(arr, this), 1);
    return Promise.resolve();
  }
  notify(bytes: number[]) {
    this.value = new DataView(Uint8Array.from(bytes).buffer);
    this.dispatchEvent(new Event('characteristicvaluechanged'));
  }
}

function makeDevice(opts: { cpResult?: (op: number, n: number) => number } = {}) {
  let count = 0;
  const cpChar = new FakeChar(undefined, (data, ch) => {
    const op = data[0] as number;
    const result = opts.cpResult ? opts.cpResult(op, count++) : 1;
    ch.notify([0x80, op, result]);
  });
  const ibd = new FakeChar();
  const cpsMeas = new FakeChar();
  const ftmsChars = new Map<number, FakeChar>([
    [U.FTMS_FEATURE, new FakeChar([0, 0, 0, 0, 0x0c, 0x20, 0, 0])],
    [U.SUPPORTED_POWER_RANGE, new FakeChar([0, 0, 0xd0, 0x07, 1, 0])],
    [U.INDOOR_BIKE_DATA, ibd],
    [U.FTMS_CONTROL_POINT, cpChar],
  ]);
  const services = new Map<number, Map<number, FakeChar>>([
    [U.FTMS_SERVICE, ftmsChars],
    [U.CYCLING_POWER_SERVICE, new Map([[U.CYCLING_POWER_MEASUREMENT, cpsMeas]])],
  ]);
  const server = {
    getPrimaryService: (uuid: number) => {
      const chars = services.get(uuid);
      if (!chars) return Promise.reject(new Error('no service'));
      return Promise.resolve({
        getCharacteristic: (c: number) => {
          const ch = chars.get(c);
          return ch ? Promise.resolve(ch) : Promise.reject(new Error('no char'));
        },
      });
    },
  };
  const device = new EventTarget() as EventTarget & { name: string; gatt: unknown };
  const gatt = {
    connected: false,
    connect: () => {
      gatt.connected = true;
      return Promise.resolve(server);
    },
    disconnect: () => {
      if (!gatt.connected) return;
      gatt.connected = false;
      device.dispatchEvent(new Event('gattserverdisconnected'));
    },
  };
  device.name = 'KICKR TEST';
  device.gatt = gatt;
  return { device: device as unknown as BluetoothDevice, gatt, cpChar, ibd, cpsMeas };
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('FtmsTrainer', () => {
  it('connects: reads capabilities, requests control, starts', async () => {
    const f = makeDevice();
    const t = new FtmsTrainer(f.device);
    await t.start();
    expect(t.state).toBe('connected');
    expect(t.capabilities).toEqual({
      erg: true,
      sim: true,
      resistance: true,
      powerRange: { min: 0, max: 2000, step: 1 },
    });
    expect(f.cpChar.writes).toEqual([[0x00], [0x07]]);
  });

  it('sends ERG target, clamps and de-duplicates', async () => {
    const f = makeDevice();
    const t = new FtmsTrainer(f.device);
    await t.start();
    await t.setTargetPower(200);
    await t.setTargetPower(200);
    await t.setTargetPower(5000);
    expect(f.cpChar.writes.slice(2)).toEqual([
      [0x05, 0xc8, 0x00],
      [0x05, 0xd0, 0x07],
    ]);
  });

  it('re-requests control once on "control not permitted"', async () => {
    const f = makeDevice({ cpResult: (op, n) => (op === 0x05 && n === 2 ? 5 : 1) });
    const t = new FtmsTrainer(f.device);
    await t.start();
    await t.setTargetPower(150);
    expect(f.cpChar.writes.slice(2)).toEqual([[0x05, 0x96, 0x00], [0x00], [0x05, 0x96, 0x00]]);
  });

  it('rejects when the trainer refuses', async () => {
    const f = makeDevice({ cpResult: (op) => (op === 0x11 ? 2 : 1) });
    const t = new FtmsTrainer(f.device);
    await t.start();
    await expect(t.setSimulation({ grade: 3 })).rejects.toThrow(/NotSupported/);
  });

  it('emits Indoor Bike Data, falls back to CPS cadence when IBD has none', async () => {
    const f = makeDevice();
    let now = 0;
    const t = new FtmsTrainer(f.device, () => now);
    await t.start();
    const got: TrainerData[] = [];
    t.onData((d) => got.push(d));
    // IBD with power only (bit0 set = no speed, bit6 power)
    f.ibd.notify([0x41, 0x00, 0xc8, 0x00]);
    expect(got.at(-1)).toEqual({ t: 0, power: 200 });
    // CPS crank data: power ignored (IBD power fresh), cadence derived
    now = 100;
    f.cpsMeas.notify([0x20, 0x00, 0xfa, 0x00, 0x0a, 0x00, 0x00, 0x04]);
    now = 1433;
    f.cpsMeas.notify([0x20, 0x00, 0xfa, 0x00, 0x0c, 0x00, 0x55, 0x09]); // 2 revs in ~1.333 s
    const last = got.at(-1);
    expect(last?.power).toBeUndefined();
    expect(last?.cadence).toBeCloseTo(90, 0);
  });

  it('reconnects after a drop and re-applies the ERG target', async () => {
    const f = makeDevice();
    const t = new FtmsTrainer(f.device, () => performance.now(), [0.01]);
    await t.start();
    await t.setTargetPower(250);
    const states: string[] = [];
    t.onState((s) => states.push(s));
    f.cpChar.writes = [];
    f.gatt.disconnect();
    await delay(80);
    expect(states).toEqual(['reconnecting', 'connected']);
    expect(f.cpChar.writes).toEqual([[0x00], [0x07], [0x05, 0xfa, 0x00]]);
  });

  it('manual disconnect does not reconnect', async () => {
    const f = makeDevice();
    const t = new FtmsTrainer(f.device, () => performance.now(), [0.01]);
    await t.start();
    await t.disconnect();
    await delay(40);
    expect(t.state).toBe('disconnected');
    expect(f.gatt.connected).toBe(false);
  });
});
