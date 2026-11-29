import { useMemo } from 'react';
import { powerZone } from '../core/zones';
import { flatten, totalDuration, type Workout } from '../workout/model';

interface Props {
  workout: Workout;
  ftp: number;
  /** Extra classes (sizing is done in CSS). */
  className?: string;
  /** Live elements, positioned by the caller's rAF loop (x/width in 0..1000 units). */
  highlightRef?: (el: SVGRectElement | null) => void;
  cursorRef?: (el: SVGLineElement | null) => void;
  /** Draw a dashed 100 % FTP line. */
  ftpLine?: boolean;
}

export const VIEW_W = 1000;
const VIEW_H = 100;

/** Workout profile: one bar/trapezoid per step, coloured by power zone. */
export function ProfileSvg({ workout, ftp, className, highlightRef, cursorRef, ftpLine }: Props) {
  const shapes = useMemo(() => {
    const steps = flatten(workout);
    const total = Math.max(1, totalDuration(workout));
    const k = workout.absoluteWatts ? 1 / ftp : 1;
    const peak = Math.max(1.2, ...steps.map((s) => Math.max(s.from, s.to) * k)) * 1.05;
    const y = (f: number) => VIEW_H - (Math.min(f, peak) / peak) * VIEW_H;
    return {
      peak,
      ftpY: y(1),
      items: steps.map((s, i) => {
        const x0 = (s.start / total) * VIEW_W;
        const x1 = ((s.start + s.duration) / total) * VIEW_W;
        const a = s.from * k;
        const b = s.to * k;
        const zone = s.free ? 0 : powerZone(((a + b) / 2) * 100, 100);
        const yy = s.free ? y(0.4) : 0;
        const d = s.free
          ? `M${x0},${VIEW_H}V${yy}H${x1}V${VIEW_H}Z`
          : `M${x0},${VIEW_H}V${y(a)}L${x1},${y(b)}V${VIEW_H}Z`;
        return { i, d, zone };
      }),
    };
  }, [workout, ftp]);

  return (
    <svg
      className={`profile ${className ?? ''}`}
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`${workout.name} profile`}
    >
      {highlightRef && (
        <rect ref={highlightRef} className="profile-hl" x="0" y="0" width="0" height={VIEW_H} />
      )}
      {shapes.items.map((s) => (
        <path key={s.i} d={s.d} className={`profile-bar pz${s.zone}`} />
      ))}
      {ftpLine && (
        <line
          x1="0"
          x2={VIEW_W}
          y1={shapes.ftpY}
          y2={shapes.ftpY}
          className="profile-ftp"
          vectorEffect="non-scaling-stroke"
        />
      )}
      {cursorRef && (
        <line
          ref={cursorRef}
          className="profile-cursor"
          x1="0"
          x2="0"
          y1="0"
          y2={VIEW_H}
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  );
}
