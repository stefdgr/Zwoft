import { parseCourse } from './erg';
import type { ParseResult } from './types';

export const parseMrc = (text: string, fallbackName: string): ParseResult =>
  parseCourse(text, fallbackName, true);
