/** Coggan power zone 1-6 from % FTP boundaries (<55, 55-75, 76-90, 91-105, 106-120, >120). */
export function powerZone(power: number, ftp: number): number {
  const pct = (power / ftp) * 100;
  if (pct < 55) return 1;
  if (pct <= 75) return 2;
  if (pct <= 90) return 3;
  if (pct <= 105) return 4;
  if (pct <= 120) return 5;
  return 6;
}

/** HR zone 1-5 from % max HR (<60, 60-70, 70-80, 80-90, >90). */
export function hrZone(hr: number, maxHr: number): number {
  const pct = (hr / maxHr) * 100;
  if (pct < 60) return 1;
  if (pct < 70) return 2;
  if (pct < 80) return 3;
  if (pct <= 90) return 4;
  return 5;
}
