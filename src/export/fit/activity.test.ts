import { describe, expect, it } from 'vitest';
import { Decoder, Stream } from '@garmin/fitsdk';
import { encodeActivity } from './index';
import { fitCrc } from './crc';
import type { RideMeta, Sample } from '../../recording/types';

const T0 = Date.UTC(2026, 0, 5, 10, 0, 0);
const ride: RideMeta = { id: 'r1', startedAt: T0, status: 'finished', name: 'Test' };

function mk(n: number, opts: { stepEvery?: number; gapAt?: number; noHr?: boolean } = {}): Sample[] {
  const out: Sample[] = [];
  let dist = 0;
  let ts = T0;
  for (let i = 0; i < n; i++) {
    if (opts.gapAt === i) ts += 30_000;
    dist += 8;
    out.push({
      ts, power: 200, cadence: 90, hr: opts.noHr ? undefined : 140, speed: 8, distance: dist, grade: 0,
      stepIndex: opts.stepEvery ? Math.floor(i / opts.stepEvery) : undefined,
    });
    ts += 1000;
  }
  return out;
}

function decode(bytes: Uint8Array) {
  const d = new Decoder(Stream.fromByteArray(Array.from(bytes)));
  expect(d.isFIT()).toBe(true);
  expect(d.checkIntegrity()).toBe(true);
  const { messages, errors } = d.read();
  expect(errors).toEqual([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return messages as any;
}

describe('crc', () => {
  it('is zero over data followed by its own crc', () => {
    const b = encodeActivity(ride, mk(5));
    expect(fitCrc(b)).toBe(0);
  });
});

describe('encodeActivity', () => {
  it('free ride, 600 samples', () => {
    const m = decode(encodeActivity(ride, mk(600), { ftp: 200, tzOffsetMin: 60 }));
    expect(m.fileIdMesgs[0].type).toBe('activity');
    expect(m.recordMesgs).toHaveLength(600);
    expect(m.lapMesgs).toHaveLength(1);
    const s = m.sessionMesgs[0];
    expect(s.sport).toBe('cycling');
    expect(s.subSport).toBe('virtualActivity');
    expect(s.avgPower).toBe(200);
    expect(s.totalTimerTime).toBe(600);
    expect(s.numLaps).toBe(1);
    expect(s.normalizedPower).toBe(200);
    expect(s.thresholdPower).toBe(200);
    expect(s.intensityFactor).toBeCloseTo(1, 2);
    expect(m.eventMesgs).toHaveLength(2);
    expect(m.activityMesgs).toHaveLength(1);
    expect(m.recordMesgs[0].heartRate).toBe(140);
    expect(m.recordMesgs[599].power).toBe(200);
  });

  it('workout with 3 laps and a pause', () => {
    const m = decode(encodeActivity(ride, mk(300, { stepEvery: 100, gapAt: 150 })));
    expect(m.lapMesgs).toHaveLength(3);
    expect(m.recordMesgs).toHaveLength(300);
    expect(m.sessionMesgs[0].numLaps).toBe(3);
    // start, stop, start, stop
    expect(m.eventMesgs.map((e: { eventType?: string }) => e.eventType)).toEqual(['start', 'stopAll', 'start', 'stopAll']);
    expect(m.sessionMesgs[0].totalElapsedTime).toBeGreaterThan(m.sessionMesgs[0].totalTimerTime);
  });

  it('handles empty HR', () => {
    const m = decode(encodeActivity(ride, mk(60, { noHr: true })));
    expect(m.recordMesgs[0].heartRate).toBeUndefined();
    expect(m.sessionMesgs[0].avgHeartRate).toBeUndefined();
  });

  it('handles no samples', () => {
    const m = decode(encodeActivity(ride, []));
    expect(m.activityMesgs).toHaveLength(1);
  });
});
