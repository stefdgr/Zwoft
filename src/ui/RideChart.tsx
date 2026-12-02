import { useEffect, useRef } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { avg, latest } from '../core/telemetry';
import { session } from '../recording/session';
import type { Sample } from '../recording/types';
import { ChartData } from './chartData';
import { fmtDuration } from './format';
import { useRaf } from './hooks';

const GRID = { stroke: '#2a3340', width: 1 };
const AXIS = { stroke: '#8a96a3', grid: GRID, ticks: GRID };
const RECENT_S = 600;
const MIN_SPAN_S = 120;
// Nice tick steps for the time axis (seconds).
const TIME_INCRS = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200];

const spline = uPlot.paths.spline?.();

interface Props {
  /** Live ride (follows the session) or a static sample list. */
  samples?: Sample[];
  recent?: boolean;
  /** Fill the host element's height (set by CSS) instead of using a fixed 240 px. */
  fill?: boolean;
}

/** Round up to a step, so the axis only changes in clean jumps (and rarely). */
const ceilTo = (v: number, step: number) => Math.ceil(v / step) * step;

/**
 * uPlot is created once. Live mode redraws every animation frame: the recorded 1 Hz samples plus
 * one "live head" point at the current fractional second (3 s power, latest HR), and an x-window
 * that slides continuously. Y ranges only grow, in round steps, so the chart never jumps.
 */
export function RideChart({ samples, recent = false, fill = false }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const data = useRef(new ChartData());
  const recentRef = useRef(recent);
  recentRef.current = recent;
  const staticRef = useRef(samples);
  staticRef.current = samples;
  const yMax = useRef({ power: 200, hr: 140 });
  const lastTick = useRef({ at: 0, s: 0 });

  const sizeOf = (el: HTMLElement) => ({
    width: Math.max(200, el.clientWidth - 16),
    height: fill ? Math.max(100, el.clientHeight - 16) : 240,
  });

  const growY = (power: (number | null)[], hr: (number | null)[]) => {
    const y = yMax.current;
    for (const p of power) if (p !== null && p * 1.1 > y.power) y.power = ceilTo(p * 1.1, 50);
    for (const h of hr) if (h !== null && h + 10 > y.hr) y.hr = ceilTo(h + 10, 10);
  };

  /** Draw. `head` = fractional seconds since the last recorded sample (live, running only). */
  const draw = (head?: number) => {
    const u = plot.current;
    if (!u) return;
    const d = data.current;
    const live = !staticRef.current;
    const [x, power, hr] = d.columns(live && recentRef.current ? RECENT_S + 2 : undefined);
    let tEnd = d.x.length ? (d.x[d.x.length - 1] as number) : 0;
    if (head !== undefined && d.x.length) {
      tEnd += head;
      x.push(tEnd);
      power.push(avg('power', 3000) ?? power[power.length - 1] ?? null);
      hr.push(latest.hr ?? hr[hr.length - 1] ?? null);
    }
    growY(power.slice(-2), hr.slice(-2));
    const span = live && recentRef.current ? RECENT_S : Math.max(MIN_SPAN_S, tEnd);
    const min = live ? Math.max(0, tEnd - span) : 0;
    const max = live ? Math.max(min + Math.min(span, MIN_SPAN_S), tEnd) : Math.max(tEnd, 1);
    u.batch(() => {
      u.setData([x, power, hr], false);
      u.setScale('x', { min, max });
      u.setScale('y', { min: 0, max: yMax.current.power });
      u.setScale('bpm', { min: 40, max: yMax.current.hr });
    });
  };

  const sync = () => {
    const d = data.current;
    d.sync(staticRef.current ?? session.samples);
    if (staticRef.current) yMax.current = { power: 200, hr: 140 };
    growY(d.power, d.hr);
  };

  useEffect(() => {
    const el = host.current!;
    const series = (label: string, scale: string, color: string, fillColor?: string) => ({
      label,
      scale,
      stroke: color,
      width: 2,
      fill: fillColor,
      paths: spline,
      points: { show: false },
      spanGaps: false,
    });
    const u = new uPlot(
      {
        ...sizeOf(el),
        legend: { show: false },
        cursor: { show: false },
        scales: { x: { time: false, auto: false }, y: { auto: false }, bpm: { auto: false } },
        axes: [
          {
            ...AXIS,
            incrs: TIME_INCRS,
            space: 70,
            values: (_u, v) => v.map((s) => fmtDuration(s)),
          },
          { ...AXIS, scale: 'y', size: 48 },
          { ...AXIS, scale: 'bpm', side: 1, grid: { show: false }, size: 48 },
        ],
        series: [
          {},
          series('Power', 'y', '#ffb020', 'rgba(255,176,32,0.12)'),
          series('HR', 'bpm', '#ff4d5e'),
        ],
      },
      [[], [], []],
      el,
    );
    plot.current = u;
    const ro = new ResizeObserver(() => u.setSize(sizeOf(el)));
    ro.observe(el);
    sync();
    draw();
    const off = staticRef.current
      ? undefined
      : session.subscribe((e) => {
          if (e !== 'tick') return;
          lastTick.current = { at: performance.now(), s: session.samples.length };
          sync();
        });
    return () => {
      off?.();
      ro.disconnect();
      u.destroy();
      plot.current = null;
    };
  }, []);

  useEffect(() => {
    sync();
    draw();
  }, [recent, samples]);

  // Live: slide smoothly every frame while running; a static chart only redraws on data changes.
  useRaf((now) => {
    if (staticRef.current) return;
    if (session.state !== 'running') {
      if (lastTick.current.at !== -1) {
        lastTick.current.at = -1; // draw the settled state once after pausing/finishing
        draw();
      }
      return;
    }
    if (lastTick.current.at <= 0) lastTick.current = { at: now, s: session.samples.length };
    const head = Math.min(1, Math.max(0, (now - lastTick.current.at) / 1000));
    draw(head);
  });

  return <div ref={host} className={`chart ${fill ? 'fill' : ''}`} data-testid="ride-chart" />;
}
