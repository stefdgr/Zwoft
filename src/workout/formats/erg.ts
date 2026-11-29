import { newWorkoutId, type Block, type Workout } from '../model';
import type { ParseResult } from './types';

/** Shared .erg (MINUTES WATTS) / .mrc (MINUTES PERCENT) parser. */
export function parseCourse(text: string, fallbackName: string, percent: boolean): ParseResult {
  const warnings: string[] = [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let section: 'none' | 'header' | 'data' | 'text' = 'none';
  let ftp: number | undefined;
  let name = '';
  let description: string | undefined;
  const pts: [number, number][] = [];
  const messages: { at: number; text: string }[] = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const up = line.toUpperCase();
    if (up === '[COURSE HEADER]') section = 'header';
    else if (up === '[COURSE DATA]') section = 'data';
    else if (up === '[COURSE TEXT]') section = 'text';
    else if (up.startsWith('[END')) section = 'none';
    else if (section === 'header') {
      const m = /^([A-Z ]+?)\s*=\s*(.*)$/i.exec(line);
      if (!m) continue;
      const key = m[1]!.toUpperCase();
      const val = m[2]!.trim();
      if (key === 'FTP') ftp = Number(val) || undefined;
      else if (key === 'DESCRIPTION') description = val || undefined;
      else if (key === 'FILE NAME') name = val;
    } else if (section === 'data') {
      const p = line.split(/\s+/).map(Number);
      if (p.length >= 2 && p.every((n) => Number.isFinite(n))) pts.push([p[0]!, p[1]!]);
      else warnings.push(`Skipped data line: ${line}`);
    } else if (section === 'text') {
      const p = raw.split('\t');
      const at = Number(p[0]);
      if (p.length >= 2 && Number.isFinite(at) && p[1]!.trim())
        messages.push({ at, text: p[1]!.trim() });
    }
  }

  const useFtp = !percent && ftp ? ftp : undefined;
  const absolute = !percent && !useFtp;
  const conv = (v: number) => (percent ? v / 100 : useFtp ? v / useFtp : v);
  const blocks: Block[] = [];
  for (let i = 1; i < pts.length; i++) {
    const [t0, p0] = pts[i - 1]!;
    const [t1, p1] = pts[i]!;
    const duration = Math.round((t1 - t0) * 60);
    if (duration <= 0) continue; // step change
    blocks.push(
      p0 === p1
        ? { type: 'steady', duration, power: conv(p0) }
        : { type: 'ramp', duration, from: conv(p0), to: conv(p1) },
    );
  }
  if (!blocks.length) warnings.push('No workout segments found');
  if (absolute) warnings.push('No FTP in file: powers are absolute watts');
  const workout: Workout = {
    id: newWorkoutId(),
    name: name || fallbackName,
    description,
    source: 'import',
    absoluteWatts: absolute || undefined,
    blocks,
    messages: messages.length ? messages : undefined,
  };
  return { workout, warnings };
}

export const parseErg = (text: string, fallbackName: string): ParseResult =>
  parseCourse(text, fallbackName, false);
