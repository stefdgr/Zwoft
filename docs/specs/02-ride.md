# Spec 02-ride — ride screen, free ride, recording, virtual speed, wake lock (owner: Sonnet)

Read `CLAUDE.md`, `docs/ARCHITECTURE.md` first. Builds on milestone 1 (telemetry store, devices registry, simulator).
Workouts (ERG schedules) are milestone 3 — but design the session so a workout can drive it later
(see "Hooks for M3").

## Settings (`src/core/settings.ts`)
Small observable store persisted in `localStorage` (wrap every access in try/catch; fall back to defaults):
`{ ftp: 250, weightKg: 75, bikeKg: 9, maxHr: 190, cda: 0.30, crr: 0.004, units: 'metric', beeps: true }`.
Minimal settings screen `#/settings` with number inputs for ftp, weightKg, bikeKg, maxHr (more in M5).

## Virtual speed (`src/core/physics.ts`)
Dynamic model, integrated every tick `dt` (s):
```
m = weightKg + bikeKg;  g = 9.81;  rho = 1.225;  eff = 0.976
theta = atan(grade/100)
F = 0.5*rho*cda*v^2 + crr*m*g*cos(theta) + m*g*sin(theta)
v_safe = max(v, 0.5)
a = (P*eff / v_safe - F) / (m * 1.05)          // 1.05 ≈ rotational inertia
v = max(0, v + a*dt)
```
Export `class VirtualBike { speed; distance; step(powerW, gradePct, dt) }` and
`steadySpeed(powerW, gradePct, params)` (bisection on `P*eff = F(v)*v`).
Tests: 200 W, flat, 84 kg, defaults → steady 34.0–35.5 km/h; integrating 200 W from 0 for 120 s at dt=1 converges
within 1 % of `steadySpeed`; 0 W coasts down to 0 within 5 min; 8 % grade at 250 W → 11–13 km/h.

## Ride session (`src/recording/session.ts`)
State machine: `idle → running ⇄ paused → finished`. Singleton, observable (`subscribe`), not React state.
- **Ticker:** drift-corrected 1 Hz (schedule each tick against `Date.now()` of the start, not chained `setInterval` drift).
- **Sample per tick (only while running):**
  `{ ts: epoch ms, power?: W (mean of notifications in the last 1 s; if none for 3 s → undefined), cadence?, hr?,
     speed: m/s (virtual), distance: m (cumulative virtual), grade: %, targetPower?: W }`.
- **Elapsed time** = number of running ticks (moving time). Also keep `startedAt` wall time.
- **Auto-pause (free ride only, setting, default on):** pause when power ≤ 0 and cadence ≤ 0 for 5 s; auto-resume
  when power > 0. Manual pause always available.
- **Live metrics** (incremental, O(1) per tick): avg power (incl. zeros), max power, NP (30 s rolling mean, then
  mean of 4th powers, 4th root; undefined until 30 s), kJ (Σ power·1 s / 1000), avg/max HR, avg cadence (non-zero only),
  IF = NP/FTP, TSS = (sec·NP·IF)/(FTP·3600)·100.
- Unit tests for the metrics (constant 200 W for 600 s → avg = NP = 200, kJ = 120; alternating 100/300 W 30 s blocks
  → NP > avg), auto-pause, and the ticker (use fake timers).

## Persistence (`src/recording/store.ts`, IndexedDB via `idb`)
DB `zwoft`, version 1, stores:
- `rides` keyPath `id` (uuid): `{ id, startedAt, status: 'active'|'finished'|'discarded', name, workoutId?, summary?, strava?: {...} }`
- `samples` keyPath `[rideId, chunk]`: `{ rideId, chunk, samples: Sample[] }` — flush the current chunk every 10 s and on
  pause/finish/`visibilitychange→hidden`/`pagehide`.
- **Crash recovery:** on app start, if a ride has status `active`, show a dialog: "Unfinished ride from <time>, <duration>.
  Resume · Finish & save · Discard". Resume restores samples + metrics and continues in `paused` state.
- `listRides()`, `getRide(id)`, `getSamples(id)`, `finishRide(id, summary)`, `discardRide(id)`.
- Tests with `fake-indexeddb` (dev dep).

## Trainer mode in free ride
- Default: **SIM mode** grade 0 % (`trainer.setSimulation({grade, crr, cw: 0.5*1.225*cda})`). Grade buttons −/+ (step 0.5 %,
  range −10…+20) on the ride screen; virtual speed uses the same grade.
- Toggle to **manual ERG**: target watts −/+ 5 W and −/+ 25 W buttons; sends `setTargetPower`. Sample `targetPower` is set.
- If the trainer has no control capability, hide these controls (data-only ride).

## Wake lock
`navigator.wakeLock.request('screen')` on start/resume; re-acquire on `visibilitychange` → visible while running;
release on finish. Feature-detect; show a small warning chip if unavailable.

## Ride screen (`#/ride`)
- Responsive grid. Tablet landscape: row 1 big tiles **Power (3 s)**, **Heart rate**, **Cadence**; row 2 smaller tiles
  **Time**, **Distance (km, 2 dp)**, **Speed (km/h)**, **Avg power**, **NP**, **kJ**. Phone portrait: 2 columns,
  big tiles first. Tile font sizes use `clamp()` + `vw/vh` so numbers are as large as possible without overflow.
- Power tile background tinted by power zone (Coggan, % FTP: <55, 55–75, 76–90, 91–105, 106–120, >120); HR tile tinted by
  HR zone (% max HR: <60, 60–70, 70–80, 80–90, >90). Subtle tint, numbers stay readable.
- Chart (uPlot, created once): power (3 s) + HR, toggle "last 10 min" / "whole ride". Updated once per tick via `setData`.
- Controls bar (≥ 56 px buttons): Start · Pause/Resume · Finish (confirm dialog) · grade or ERG controls.
- Values update via rAF + refs (tiles) and session tick (chart, metrics) — no per-sample React renders.
- Top-bar pills remain visible; if a device is `reconnecting`, show a non-blocking banner on the ride screen.
- Before start, if no trainer is connected, show "Connect trainer" / "Use simulator" buttons inline.

## Summary screen (`#/summary/<id>`)
Stats (duration, distance, avg/max power, NP, IF, TSS, kJ, avg/max HR, avg cadence), full-ride chart, editable name
(default "Zwoft — Free ride" / workout name), buttons **Save** (status finished) and **Discard** (confirm). Leave a
placeholder area for "Upload to Strava" (M4).

## Rides list (`#/rides`)
Simple list of finished rides (date, name, duration, distance, avg power) → opens summary. Top bar gets nav links:
Ride · Rides · Devices · Settings (stress test reachable from Devices).

## Hooks for M3
`session.start({ mode: 'free' } | { mode: 'workout', workout })`; per tick the session calls an optional
`controller.tick(elapsedS) → { targetPower?: W, grade?: % } | undefined`. Free ride uses a built-in controller for the
grade/ERG buttons. Keep this interface in `src/recording/controller.ts`.

## Done when
`npm run build`, `npm test`, `npm run lint` pass. Playwright check (dev server, simulator): connect sim trainer + HR,
start ride, wait 15 s, pause, finish, save; screenshot ride screen at 1280×800 and 390×844, and the summary screen.
Reload the page mid-ride once and confirm the recovery dialog appears.
