import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from './settings';
import { steadySpeed, VirtualBike } from './physics';

const P = DEFAULT_SETTINGS; // 75 + 9 = 84 kg
const kmh = (v: number) => v * 3.6;

describe('physics', () => {
  it('steady speed at 200 W flat is ~34-35.5 km/h', () => {
    const v = kmh(steadySpeed(200, 0, P));
    expect(v).toBeGreaterThan(34);
    expect(v).toBeLessThan(35.5);
  });
  it('integration converges to steady speed within 1 %', () => {
    const bike = new VirtualBike(() => P);
    for (let i = 0; i < 120; i++) bike.step(200, 0, 1);
    const target = steadySpeed(200, 0, P);
    expect(Math.abs(bike.speed - target) / target).toBeLessThan(0.01);
    expect(bike.distance).toBeGreaterThan(0);
  });
  it('coasts to a stop within 5 min at 0 W', () => {
    const bike = new VirtualBike(() => P);
    bike.reset(10, 0);
    for (let i = 0; i < 300; i++) bike.step(0, 0, 1);
    expect(bike.speed).toBe(0);
  });
  it('8 % at 250 W is ~9-12.5 km/h (spec formula gives 12.3)', () => {
    const v = kmh(steadySpeed(250, 8, P));
    expect(v).toBeGreaterThan(9);
    expect(v).toBeLessThan(12.5);
  });
});
