import { describe, expect, it } from 'vitest';
import { parseErg } from './erg';
import { parseMrc } from './mrc';

const ERG = `[COURSE HEADER]\r
DESCRIPTION = Test\r
FILE NAME = My Erg\r
FTP = 200\r
MINUTES WATTS\r
[END COURSE HEADER]\r
[COURSE DATA]\r
0.00 100\r
5.00 100\r
5.00 200\r
10.00 200\r
15.00 120\r
[END COURSE DATA]\r
[COURSE TEXT]\r
30\tHello\t5\r
[END COURSE TEXT]\r
`;

describe('parseErg', () => {
  it('builds steady/ramp segments, drops step changes, scales by FTP (CRLF)', () => {
    const { workout, warnings } = parseErg(ERG, 'fallback');
    expect(warnings).toEqual([]);
    expect(workout.name).toBe('My Erg');
    expect(workout.description).toBe('Test');
    expect(workout.absoluteWatts).toBeUndefined();
    expect(workout.blocks).toEqual([
      { type: 'steady', duration: 300, power: 0.5 },
      { type: 'steady', duration: 300, power: 1 },
      { type: 'ramp', duration: 300, from: 1, to: 0.6 },
    ]);
    expect(workout.messages).toEqual([{ at: 30, text: 'Hello' }]);
    expect(workout.source).toBe('import');
  });
  it('without FTP uses absolute watts and the fallback name', () => {
    const { workout, warnings } = parseErg(
      '[COURSE HEADER]\nMINUTES WATTS\n[END COURSE HEADER]\n[COURSE DATA]\n0 150\n2 150\n[END COURSE DATA]',
      'file',
    );
    expect(workout.absoluteWatts).toBe(true);
    expect(workout.name).toBe('file');
    expect(workout.blocks).toEqual([{ type: 'steady', duration: 120, power: 150 }]);
    expect(warnings.length).toBe(1);
  });
});

describe('parseMrc', () => {
  it('converts percent to fractions', () => {
    const { workout } = parseMrc(
      '[COURSE HEADER]\nMINUTES PERCENT\n[END COURSE HEADER]\n[COURSE DATA]\n0 50\n10 75\n10 90\n12 90\n[END COURSE DATA]',
      'm',
    );
    expect(workout.absoluteWatts).toBeUndefined();
    expect(workout.blocks).toEqual([
      { type: 'ramp', duration: 600, from: 0.5, to: 0.75 },
      { type: 'steady', duration: 120, power: 0.9 },
    ]);
  });
});
