const T = [
  0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800, 0xb401,
  0x5000, 0x9c01, 0x8801, 0x4400,
];

/** FIT CRC-16 (nibble table). Pass a previous crc to continue. */
export function fitCrc(bytes: ArrayLike<number>, crc = 0, start = 0, end = bytes.length): number {
  let c = crc;
  for (let i = start; i < end; i++) {
    const b = bytes[i] as number;
    let t = T[c & 15] as number;
    c = (c >> 4) & 0x0fff;
    c = c ^ t ^ (T[b & 15] as number);
    t = T[c & 15] as number;
    c = (c >> 4) & 0x0fff;
    c = c ^ t ^ (T[(b >> 4) & 15] as number);
  }
  return c;
}
