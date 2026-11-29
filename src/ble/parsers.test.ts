import { describe, expect, it } from 'vitest';
import * as cp from './ftmsControl';
import {
  CrankCadence,
  parseControlPointResponse,
  parseCyclingPowerMeasurement,
  parseFtmsFeature,
  parseHeartRate,
  parseIndoorBikeData,
  parsePowerRange,
} from './parsers';

const hex = (s: string) => s.split(' ').map((b) => parseInt(b, 16));
const toHex = (u: Uint8Array) =>
  Array.from(u, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');

describe('Indoor Bike Data', () => {
  it('speed + cadence + power', () => {
    const d = parseIndoorBikeData(hex('44 00 C4 09 B4 00 C8 00'));
    expect(d.speed).toBeCloseTo(25 / 3.6, 4);
    expect(d.cadence).toBe(90);
    expect(d.power).toBe(200);
  });
  it('truncated packet does not throw', () => {
    const d = parseIndoorBikeData(hex('40 00 2C 01'));
    expect(d.speed).toBeCloseTo(3 / 3.6, 4);
    expect(d.power).toBeUndefined();
  });
  it('bit0 set means no speed', () => {
    expect(parseIndoorBikeData(hex('41 00 2C 01'))).toEqual({ power: 300 });
  });
  it('speed, cadence, distance, power', () => {
    const d = parseIndoorBikeData(hex('54 00 E8 03 A0 00 10 27 00 FA 00'));
    expect(d.speed).toBeCloseTo(10 / 3.6, 4);
    expect(d.cadence).toBe(80);
    expect(d.distance).toBe(10000);
    expect(d.power).toBe(250);
  });
  it('negative power is signed', () => {
    expect(parseIndoorBikeData(hex('41 00 FF FF')).power).toBe(-1);
  });
  it('empty buffer', () => {
    expect(parseIndoorBikeData([])).toEqual({});
  });
});

describe('Cycling Power Measurement', () => {
  it('power + crank data', () => {
    expect(parseCyclingPowerMeasurement(hex('20 00 FA 00 0A 00 00 04'))).toEqual({
      power: 250,
      crankRevs: 10,
      crankEventTime: 1,
    });
  });
  it('skips balance, torque and wheel data before crank', () => {
    // flags: bit0 balance, bit2 torque, bit4 wheel, bit5 crank = 0x35
    const d = parseCyclingPowerMeasurement(
      hex('35 00 64 00 32 10 00 05 00 00 00 00 08 03 00 00 08'),
    );
    expect(d).toEqual({
      power: 100,
      wheelRevs: 5,
      wheelEventTime: 1,
      crankRevs: 3,
      crankEventTime: 2,
    });
  });
  it('too short', () => {
    expect(parseCyclingPowerMeasurement(hex('00 00 FA'))).toBeUndefined();
  });
});

describe('Heart Rate', () => {
  it('uint8', () => expect(parseHeartRate(hex('00 8C'))).toEqual({ hr: 140 }));
  it('uint16', () => expect(parseHeartRate(hex('01 8C 00'))).toEqual({ hr: 140 }));
  it('rr', () => expect(parseHeartRate(hex('10 8C 00 04'))).toEqual({ hr: 140, rr: [1] }));
  it('energy + rr', () =>
    expect(parseHeartRate(hex('18 8C 05 00 00 04 00 02'))).toEqual({ hr: 140, rr: [1, 0.5] }));
});

describe('FTMS feature / ranges / responses', () => {
  it('target setting bits', () => {
    // target features: bit2 | bit3 | bit13 = 0x200C
    expect(parseFtmsFeature(hex('00 00 00 00 0C 20 00 00'))).toEqual({
      resistance: true,
      erg: true,
      sim: true,
    });
    expect(parseFtmsFeature(hex('00 00 00 00 08 00 00 00'))).toEqual({
      resistance: false,
      erg: true,
      sim: false,
    });
  });
  it('power range', () => {
    expect(parsePowerRange(hex('00 00 D0 07 01 00'))).toEqual({ min: 0, max: 2000, step: 1 });
  });
  it('control point response', () => {
    expect(parseControlPointResponse(hex('80 05 01'))).toEqual({ opcode: 5, result: 1 });
    expect(parseControlPointResponse(hex('05 05 01'))).toBeUndefined();
  });
});

describe('Control Point encoders', () => {
  it('target power', () => expect(toHex(cp.setTargetPower(200))).toBe('05 C8 00'));
  it('simulation', () => {
    expect(toHex(cp.setSimulation({ grade: 5, windSpeed: 0, crr: 0.004, cw: 0.51 }))).toBe(
      '11 00 00 F4 01 28 33',
    );
    expect(toHex(cp.setSimulation({ grade: -2.5 }))).toBe('11 00 00 06 FF 28 33');
  });
  it('simple opcodes', () => {
    expect(toHex(cp.requestControl())).toBe('00');
    expect(toHex(cp.startOrResume())).toBe('07');
    expect(toHex(cp.pause())).toBe('08 02');
  });
});

describe('CrankCadence', () => {
  it('computes rpm', () => {
    const c = new CrankCadence();
    c.update(10, 1, 0);
    expect(c.update(12, 2.333333, 1333)).toBeCloseTo(90, 0); // 2 revs in 1.333 s = 90 rpm
  });
  it('handles 16-bit wraparound of revs and 64 s time', () => {
    const c = new CrankCadence();
    c.update(65535, 63.5, 0);
    expect(c.update(0, 0.1666667, 667)).toBeCloseTo(90, 0); // 1 rev in 0.6667 s
  });
  it('drops to zero when no new crank events for > 3 s', () => {
    const c = new CrankCadence();
    c.update(10, 1, 0);
    c.update(11, 1.6667, 700);
    expect(c.update(11, 1.6667, 5000)).toBe(0);
  });
});
