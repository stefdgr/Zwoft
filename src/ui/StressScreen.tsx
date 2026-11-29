import { useEffect, useRef, useState } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { getHrm, getTrainer, setHrm, setTrainer } from '../core/devices';
import { avg, latest, rate, resample } from '../core/telemetry';
import { SimHrm } from '../sim/simHrm';
import { SimTrainer } from '../sim/simTrainer';
import { useRaf, useTrainer } from './hooks';

const RATES = [1, 4, 10, 20, 50];
const WINDOWS = [1, 5, 10];
const CHART_POINTS = 300;
const TAU_MS = 150;

interface Bench {
  startTs: number;
  frames: number;
  worst: number;
  janky: number;
  latSum: number;
  latN: number;
  latMax: number;
  prevRate: number;
}

export function StressScreen() {
  const [rateHz, setRateHz] = useState(4);
  const [windowMin, setWindowMin] = useState(1);
  const [benchRunning, setBenchRunning] = useState(false);
  const [benchResult, setBenchResult] = useState<{ pass: boolean; text: string } | null>(null);

  const windowRef = useRef(windowMin);
  windowRef.current = windowMin;

  const tiles = {
    avg: useRef<HTMLDivElement>(null),
    power: useRef<HTMLDivElement>(null),
    cadence: useRef<HTMLDivElement>(null),
    hr: useRef<HTMLDivElement>(null),
  };
  const diag = {
    fps: useRef<HTMLSpanElement>(null),
    worst: useRef<HTMLSpanElement>(null),
    rate: useRef<HTMLSpanElement>(null),
    lat: useRef<HTMLSpanElement>(null),
    heap: useRef<HTMLSpanElement>(null),
    progress: useRef<HTMLSpanElement>(null),
  };
  const chartEl = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const chartData = useRef<(number | null)[][]>([
    new Array(CHART_POINTS).fill(0),
    new Array(CHART_POINTS).fill(null),
    new Array(CHART_POINTS).fill(null),
  ]);

  // per-frame mutable state (refs, not React state)
  const shown = useRef({ avg: 0, power: 0, cadence: 0, hr: 0, init: false });
  const frames = useRef<{ ts: number; dt: number }[]>([]);
  const lats = useRef<{ ts: number; v: number }[]>([]);
  const lastTs = useRef(0);
  const pendingT = useRef(0);
  const paintedT = useRef(0);
  const lastDiag = useRef(0);
  const bench = useRef<Bench | null>(null);

  // auto-attach simulators when nothing is active
  useEffect(() => {
    if (!getTrainer()) {
      const t = new SimTrainer();
      setTrainer(t);
      void t.connect();
    }
    if (!getHrm()) {
      const h = new SimHrm();
      setHrm(h);
      void h.connect();
    }
  }, []);

  // apply rate to the sim trainer
  useEffect(() => {
    const t = getTrainer();
    if (t instanceof SimTrainer) t.setRate(rateHz);
  }, [rateHz]);

  // chart: created once
  useEffect(() => {
    const el = chartEl.current!;
    const axis = { stroke: '#8a96a3', grid: { stroke: '#222a33' }, ticks: { stroke: '#222a33' } };
    const u = new uPlot(
      {
        width: el.clientWidth,
        height: 240,
        legend: { show: false },
        cursor: { show: false },
        scales: {
          x: { time: false, auto: false, range: () => [-windowRef.current * 60, 0] },
          p: { range: (_u, min, max) => [Math.min(0, min ?? 0), Math.max(100, max ?? 100)] },
          h: { range: (_u, min, max) => [Math.min(60, min ?? 60), Math.max(120, max ?? 120)] },
        },
        axes: [
          { ...axis, values: (_u, v) => v.map((x) => `${x}s`) },
          { ...axis, scale: 'p', size: 50 },
          { ...axis, scale: 'h', side: 1, size: 50, grid: { show: false } },
        ],
        series: [
          {},
          { label: 'Power', scale: 'p', stroke: '#ffb020', width: 2, points: { show: false } },
          { label: 'HR', scale: 'h', stroke: '#ff4d5e', width: 2, points: { show: false } },
        ],
      },
      chartData.current as uPlot.AlignedData,
      el,
    );
    plot.current = u;
    const ro = new ResizeObserver(() => u.setSize({ width: el.clientWidth, height: 240 }));
    ro.observe(el);
    return () => {
      ro.disconnect();
      u.destroy();
      plot.current = null;
    };
  }, []);

  useRaf((ts) => {
    const now = performance.now();
    const dt = lastTs.current ? ts - lastTs.current : 0;
    lastTs.current = ts;

    // latency: sample painted in previous frame is visible at this frame's vsync
    if (pendingT.current) {
      const lat = ts - pendingT.current;
      lats.current.push({ ts, v: lat });
      const b = bench.current;
      if (b) {
        b.latSum += lat;
        b.latN++;
        b.latMax = Math.max(b.latMax, lat);
      }
      pendingT.current = 0;
    }
    if (dt > 0) {
      frames.current.push({ ts, dt });
      const b = bench.current;
      if (b) {
        b.frames++;
        b.worst = Math.max(b.worst, dt);
        if (dt > 50) b.janky++;
      }
    }
    while (frames.current.length && frames.current[0]!.ts < ts - 5000) frames.current.shift();
    while (lats.current.length && lats.current[0]!.ts < ts - 5000) lats.current.shift();

    // tweened tiles
    const s = shown.current;
    const k = dt > 0 ? 1 - Math.exp(-dt / TAU_MS) : 1;
    const target = {
      avg: avg('power', 3000, now),
      power: latest.power,
      cadence: latest.cadence,
      hr: latest.hr,
    };
    const set = (key: 'avg' | 'power' | 'cadence' | 'hr') => {
      const tv = target[key];
      const el = tiles[key].current;
      if (tv === null || !el) return;
      s[key] = s.init ? s[key] + (tv - s[key]) * k : tv;
      el.textContent = String(Math.round(s[key]));
    };
    set('avg');
    set('power');
    set('cadence');
    set('hr');
    s.init = target.avg !== null;
    if (latest.tPower > paintedT.current) {
      paintedT.current = latest.tPower;
      pendingT.current = latest.tPower;
    }

    // chart
    const u = plot.current;
    if (u) {
      const d = chartData.current as (number | null)[][] &
        [number[], (number | null)[], (number | null)[]];
      const winMs = windowRef.current * 60_000;
      for (let i = 0; i < CHART_POINTS; i++)
        d[0][i] = (-winMs / 1000) * (1 - i / (CHART_POINTS - 1));
      resample('power', now, winMs, d[1]);
      resample('hr', now, winMs, d[2]);
      u.setData(d as uPlot.AlignedData, true);
    }

    // diagnostics (4 Hz text updates)
    if (ts - lastDiag.current > 250) {
      lastDiag.current = ts;
      const fr = frames.current;
      let n = 0;
      let worst = 0;
      for (const f of fr) {
        if (f.ts > ts - 1000) n++;
        worst = Math.max(worst, f.dt);
      }
      const l = lats.current;
      let ls = 0;
      let lm = 0;
      for (const x of l) {
        ls += x.v;
        lm = Math.max(lm, x.v);
      }
      const put = (r: React.RefObject<HTMLSpanElement | null>, v: string) => {
        if (r.current) r.current.textContent = v;
      };
      put(diag.fps, n.toString());
      put(diag.worst, worst.toFixed(1));
      put(diag.rate, rate('power', now).toFixed(1));
      put(diag.lat, l.length ? `${(ls / l.length).toFixed(1)} / ${lm.toFixed(1)}` : '–');
      const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      put(diag.heap, mem ? `${(mem.usedJSHeapSize / 1048576).toFixed(1)} MB` : 'n/a');
      const b = bench.current;
      if (b) {
        const el = (ts - b.startTs) / 1000;
        put(diag.progress, `${el.toFixed(0)} / 60 s`);
        if (el >= 60) finishBench(ts);
      }
    }
  });

  const finishBench = (ts: number) => {
    const b = bench.current;
    if (!b) return;
    bench.current = null;
    const el = (ts - b.startTs) / 1000;
    const fps = b.frames / el;
    const lat = b.latN ? b.latSum / b.latN : Infinity;
    // One GC hitch in a minute is invisible; repeated stutter is not.
    const pass = fps >= 55 && b.janky <= 3 && b.worst < 100 && lat < 40;
    setBenchResult({
      pass,
      text: `${pass ? 'PASS' : 'FAIL'} — avg FPS ${fps.toFixed(1)} (≥55), frames >50 ms: ${b.janky} (≤3), worst frame ${b.worst.toFixed(1)} ms (<100), avg latency ${lat.toFixed(1)} ms (<40), max latency ${b.latMax.toFixed(1)} ms`,
    });
    setRateHz(b.prevRate);
    setBenchRunning(false);
    if (diag.progress.current) diag.progress.current.textContent = '';
  };

  const startBench = () => {
    setBenchResult(null);
    setBenchRunning(true);
    bench.current = {
      startTs: lastTs.current || performance.now(),
      frames: 0,
      worst: 0,
      janky: 0,
      latSum: 0,
      latN: 0,
      latMax: 0,
      prevRate: rateHz,
    };
    setRateHz(50);
  };

  const { device } = useTrainer();
  const isSim = device instanceof SimTrainer;
  return (
    <div className="stress">
      <div className="row controls">
        <span className="muted">Sensor rate</span>
        {RATES.map((r) => (
          <button
            key={r}
            className={r === rateHz ? 'sel' : ''}
            disabled={!isSim || benchRunning}
            onClick={() => setRateHz(r)}
          >
            {r} Hz
          </button>
        ))}
        <span className="muted">Chart</span>
        {WINDOWS.map((w) => (
          <button key={w} className={w === windowMin ? 'sel' : ''} onClick={() => setWindowMin(w)}>
            {w} min
          </button>
        ))}
      </div>

      <div className="tiles">
        <div className="tile power">
          <div ref={tiles.avg} className="big" data-testid="tile-avg">
            –
          </div>
          <small>power 3 s avg (W)</small>
        </div>
        <div className="tile power">
          <div ref={tiles.power} className="big">
            –
          </div>
          <small>power (W)</small>
        </div>
        <div className="tile cadence">
          <div ref={tiles.cadence} className="big">
            –
          </div>
          <small>cadence (rpm)</small>
        </div>
        <div className="tile hr">
          <div ref={tiles.hr} className="big">
            –
          </div>
          <small>heart rate (bpm)</small>
        </div>
      </div>

      <div ref={chartEl} className="chart" />

      <div className="diag" data-testid="diagnostics">
        <div>
          FPS{' '}
          <span ref={diag.fps} data-testid="fps">
            –
          </span>
        </div>
        <div>
          Worst frame (5 s){' '}
          <span ref={diag.worst} data-testid="worst">
            –
          </span>{' '}
          ms
        </div>
        <div>
          Sensor updates/s <span ref={diag.rate}>–</span>
        </div>
        <div>
          Latency avg / max <span ref={diag.lat}>–</span> ms
        </div>
        <div>
          JS heap <span ref={diag.heap}>–</span>
        </div>
      </div>

      <div className="row">
        <button onClick={startBench} disabled={benchRunning || !isSim}>
          Run 60 s benchmark
        </button>
        <span ref={diag.progress} className="muted" />
      </div>
      {benchResult && (
        <p className={benchResult.pass ? 'pass' : 'fail'} data-testid="bench-result">
          {benchResult.text}
        </p>
      )}
    </div>
  );
}
