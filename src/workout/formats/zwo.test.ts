import { describe, expect, it } from 'vitest';
import { parseZwo, serializeZwo } from './zwo';
import sampleZwo from './__fixtures__/sample.zwo?raw';

const XML = `<workout_file>
  <name>T</name><description>D</description><author>A</author><sportType>bike</sportType>
  <workout>
    <Warmup Duration="300" PowerLow="0.4" PowerHigh="0.7"/>
    <Cooldown Duration="120" PowerLow="0.7" PowerHigh="0.4"/>
    <SteadyState Duration="60" PowerLow="0.8" PowerHigh="1.0" Cadence="90">
      <textevent timeoffset="5" message="Go &amp; push"/>
    </SteadyState>
    <IntervalsT Repeat="2" OnDuration="30" OffDuration="30" OnPower="1.2" OffPower="0.5" CadenceResting="80"/>
    <FreeRide Duration="30"/>
    <Mystery Duration="5"/>
  </workout>
</workout_file>`;

describe('zwo', () => {
  it('parses all block types, messages and warnings', () => {
    const { workout, warnings } = parseZwo(XML);
    expect(workout.name).toBe('T');
    expect(workout.blocks.map((b) => b.type)).toEqual([
      'ramp',
      'ramp',
      'steady',
      'intervals',
      'free',
    ]);
    expect(workout.blocks[1]).toMatchObject({ from: 0.7, to: 0.4 });
    expect(workout.blocks[2]).toMatchObject({ power: 0.9, cadence: 90 });
    expect(workout.messages).toEqual([{ at: 425, text: 'Go & push' }]);
    expect(warnings).toHaveLength(1);
  });
  it('rejects non-bike sport', () => {
    expect(() => parseZwo('<workout_file><sportType>run</sportType></workout_file>')).toThrow();
  });
  it('round-trips through the serialiser', () => {
    const a = parseZwo(XML).workout;
    const b = parseZwo(serializeZwo(a)).workout;
    expect({ ...b, id: a.id, source: a.source }).toEqual(a);
  });
});

describe('zwo edge cases', () => {
  it('handles XML declaration, comments, single quotes and > inside attributes', () => {
    const { workout } = parseZwo(`<?xml version="1.0"?>
<!-- exported -->
<workout_file><name>A &gt; B</name><workout>
  <SteadyState Duration='60' Power='0.5'><textevent timeoffset="0" message="a > b"/></SteadyState>
</workout></workout_file>`);
    expect(workout.name).toBe('A > B');
    expect(workout.blocks).toEqual([{ type: 'steady', duration: 60, power: 0.5 }]);
    expect(workout.messages).toEqual([{ at: 0, text: 'a > b' }]);
  });
  it('rejects malformed XML', () => {
    expect(() => parseZwo('<workout_file><workout></workout_file>')).toThrow(/valid/);
  });
  it('parses the bundled fixture', () => {
    expect(parseZwo(sampleZwo).workout.blocks.length).toBeGreaterThan(0);
  });
});
