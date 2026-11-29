# Spec 03-workouts — workout model, engine, import, builder, workout ride (owner: Sonnet)

Read `CLAUDE.md`, `docs/ARCHITECTURE.md`, and `src/recording/controller.ts` first (milestone 2 hook).

## Model (`src/workout/model.ts`)
```ts
export type Block =
  | { type: 'steady'; duration: number; power: number; cadence?: number; label?: string }
  | { type: 'ramp'; duration: number; from: number; to: number; cadence?: number; label?: string }
  | { type: 'intervals'; repeat: number; on: { duration: number; power: number; cadence?: number };
      off: { duration: number; power: number; cadence?: number }; label?: string }
  | { type: 'free'; duration: number; label?: string };            // no ERG: SIM grade 0
// durations in seconds; power = fraction of FTP (0.75 = 75 %) unless workout.absoluteWatts

export interface Workout {
  id: string; name: string; description?: string; author?: string;
  source: 'builtin' | 'user' | 'import';
  absoluteWatts?: boolean;           // .erg without FTP header
  blocks: Block[];
  messages?: { at: number; text: string }[]; // seconds from workout start
}

export interface Step { start: number; duration: number; from: number; to: number; free: boolean;
  cadence?: number; label: string; kind: 'warmup' | 'work' | 'rest' | 'steady' | 'cooldown' | 'free'; }
export function flatten(w: Workout): Step[];          // expands intervals, computes start times
export function totalDuration(w: Workout): number;
export function estimateTss(w: Workout): number;      // via NP of the 1 Hz target profile, FTP-relative
```
Kind heuristics: first ramp going up → warmup, last ramp going down → cooldown, interval on → work, off → rest,
steady ≥ 0.88 → work, else steady.

## Parsers (`src/workout/formats/`)
Tests run with `// @vitest-environment happy-dom` (add `happy-dom` dev dep) so `DOMParser` exists.
- **`.zwo`** (`zwo.ts`, parse + serialise): root `<workout_file>` with `<name>`, `<description>`, `<author>`, `<sportType>`
  (reject if not `bike`, when present) and `<workout>` children:
  - `Warmup`, `Cooldown`, `Ramp`: `Duration`, `PowerLow` → `PowerHigh` (always from PowerLow to PowerHigh), optional `Cadence`.
  - `SteadyState`: `Duration`, `Power` (or average of `PowerLow`/`PowerHigh` if `Power` absent), `Cadence`.
  - `IntervalsT`: `Repeat`, `OnDuration`, `OffDuration`, `OnPower`, `OffPower` (or `PowerOnHigh`/`PowerOffLow` variants), `Cadence`, `CadenceResting`.
  - `FreeRide`, `MaxEffort`: `Duration` → free block.
  - `<textevent timeoffset=".." message=".."/>` inside an element → workout message at block start + timeoffset.
  - Unknown elements: skip with a warning list returned alongside the workout.
  - Serialiser writes the same schema (builder export). Round-trip test.
- **`.erg`** (`erg.ts`): header `[COURSE HEADER]…[END COURSE HEADER]` (read `FTP = n`, `DESCRIPTION`, `FILE NAME`),
  `MINUTES WATTS` line, data `[COURSE DATA]…[END COURSE DATA]` with `minutes watts` pairs. Consecutive points form
  segments: equal watts → steady, different → ramp, equal time → step change (no segment). With FTP → fractions;
  without → `absoluteWatts: true`. Optional `[COURSE TEXT]` lines `seconds<TAB>message<TAB>duration` → messages.
- **`.mrc`** (`mrc.ts`): same as .erg with `MINUTES PERCENT`; percent/100 → fractions.
- `importWorkoutFile(file: File): Promise<{ workout, warnings }>` dispatches by extension; `source: 'import'`.
- Tests with small inline fixtures for each format, including tricky cases (cooldown high→low, steady with PowerLow/High,
  erg step changes, CRLF line endings, missing FTP).

## Engine (`src/workout/engine.ts`) — pure, fully unit tested
`new WorkoutEngine(workout, { ftp, intensity = 1 })` implementing the M2 controller interface:
- `tick(elapsedS)` → `{ targetPower?: W, grade?: number }`: free step → `{ grade: 0 }`; else
  `targetPower = round(lerp(from, to, progress) * (absoluteWatts ? 1 : ftp) * intensity)`.
- `skip()` (jump to next step start; engine keeps an offset so elapsed ride time stays continuous),
  `back()` (restart current step), `setIntensity(x)` (0.5–1.5, step 0.01; buttons do ±0.05), `setFtp`.
- `status(elapsedS)` → `{ stepIndex, step, stepElapsed, stepRemaining, next?: Step, totalRemaining, done, message? }`
  (message = most recent workout message within the last 10 s).
- After the last step: `done = true`, controller returns `{ grade: 0 }` (free ride continues until the rider finishes).
- Countdown: emit beep events at 3, 2, 1 s before a step change (Web Audio 880 Hz, 80 ms; 1320 Hz at 0). Setting `beeps`.

## Library (`src/workout/library.ts` + IndexedDB store `workouts`, bump DB version to 2)
- Built-in workouts (`src/workout/builtin.ts`), FTP-relative:
  1. Endurance 60 — 10 min ramp 0.45→0.65, 45 min 0.68, 5 min 0.65→0.40
  2. Sweet Spot 3×10 — warmup 10 min, 3×(10 min 0.90 / 5 min 0.55), cooldown
  3. Threshold 2×20 — warmup, 2×(20 min 0.97 / 5 min 0.55), cooldown
  4. VO2max 5×3 — warmup, 5×(3 min 1.18 / 3 min 0.50), cooldown
  5. Over-Unders 3×9 — warmup, 3×(3×(2 min 0.95, 1 min 1.08)) with 5 min 0.55 between, cooldown
  6. 40/20s — warmup, 2 sets of 10×(40 s 1.30 / 20 s 0.50), 5 min between, cooldown
  7. Recovery 30 — 30 min 0.50
  8. Ramp Test — 5 min 0.40, then 1-min steps starting 0.40 increasing by 0.06 FTP until 2.0 (rider stops when done);
     summary shows estimated FTP = 0.75 × best 1-min power.
- CRUD for user workouts; imported workouts saved as user workouts.

## Screens
- **`#/workouts`** library: cards with name, duration, TSS estimate, mini profile (SVG, bars coloured by power zone),
  filter chips (All / Built-in / Mine). Buttons: Ride, Edit (copy for built-in), Delete (user), Import (file input
  `accept=".zwo,.erg,.mrc"`, multiple; show warnings), Export .zwo.
- **`#/builder/<id?>`** builder: list of blocks with type selector, duration (mm:ss input), power % FTP (and from/to for
  ramp; on/off + repeat for intervals), optional cadence; add / duplicate / delete / move up / move down; live profile
  preview (same SVG component, larger, with watts at current FTP); name/description; Save; Export .zwo. Touch friendly.
- **Ride screen, workout mode** (extend `#/ride`): above the chart an **interval bar** — full workout profile with a progress
  cursor and the current step highlighted. Extra tiles: **Target** (W), **Step time left** (big), next step preview
  ("Next: 3:00 @ 295 W"). Controls: Skip, Intensity −/+ (shows %), Pause. Workout messages appear as a toast. In ERG the
  power tile shows actual vs target. Start a workout ride from the library ("Ride" button → `#/ride?workout=<id>`).
- Recorded samples include `targetPower`; ride name defaults to the workout name.

## Done when
`npm run build`, `npm test`, `npm run lint` pass. Playwright (dev server, simulator): open library, import a sample .zwo
fixture from `src/workout/formats/__fixtures__/`, start "VO2max 5×3" with the sim trainer, skip twice, change intensity,
check the sim trainer's target follows; screenshots of library, builder, and workout ride (1280×800, 390×844).
