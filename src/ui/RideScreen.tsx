import { useEffect, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { getTrainer, setTrainer } from '../core/devices';
import { getSettings, subscribeSettings } from '../core/settings';
import { avg, latest } from '../core/telemetry';
import { hrZone, powerZone } from '../core/zones';
import { FtmsTrainer } from '../ble/ftmsTrainer';
import { SimTrainer } from '../sim/simTrainer';
import { session } from '../recording/session';
import { WorkoutEngine } from '../workout/engine';
import { beep, primeAudio } from '../workout/beep';
import { getWorkoutById } from '../workout/library';
import { totalDuration, type Workout } from '../workout/model';
import { wakeLockSupported } from '../recording/wakeLock';
import { fmtDuration, fmtKm, fmtKmh } from './format';
import { BT_UNAVAILABLE, connectError, useHrm, useRaf, useTrainer } from './hooks';
import { ConfirmDialog } from './Modal';
import { ProfileSvg, VIEW_W } from './ProfileSvg';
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

function setAttr(el: Element | null | undefined, name: string, v: string): void {
  if (el && el.getAttribute(name) !== v) el.setAttribute(name, v);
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

export function RideScreen({ workoutId }: { workoutId?: string }) {
  const { state, autoPaused } = useSessionState();
  const { device: trainer, state: tState } = useTrainer();
  const { state: hState } = useHrm();
  const free = useFree();
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [recent, setRecent] = useState(true);
  const [msg, setMsg] = useState('');
  const [pending, setPending] = useState<Workout | null>(null);
  const powerDisplay = useSyncExternalStore(subscribeSettings, () => getSettings().powerDisplay);
  const [fullscreen, setFullscreen] = useState(() => !!document.fullscreenElement);
  useEffect(() => {
    const on = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const canFullscreen = document.fullscreenEnabled && !!document.documentElement.requestFullscreen;
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void document.documentElement.requestFullscreen().catch(() => undefined);
  };
  const refs = useRef<TileRefs>({});
  const reg = (k: string) => (el: HTMLElement | null) => {
    refs.current[k] = el;
  };

  const engine =
    session.activeController instanceof WorkoutEngine ? session.activeController : null;
  const idle = state !== 'running' && state !== 'paused';
  useEffect(() => {
    let cancelled = false;
    if (!workoutId || !idle) {
      setPending(null);
      return;
    }
    void getWorkoutById(workoutId).then((w) => !cancelled && setPending(w ?? null));
    return () => {
      cancelled = true;
    };
  }, [workoutId, idle]);

  const startRide = () => {
    if (!pending) return session.start({ mode: 'free' });
    primeAudio();
    const eng = new WorkoutEngine(pending, { ftp: getSettings().ftp });
    eng.onBeep((f) => getSettings().beeps && beep(f, f > 1000 ? 160 : 80));
    session.start({
      mode: 'workout',
      workout: { id: pending.id, name: pending.name },
      controller: eng,
    });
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
    const p =
      st.powerDisplay === 'instant'
        ? latest.power !== null && now - latest.tPower <= 3000
          ? latest.power
          : null
        : avg('power', 3000, now);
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

    const eng = session.activeController;
    if (eng instanceof WorkoutEngine) {
      const el = session.movingS;
      const ws = eng.status(el);
      const out = eng.peek(el);
      const total = Math.max(1, eng.total);
      const at = ws.done ? total : ws.step.start + ws.stepElapsed;
      put(r.stepLeft, ws.done ? '–' : fmtDuration(Math.ceil(ws.stepRemaining)));
      put(r.stepName, ws.done ? 'Workout complete' : ws.step.label);
      put(r.target, out.targetPower === undefined ? '–' : String(out.targetPower));
      put(
        r.vs,
        out.targetPower === undefined || p === null
          ? ''
          : `${Math.round(p) - out.targetPower >= 0 ? '+' : '−'}${Math.abs(Math.round(p) - out.targetPower)} W vs target`,
      );
      const nx = ws.next;
      put(
        r.next,
        ws.done
          ? 'Free ride — finish when you are ready'
          : nx
            ? `Next: ${fmtDuration(nx.duration)} ${
                nx.free
                  ? 'free ride'
                  : `@ ${eng.stepWatts(nx.from)}${nx.to !== nx.from ? `→${eng.stepWatts(nx.to)}` : ''} W`
              }`
            : 'Last step',
      );
      put(r.intensity, `${Math.round(eng.intensity * 100)} %`);
      put(r.remaining, fmtDuration(ws.totalRemaining));
      setAttr(r.hl, 'x', String(((ws.done ? total : ws.step.start) / total) * VIEW_W));
      setAttr(r.hl, 'width', String(ws.done ? 0 : (ws.step.duration / total) * VIEW_W));
      setAttr(r.cursor, 'x1', String((at / total) * VIEW_W));
      setAttr(r.cursor, 'x2', String((at / total) * VIEW_W));
      const toast = r.toast;
      if (toast) {
        put(toast, ws.message ?? '');
        toast.hidden = !ws.message;
      }
    }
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

  // Desktop shortcuts: Space pause/resume, ←/→ intensity or grade/ERG −/+, S skip.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (e.key === ' ' || e.code === 'Space') {
        if (t && /^(BUTTON|A)$/.test(t.tagName)) return; // the focused control handles Space itself
        if (session.state === 'running') session.pause();
        else if (session.state === 'paused') session.resume();
        else return;
      } else if (dir && active) {
        if (engine) engine.adjustIntensity(dir * 0.05);
        else if (free.mode === 'erg') free.adjustTarget(dir * 5);
        else free.adjustGrade(dir * 0.5);
      } else if ((e.key === 's' || e.key === 'S') && active && engine) {
        engine.skip(session.movingS);
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, engine, free]);

  return (
    <div className={`ride ${engine || pending ? 'workout' : ''}`} data-testid="ride-screen">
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

      {(engine || pending) && (
        <section className="card interval-bar" data-testid="interval-bar">
          <div className="ib-head">
            <strong>{(engine?.workout ?? pending)!.name}</strong>
            <span className="muted">
              {engine ? (
                <>
                  <span ref={reg('stepName')}>–</span> · <span ref={reg('remaining')}>–</span> left
                </>
              ) : (
                fmtDuration(totalDuration(pending!))
              )}
            </span>
          </div>
          <ProfileSvg
            workout={(engine?.workout ?? pending)!}
            ftp={getSettings().ftp}
            className="bar"
            highlightRef={(el) => {
              refs.current.hl = el as unknown as HTMLElement;
            }}
            cursorRef={(el) => {
              refs.current.cursor = el as unknown as HTMLElement;
            }}
          />
        </section>
      )}
      {engine && (
        <div className="toast" role="status" hidden ref={reg('toast')} data-testid="toast" />
      )}

      <div className="ride-tiles">
        <div className="tile power big-tile" ref={reg('powerTile')}>
          <small>{powerDisplay === 'instant' ? 'Power · W' : 'Power (3 s) · W'}</small>
          <div className="big" ref={reg('power')} data-testid="tile-power">
            –
          </div>
          {engine && <small ref={reg('vs')} data-testid="power-vs" />}
        </div>
        {engine && (
          <>
            <div className="tile wk-tile">
              <small>Step time left</small>
              <div className="big" ref={reg('stepLeft')} data-testid="tile-stepleft">
                –
              </div>
            </div>
            <div className="tile wk-tile">
              <small>Target · W</small>
              <div className="big" ref={reg('target')} data-testid="tile-target">
                –
              </div>
            </div>
          </>
        )}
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
        {engine && (
          <div className="tile wk-next">
            <small>Up next</small>
            <div className="mid" ref={reg('next')} data-testid="tile-next">
              –
            </div>
          </div>
        )}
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

      <div className="ctl-row">
        <div className="controls">
          {!active ? (
            <button className="sel ctl" onClick={startRide} data-testid="start">
              {pending ? 'Start workout' : 'Start'}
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
          {engine && active && (
            <>
              <button
                className="ctl"
                onClick={() => engine.back(session.movingS)}
                data-testid="back"
              >
                Back
              </button>
              <button
                className="ctl"
                onClick={() => engine.skip(session.movingS)}
                data-testid="skip"
              >
                Skip
              </button>
              <span className="seg" data-testid="intensity-controls">
                <button
                  className="ctl"
                  aria-label="Intensity down"
                  onClick={() => engine.adjustIntensity(-0.05)}
                >
                  −
                </button>
                <span className="readout" ref={reg('intensity')} data-testid="intensity">
                  {Math.round(engine.intensity * 100)} %
                </span>
                <button
                  className="ctl"
                  aria-label="Intensity up"
                  onClick={() => engine.adjustIntensity(0.05)}
                >
                  +
                </button>
              </span>
            </>
          )}
          {!engine && showControls && canSim && canErg && (
            <span className="seg">
              <button
                className={`ctl ${!ergMode ? 'sel' : ''}`}
                onClick={() => free.setMode('sim')}
              >
                SIM
              </button>
              <button className={`ctl ${ergMode ? 'sel' : ''}`} onClick={() => free.setMode('erg')}>
                ERG
              </button>
            </span>
          )}
          {!engine && showControls && canSim && !ergMode && (
            <span className="seg" data-testid="grade-controls">
              <button
                className="ctl"
                aria-label="Grade down"
                onClick={() => free.adjustGrade(-0.5)}
              >
                −
              </button>
              <span className="readout">{free.grade.toFixed(1)} %</span>
              <button className="ctl" aria-label="Grade up" onClick={() => free.adjustGrade(0.5)}>
                +
              </button>
            </span>
          )}
          {!engine && showControls && canErg && ergMode && (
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
          {canFullscreen && (
            <button className="fs-btn" onClick={toggleFullscreen} data-testid="fullscreen">
              {fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            </button>
          )}
        </div>
      </div>
      <RideChart recent={recent} fill />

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
