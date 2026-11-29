import { fitCrc } from './crc';

export const BaseType = {
  enum: 0x00,
  uint8: 0x02,
  sint16: 0x83,
  uint16: 0x84,
  uint32: 0x86,
  uint32z: 0x8c,
} as const;
export type BaseTypeName = keyof typeof BaseType;

export interface FieldDef {
  num: number;
  type: BaseTypeName;
}

const SIZE: Record<BaseTypeName, number> = {
  enum: 1,
  uint8: 1,
  sint16: 2,
  uint16: 2,
  uint32: 4,
  uint32z: 4,
};
const INVALID: Record<BaseTypeName, number> = {
  enum: 0xff,
  uint8: 0xff,
  sint16: 0x7fff,
  uint16: 0xffff,
  uint32: 0xffffffff,
  uint32z: 0,
};

/** FIT epoch (1989-12-31) offset from unix epoch, seconds. */
export const FIT_EPOCH_OFFSET = 631065600;
export const fitTime = (epochMs: number): number => Math.floor(epochMs / 1000) - FIT_EPOCH_OFFSET;

export class FitWriter {
  private bytes: number[] = [];
  private defs = new Map<number, string>();

  /** Write a data message; (re)emits the definition only when the local type's field set changes. */
  message(local: number, globalNum: number, fields: FieldDef[], values: (number | undefined)[]): void {
    const sig = `${globalNum}:${fields.map((f) => `${f.num}.${f.type}`).join(',')}`;
    if (this.defs.get(local) !== sig) {
      this.defs.set(local, sig);
      this.bytes.push(0x40 | local, 0, 0, globalNum & 0xff, globalNum >> 8, fields.length);
      for (const f of fields) this.bytes.push(f.num, SIZE[f.type], BaseType[f.type]);
    }
    this.bytes.push(local);
    fields.forEach((f, i) => {
      const v = values[i];
      const n = v === undefined || !Number.isFinite(v) ? INVALID[f.type] : Math.round(v);
      for (let b = 0; b < SIZE[f.type]; b++) this.bytes.push(Math.floor(n / 2 ** (8 * b)) & 0xff);
    });
  }

  finish(): Uint8Array {
    const size = this.bytes.length;
    const out = new Uint8Array(14 + size + 2);
    const dv = new DataView(out.buffer);
    out[0] = 14;
    out[1] = 0x20;
    dv.setUint16(2, 2132, true);
    dv.setUint32(4, size, true);
    out.set([0x2e, 0x46, 0x49, 0x54], 8); // ".FIT"
    dv.setUint16(12, fitCrc(out, 0, 0, 12), true);
    out.set(this.bytes, 14);
    dv.setUint16(14 + size, fitCrc(out, 0, 0, 14 + size), true);
    return out;
  }
}
