import { useEffect, useReducer, useRef, useState } from 'react';
import { getTrainer, setTrainer } from '../core/devices';
import { getSettings } from '../core/settings';
import { avg, latest } from '../core/telemetry';
import { hrZone, powerZone } from '../core/zones';
import { FtmsTrainer } from '../ble/ftmsTrainer';
import { SimTrainer } from '../sim/simTrainer';
import { session } from '../recording/session';
import { wakeLockSupported } from '../recording/wakeLock';
import { fmtDuration, fmtKm, fmtKmh } from './format';
import { BT_UNAVAILABLE, connectError, useHrm, useRaf, useTrainer } from './hooks';
import { ConfirmDialog } from './Modal';
import { RideChart } from './RideChart';
import { go } from './useHashRoute';

type TileRefs = Record<string, HTMLElement | null>;

function put(el: HTMLElement | null | undefined, text: string): void {
  if (el && el.textContent !== text) el.textContent = text;
}
function zone(el: HTMLElement | null | undefined, z: number | null): void {
  if (!el) return;
  const v = z === null ? '' : String(z);
  if ((el.dataset.zone ?? '') !== v) {
    if (v) el.dataset.zone = v;
    else delete el.dataset.zone;
  }
}

function useSessionState() {
  const [, force] = useReducer((n: number) => n + 1, 0);
  useEffect(() => session.subscribe((e) => e === 'state' && force()), []);
  return { state: session.state, autoPaused: session.autoPaused };
}

function useFree() {
  const [, force] = useReducer((n: number) => n + 1, 0);
  useEffect(() => session.free.subscribe(force), []);
  return session.free;
}

const SMALL_TILES = [
  ['time', 'Time', '0:00'],
  ['distance', 'Distance · km', '0.00'],
  ['speed', 'Speed · km/h', '0.0'],
  ['avg', 'Avg power · W', '–'],
  ['np', 'NP · W', '–'],
  ['kj', 'Energy · kJ', '0'],
] as const;

export function RideScreen() {
  const { state, autoPaused } = useSessionState();
  const { device: trainer, state: tState } = useTrainer();
  const { state: hState } = useHrm();
  const free = useFree();
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [recent, setRecent] = useState(true);
  const [msg, setMsg] = useState('');
  const refs = useRef<TileRefs>({});
  const reg = (k: string) => (el: HTMLElement | null) => {
    refs.current[k] = el;
  };

  const caps = trainer?.capabilities;
  const canSim = !!caps?.sim;
  const canErg = !!caps?.erg;
  useEffect(() => {
    if (trainer && canErg && !canSim && session.free.mode !== 'erg') session.free.setMode('erg');
  }, [trainer, canErg, canSim]);

  useRaf(() => {
    const r = refs.current;
    const now = performance.now();
    const st = getSettings();
    const p = avg('power', 3000, now);
    put(r.power, p === null ? '–' : String(Math.round(p)));
    zone(r.powerTile, p === null ? null : powerZone(p, st.ftp));
    const hrOk = latest.hr !== null && now - latest.tHr <= 5000;
    put(r.hr, hrOk ? String(Math.round(latest.hr!)) : '–');
    zone(r.hrTile, hrOk ? hrZone(latest.hr!, st.maxHr) : null);
    const cadOk = latest.cadence !== null && now - latest.tCadence <= 3000;
    put(r.cadence, cadOk ? String(Math.round(latest.cadence!)) : '–');
    const m = session.live;
    put(r.time, fmtDuration(session.movingS));
    put(r.distance, fmtKm(session.bike.distance));
    put(r.speed, fmtKmh(session.bike.speed));
    put(r.avg, m.avgPower === undefined ? '–' : String(Math.round(m.avgPower)));
    put(r.np, m.np === undefined ? '–' : String(Math.round(m.np)));
    put(r.kj, String(Math.round(m.kj)));
  });

  const connectReal = async () => {
    setMsg('');
    if (!navigator.bluetooth) return setMsg(BT_UNAVAILABLE);
    try {
      await getTrainer()?.disconnect();
      setTrainer(await FtmsTrainer.connect());
    } catch (e) {
      setMsg(connectError(e) ?? 'No device selected');
    }
  };
  const useSim = async () => {
    setMsg('');
    await getTrainer()?.disconnect();
    const sim = new SimTrainer();
    setTrainer(sim);
    await sim.connect();
  };

  const active = state === 'running' || state === 'paused';
  const reconnecting = tState === 'reconnecting' || hState === 'reconnecting';
  const showControls = active && !!trainer && (canSim || canErg);
  const ergMode = free.mode === 'erg';

  return (
    <div className="ride" data-testid="ride-screen">
      {reconnecting && (
        <div className="banner" role="status">
          Reconnecting {tState === 'reconnecting' ? 'trainer' : 'heart-rate monitor'}…
        </div>
      )}
      {!wakeLockSupported() && (
        <span className="chip">Screen may sleep (wake lock unavailable)</span>
      )}
      {state === 'paused' && (
        <span className="chip" data-testid="paused-chip">
          {autoPaused ? 'Auto-paused — pedal to resume' : 'Paused'}
        </span>
      )}

      <div className="ride-tiles">
        <div className="tile power big-tile" ref={reg('powerTile')}>
          <small>Power (3 s) · W</small>
          <div className="big" ref={reg('power')} data-testid="tile-power">
            –
          </div>
        </div>
        <div className="tile hr big-tile" ref={reg('hrTile')}>
          <small>Heart rate · bpm</small>
          <div className="big" ref={reg('hr')} data-testid="tile-hr">
            –
          </div>
        </div>
        <div className="tile cadence big-tile">
          <small>Cadence · rpm</small>
          <div className="big" ref={reg('cadence')} data-testid="tile-cadence">
            –
          </div>
        </div>
        {SMALL_TILES.map(([k, label, init]) => (
          <div className="tile small-tile" key={k}>
            <small>{label}</small>
            <div className="mid" ref={reg(k)} data-testid={`tile-${k}`}>
              {init}
            </div>
          </div>
        ))}
      </div>

      {!trainer && !active && (
        <div className="card row" data-testid="connect-inline">
          <span className="muted">No trainer connected.</span>
          <button onClick={connectReal}>Connect trainer</button>
          <button onClick={useSim}>Use simulator</button>
          {msg && <span className="muted">{msg}</span>}
        </div>
      )}

      <div className="controls">
        {!active ? (
          <button className="sel ctl" onClick={() => session.start({ mode: 'free' })}>
            Start
          </button>
        ) : (
          <>
            {state === 'running' ? (
              <button className="ctl" onClick={() => session.pause()}>
                Pause
              </button>
            ) : (
              <button className="sel ctl" onClick={() => session.resume()}>
                Resume
              </button>
            )}
            <button className="danger ctl" onClick={() => setConfirmFinish(true)}>
              Finish
            </button>
          </>
        )}
        {showControls && canSim && canErg && (
          <span className="seg">
            <button className={`ctl ${!ergMode ? 'sel' : ''}`} onClick={() => free.setMode('sim')}>
              SIM
            </button>
            <button className={`ctl ${ergMode ? 'sel' : ''}`} onClick={() => free.setMode('erg')}>
              ERG
            </button>
          </span>
        )}
        {showControls && canSim && !ergMode && (
          <span className="seg" data-testid="grade-controls">
            <button className="ctl" aria-label="Grade down" onClick={() => free.adjustGrade(-0.5)}>
              −
            </button>
            <span className="readout">{free.grade.toFixed(1)} %</span>
            <button className="ctl" aria-label="Grade up" onClick={() => free.adjustGrade(0.5)}>
              +
            </button>
          </span>
        )}
        {showControls && canErg && ergMode && (
          <span className="seg" data-testid="erg-controls">
            <button className="ctl" onClick={() => free.adjustTarget(-25)}>
              −25
            </button>
            <button className="ctl" onClick={() => free.adjustTarget(-5)}>
              −5
            </button>
            <span className="readout">{free.target} W</span>
            <button className="ctl" onClick={() => free.adjustTarget(5)}>
              +5
            </button>
            <button className="ctl" onClick={() => free.adjustTarget(25)}>
              +25
            </button>
          </span>
        )}
      </div>

      <div className="row chart-toggle">
        <button className={recent ? 'sel' : ''} onClick={() => setRecent(true)}>
          Last 10 min
        </button>
        <button className={!recent ? 'sel' : ''} onClick={() => setRecent(false)}>
          Whole ride
        </button>
      </div>
      <RideChart recent={recent} />

      {confirmFinish && (
        <ConfirmDialog
          title="Finish ride?"
          text="The ride will be saved and you can review it on the summary screen."
          confirmLabel="Finish"
          onCancel={() => setConfirmFinish(false)}
          onConfirm={async () => {
            setConfirmFinish(false);
            const id = await session.finish();
            session.reset();
            go(id ? `#/summary/${id}` : '#/rides');
          }}
        />
      )}
    </div>
  );
}
