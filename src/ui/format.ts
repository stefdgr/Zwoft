export function fmtDuration(totalS: number): string {
  const s = Math.max(0, Math.floor(totalS));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}

export const fmtKm = (m: number): string => (m / 1000).toFixed(2);
export const fmtKmh = (ms: number): string => (ms * 3.6).toFixed(1);
export const fmtDate = (ts: number): string =>
  new Date(ts).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export const fmtOpt = (v: number | undefined, digits = 0): string =>
  v === undefined ? '–' : v.toFixed(digits);

/** "mm:ss" (or "h:mm:ss") → seconds; a bare number is minutes. NaN when invalid. */
export function parseDuration(text: string): number {
  const t = text.trim();
  if (!t) return NaN;
  const parts = t.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return NaN;
  if (parts.length === 1) return Math.round(parts[0]! * 60);
  if (parts.length === 2) return Math.round(parts[0]! * 60 + parts[1]!);
  if (parts.length === 3) return Math.round(parts[0]! * 3600 + parts[1]! * 60 + parts[2]!);
  return NaN;
}
