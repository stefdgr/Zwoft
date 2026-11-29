// Encoders for FTMS Control Point (0x2AD9) commands.

export const Op = {
  RequestControl: 0x00,
  Reset: 0x01,
  SetTargetResistance: 0x04,
  SetTargetPower: 0x05,
  StartOrResume: 0x07,
  StopOrPause: 0x08,
  SetSimulation: 0x11,
} as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function bytes(...parts: number[]): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(parts);
}

function s16(v: number): [number, number] {
  const x = clamp(Math.round(v), -32768, 32767) & 0xffff;
  return [x & 0xff, x >> 8];
}

export const requestControl = () => bytes(Op.RequestControl);
export const reset = () => bytes(Op.Reset);
export const startOrResume = () => bytes(Op.StartOrResume);
export const stop = () => bytes(Op.StopOrPause, 1);
export const pause = () => bytes(Op.StopOrPause, 2);

export const setTargetPower = (watts: number) => bytes(Op.SetTargetPower, ...s16(watts));

/** level in the trainer's resistance units (0.1 resolution), clamped to 0–25.5. */
export const setTargetResistance = (level: number) =>
  bytes(Op.SetTargetResistance, clamp(Math.round(level * 10), 0, 255));

export const setSimulation = (p: {
  grade: number;
  windSpeed?: number;
  crr?: number;
  cw?: number;
}) =>
  bytes(
    Op.SetSimulation,
    ...s16((p.windSpeed ?? 0) * 1000),
    ...s16(p.grade * 100),
    clamp(Math.round((p.crr ?? 0.004) * 10000), 0, 255),
    clamp(Math.round((p.cw ?? 0.51) * 100), 0, 255),
  );
