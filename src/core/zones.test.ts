import { describe, expect, it } from 'vitest';
import { hrZone, powerZone } from './zones';

describe('zones', () => {
  it('power zones', () => {
    expect([100, 150, 200, 250, 290, 400].map((w) => powerZone(w, 250))).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
  });
  it('hr zones', () => {
    expect([100, 120, 140, 160, 180].map((h) => hrZone(h, 190))).toEqual([1, 2, 3, 4, 5]);
  });
});
