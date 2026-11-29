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
