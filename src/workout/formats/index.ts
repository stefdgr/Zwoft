import { parseErg } from './erg';
import { parseMrc } from './mrc';
import type { ParseResult } from './types';
import { parseZwo } from './zwo';

export type { ParseResult };
export { parseZwo, serializeZwo } from './zwo';
export { parseErg } from './erg';
export { parseMrc } from './mrc';

export const IMPORT_ACCEPT = '.zwo,.erg,.mrc';

export async function importWorkoutFile(file: File): Promise<ParseResult> {
  const m = /^(.*)\.([^.]+)$/.exec(file.name);
  const base = m?.[1] ?? file.name;
  const ext = (m?.[2] ?? '').toLowerCase();
  const text = await file.text();
  let res: ParseResult;
  switch (ext) {
    case 'zwo':
      res = parseZwo(text);
      break;
    case 'erg':
      res = parseErg(text, base);
      break;
    case 'mrc':
      res = parseMrc(text, base);
      break;
    default:
      throw new Error(`Unsupported file type: .${ext}`);
  }
  if (res.workout.name === 'Imported workout') res.workout.name = base;
  res.workout.source = 'import';
  return res;
}
