import { useEffect, useRef } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { session } from '../recording/session';
import type { Sample } from '../recording/types';
import { ChartData } from './chartData';
import { fmtDuration } from './format';

const GRID = { stroke: '#2a3340', width: 1 };
const AXIS = { stroke: '#8a96a3', grid: GRID, ticks: GRID };

interface Props {
  /** Live ride (follows the session) or a static sample list. */
  samples?: Sample[];
  recent?: boolean;
  /** Fill the host element's height (set by CSS) instead of using a fixed 240 px. */
  fill?: boolean;
}

/** uPlot is created once; data is pushed with setData (once per tick when live). */
export function RideChart({ samples, recent = false, fill = false }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const data = useRef(new ChartData());
  const recentRef = useRef(recent);
  recentRef.current = recent;
  const staticRef = useRef(samples);
  staticRef.current = samples;

  const sizeOf = (el: HTMLElement) => ({
    width: Math.max(200, el.clientWidth - 16),
    height: fill ? Math.max(100, el.clientHeight - 16) : 240,
  });

  const update = () => {
    const d = data.current;
    d.sync(staticRef.current ?? session.samples);
    plot.current?.setData(d.columns(recentRef.current ? 600 : undefined));
  };

  useEffect(() => {
    const el = host.current!;
    const u = new uPlot(
      {
        ...sizeOf(el),
        legend: { show: false },
        cursor: { show: false },
        scales: {
          x: { time: false },
          bpm: { range: (_u, lo, hi) => [Math.min(lo, 60), Math.max(hi, 120)] },
        },
        axes: [
          { ...AXIS, values: (_u, v) => v.map((s) => fmtDuration(s)) },
          { ...AXIS, scale: 'y', size: 48 },
          { ...AXIS, scale: 'bpm', side: 1, grid: { show: false }, size: 48 },
        ],
        series: [
          {},
          { label: 'Power', scale: 'y', stroke: '#ffb020', width: 2, spanGaps: false },
          { label: 'HR', scale: 'bpm', stroke: '#ff4d5e', width: 2, spanGaps: false },
        ],
      },
      [[], [], []],
      el,
    );
    plot.current = u;
    const ro = new ResizeObserver(() => u.setSize(sizeOf(el)));
    ro.observe(el);
    update();
    const off = staticRef.current ? undefined : session.subscribe((e) => e === 'tick' && update());
    return () => {
      off?.();
      ro.disconnect();
      u.destroy();
      plot.current = null;
    };
  }, []);

  useEffect(update, [recent, samples]);

  return <div ref={host} className={`chart ${fill ? 'fill' : ''}`} data-testid="ride-chart" />;
}
