import { useRef, useState } from 'react';
import { getHrm, getTrainer, setHrm, setTrainer } from '../core/devices';
import { latest, rate } from '../core/telemetry';
import { FtmsTrainer } from '../ble/ftmsTrainer';
import { HeartRateMonitor } from '../ble/heartRateMonitor';
import { SimHrm } from '../sim/simHrm';
import { SimTrainer } from '../sim/simTrainer';
import { BT_UNAVAILABLE, connectError, useHrm, useRaf, useTrainer } from './hooks';

const STALE_MS = 3000;
const fmt = (v: number | null, t: number, now: number, digits = 0) =>
  v === null || now - t > STALE_MS ? '–' : v.toFixed(digits);

export function DevicesScreen() {
  return (
    <>
      <div className="cards">
        <TrainerCard />
        <HrCard />
      </div>
      <p>
        <a href="#/stress">Stress test</a>
      </p>
    </>
  );
}

function TrainerCard() {
  const { device, state } = useTrainer();
  const [msg, setMsg] = useState('');
  const [watts, setWatts] = useState(150);
  const [result, setResult] = useState('');
  const p = useRef<HTMLSpanElement>(null);
  const c = useRef<HTMLSpanElement>(null);
  const s = useRef<HTMLSpanElement>(null);
  const r = useRef<HTMLSpanElement>(null);

  useRaf(() => {
    const now = performance.now();
    if (p.current) p.current.textContent = fmt(latest.power, latest.tPower, now);
    if (c.current) c.current.textContent = fmt(latest.cadence, latest.tCadence, now);
    if (s.current)
      s.current.textContent = fmt(
        latest.speed === null ? null : latest.speed * 3.6,
        latest.tSpeed,
        now,
        1,
      );
    if (r.current) r.current.textContent = rate('power').toFixed(1);
  });

  const connectReal = async () => {
    setMsg('');
    if (!navigator.bluetooth) return setMsg(BT_UNAVAILABLE);
    try {
      // Disconnect is synchronous under the hood, so the tap's user activation is still valid for the chooser.
      // (Doing it after would kill the new connection if the same device is picked again.)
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
  const disconnect = async () => {
    await getTrainer()?.disconnect();
    setTrainer(null);
  };
  const send = async () => {
    if (!device) return;
    try {
      await device.setTargetPower(watts);
      setResult(`OK: target ${watts} W sent`);
    } catch (e) {
      setResult(`Error: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const caps = device?.capabilities;
  const connected = state === 'connected';
  return (
    <section className="card" data-testid="trainer-card">
      <h2>Trainer</h2>
      <p className="status">
        <span className={`pill ${state}`}>
          <span className="dot" />
          {state}
        </span>{' '}
        <span className="muted">{device ? `${device.name} (${device.kind})` : 'no device'}</span>
      </p>
      <div className="row">
        <button onClick={connectReal}>Connect</button>
        <button onClick={useSim}>Use simulator</button>
        <button onClick={disconnect} disabled={!device}>
          Disconnect
        </button>
        {device instanceof SimTrainer && (
          <button onClick={() => device.simulateDrop()} disabled={!connected}>
            Simulate dropout
          </button>
        )}
      </div>
      {msg && <p className="muted">{msg}</p>}
      <div className="values">
        <div>
          <span ref={p}>–</span>
          <small>W</small>
        </div>
        <div>
          <span ref={c}>–</span>
          <small>rpm</small>
        </div>
        <div>
          <span ref={s}>–</span>
          <small>km/h</small>
        </div>
        <div>
          <span ref={r}>0.0</span>
          <small>Hz</small>
        </div>
      </div>
      {caps && (
        <p className="muted">
          ERG {caps.erg ? 'yes' : 'no'} · SIM {caps.sim ? 'yes' : 'no'} · resistance{' '}
          {caps.resistance ? 'yes' : 'no'}
          {caps.powerRange &&
            ` · range ${caps.powerRange.min}–${caps.powerRange.max} W (step ${caps.powerRange.step})`}
        </p>
      )}
      <h3>ERG test</h3>
      <div className="row">
        <input
          type="range"
          min={50}
          max={600}
          step={10}
          value={watts}
          aria-label="Target power"
          onChange={(e) => setWatts(Number(e.target.value))}
        />
        <input
          type="number"
          min={50}
          max={600}
          step={10}
          value={watts}
          aria-label="Target power watts"
          onChange={(e) => setWatts(Math.min(600, Math.max(50, Number(e.target.value) || 50)))}
        />
        <button onClick={send} disabled={!device || !connected || caps?.erg === false}>
          Send
        </button>
      </div>
      {result && (
        <p className="muted" data-testid="erg-result">
          {result}
        </p>
      )}
    </section>
  );
}

function HrCard() {
  const { device, state } = useHrm();
  const [msg, setMsg] = useState('');
  const v = useRef<HTMLSpanElement>(null);
  const r = useRef<HTMLSpanElement>(null);

  useRaf(() => {
    const now = performance.now();
    if (v.current) v.current.textContent = fmt(latest.hr, latest.tHr, now);
    if (r.current) r.current.textContent = rate('hr').toFixed(1);
  });

  const connectReal = async () => {
    setMsg('');
    if (!navigator.bluetooth) return setMsg(BT_UNAVAILABLE);
    try {
      // Disconnect is synchronous under the hood, so the tap's user activation is still valid for the chooser.
      // (Doing it after would kill the new connection if the same device is picked again.)
      await getHrm()?.disconnect();
      setHrm(await HeartRateMonitor.connect());
    } catch (e) {
      setMsg(connectError(e) ?? 'No device selected');
    }
  };
  const useSim = async () => {
    setMsg('');
    await getHrm()?.disconnect();
    const sim = new SimHrm();
    setHrm(sim);
    await sim.connect();
  };
  const disconnect = async () => {
    await getHrm()?.disconnect();
    setHrm(null);
  };

  return (
    <section className="card" data-testid="hr-card">
      <h2>Heart rate</h2>
      <p className="status">
        <span className={`pill ${state}`}>
          <span className="dot" />
          {state}
        </span>{' '}
        <span className="muted">{device ? `${device.name} (${device.kind})` : 'no device'}</span>
      </p>
      <div className="row">
        <button onClick={connectReal}>Connect</button>
        <button onClick={useSim}>Use simulator</button>
        <button onClick={disconnect} disabled={!device}>
          Disconnect
        </button>
        {device instanceof SimHrm && (
          <button onClick={() => device.simulateDrop()} disabled={state !== 'connected'}>
            Simulate dropout
          </button>
        )}
      </div>
      {msg && <p className="muted">{msg}</p>}
      <div className="values">
        <div>
          <span ref={v}>–</span>
          <small>bpm</small>
        </div>
        <div>
          <span ref={r}>0.0</span>
          <small>Hz</small>
        </div>
      </div>
    </section>
  );
}
