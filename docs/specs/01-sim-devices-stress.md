# Spec 01-sim-devices-stress — simulator, telemetry, devices screen, stress test (owner: Sonnet)

Read `CLAUDE.md` and `docs/ARCHITECTURE.md` first. Uses interfaces from `src/core/types.ts`.
The real BLE classes (`src/ble/*`) are written separately; import `FtmsTrainer.connect()` /
`HeartRateMonitor.connect()` (both `static async connect(): Promise<Trainer | HeartRateSource>`, they
open the Chrome device chooser) — if those files are still stubs, keep the buttons wired but guarded.

## Telemetry store (`src/core/telemetry.ts`)
- Mutable singleton, not React state: `latest = { power, cadence, hr, speed, tPower, tHr, ... }`.
- Rolling time-based buffers (last 10 min) of `{t, v}` for power, cadence, hr.
- Helpers: `avg(metric, windowMs)` (e.g. 3 s power), `rate(metric)` = updates/s over the last 5 s,
  `attach(trainer, hrm)` subscribes to `onData` and feeds the store; `onUpdate(cb)` for non-UI consumers.
- Unit tests for buffers, averages and rate.

## Simulator (`src/sim/simTrainer.ts`, `src/sim/simHrm.ts`)
- `SimTrainer implements Trainer` (kind 'sim', capabilities erg+sim+resistance, powerRange 0–2000/1).
- Config: `rateHz` (default 4, settable 1–50 live), `targetPower` (ERG) — output power moves toward the target
  with a ~2 s exponential ramp plus ±3 % noise; cadence 85–95 rpm random walk; in sim mode power ~ 150 + grade·20 W.
- Simulated connect delay 500 ms; `simulateDrop()` method → state `reconnecting` for 3 s then `connected`.
- `SimHrm`: 1 Hz (rate settable too), HR lags power: hr → 60 + power·0.4 with a 30 s time constant, ±1 bpm noise.

## Devices screen (`#/devices`)
- Two cards: Trainer and Heart rate. Each: "Connect" (real BLE), "Use simulator", "Disconnect", state, device name,
  live values (trainer: power, cadence, speed; HR: bpm), update rate (Hz) from `telemetry.rate`.
- Trainer card also has an **ERG test**: number stepper / slider 50–600 W, step 10, "Send" button calling
  `setTargetPower`; shows capabilities (ERG/SIM/resistance, power range). Show the last command result or error.
- Simulator card extra: "Simulate dropout" button.
- Live values update via a rAF loop writing `textContent` through refs (no React re-render per sample).

## Stress test (`#/stress`)
Purpose: prove smoothness on the rider's tablet.
- Uses SimTrainer + SimHrm (auto-attached when opening the page if no devices are active).
- Controls: sensor rate 1 / 4 / 10 / 20 / 50 Hz; chart window 1 / 5 / 10 min.
- Big tiles (power 3 s avg, instantaneous power, cadence, HR) with display tweening: displayed value eases toward the
  latest value each frame (time constant ~150 ms), rounded to integers.
- uPlot chart of power + HR over the window, redrawn at most every animation frame using `setData`, never re-created.
- Diagnostics panel: measured FPS (avg over 1 s), worst frame time in last 5 s, sensor updates/s,
  sample→paint latency (time from sample `t` to the frame that painted it; avg and max), JS heap if `performance.memory` exists.
- A "Run 60 s benchmark" button: runs at 50 Hz for 60 s and shows a pass/fail summary
  (pass = avg FPS ≥ 55, at most 3 frames > 50 ms and none > 100 ms, avg latency < 40 ms).

## Done when
`npm run build`, `npm test`, `npm run lint` pass; stress page runs in desktop Chrome via `npm run dev`
(verify with Playwright: open `#/stress`, wait 5 s, read FPS from the diagnostics panel, screenshot).
