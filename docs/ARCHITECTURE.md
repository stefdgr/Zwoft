# Zwoft architecture

## Target
- One rider, Android phone/tablet, Chrome. Installable PWA served over HTTPS.
- Hardware: Wahoo KICKR (smart trainer), Garmin HRM-Pro (BLE heart rate).
- Hosting: Cloudflare Pages (app) + Cloudflare Worker (Strava OAuth token exchange, milestone 4).

## Research findings that shape the design
| Topic | Finding | Consequence |
|---|---|---|
| Web Bluetooth on Android | GATT, notifications, writes ship unflagged. `getDevices()` / `watchAdvertisements()` are still **disabled by default** on Chrome Android. | User taps "Connect" once per app session (chooser). Within a session we keep the `BluetoothDevice` object and auto-reconnect with `device.gatt.connect()` after drops. |
| GATT concurrency | Chrome throws "GATT operation already in progress" if operations overlap on one connection. | Per-device `GattQueue` serialises all reads/writes/startNotifications. |
| KICKR protocol | Current KICKR firmware exposes FTMS (0x1826) plus Cycling Power (0x1818). Older firmware: CPS + Wahoo proprietary control characteristic. | FTMS is primary. Also subscribe to CPS for cadence fallback (crank revs). Wahoo legacy control = later fallback only if the user's unit lacks FTMS. |
| KICKR ERG | Trainer ramps to target itself; setpoint changes take a few seconds. ERG is open-loop from the app's perspective. | Send target only on change (and re-send after reconnect). No app-side PID. |
| HRM-Pro | Standard Heart Rate Service 0x180D; 2 concurrent BLE links + unlimited ANT+. | Works alongside a Garmin watch (watch typically on ANT+). |
| Strava | `POST /uploads` multipart, `data_type=fit`, scope `activity:write`; access tokens ~6 h; refresh tokens may rotate. **Base URL moves to `https://api-v3.strava.com` (available from 2027-01-04).** | Store the newest refresh token every refresh; API base URL is a config constant. Upload is async: poll `GET /uploads/{id}` for `activity_id`. |
| FIT encoding | Official `@garmin/fitsdk` JS is decode-only (encoder not documented). | Write a small own FIT encoder (file_id, event, record, lap, session, activity) and verify it in tests by decoding with `@garmin/fitsdk`. Sport=cycling(2), sub_sport=virtual_activity(58) → Strava "Virtual Ride". |
| Rendering | Trainer notifies ~1–4 Hz, HR 1 Hz; browser renders 60 fps. | Sensors → mutable telemetry store → rAF loop updates DOM/canvas via refs. Charts with uPlot (canvas). |

## Stack
Vite + React 18 + TypeScript (strict) · Vitest · uPlot · `idb` (IndexedDB) · vite-plugin-pwa ·
Screen Wake Lock API · Cloudflare Pages + Worker.

## Module layout
```
src/
  ble/
    gattQueue.ts        serialised GATT operations per device
    uuids.ts            service/characteristic UUID constants
    parsers.ts          pure byte parsers (FTMS Indoor Bike Data, CPS Measurement, HR Measurement, FTMS Feature, Power Range, CP response)
    ftmsControl.ts      pure encoders for FTMS Control Point commands
    ftmsTrainer.ts      Trainer implementation over FTMS (+ CPS cadence fallback)
    heartRateMonitor.ts HeartRateSource over 0x180D
    connection.ts       connect / auto-reconnect state machine shared by devices
  sim/
    simTrainer.ts       Trainer implementation without hardware (+ configurable rate for stress test)
    simHrm.ts
  core/
    types.ts            shared interfaces (below)
    telemetry.ts        mutable latest-values store + event emitter, rolling averages
    devices.ts          registry: which trainer/HRM is active (real or sim)
    physics.ts          virtual speed from power (M2)
  recording/            1 Hz sampler, IndexedDB persistence, crash recovery (M2)
  workout/              model, engine, .zwo/.erg/.mrc parsers, builder (M3)
  export/fit/           FIT encoder (M4)
  strava/               OAuth client + upload queue (M4)
  ui/                   screens + components
worker/                 Cloudflare Worker for Strava token exchange/refresh (M4)
```

## Core interfaces (`src/core/types.ts`)
```ts
export type ConnState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface TrainerData {
  t: number;            // performance.now() ms when received
  power?: number;       // W, instantaneous
  cadence?: number;     // rpm
  speed?: number;       // m/s as reported by trainer (informational)
}

export interface TrainerCapabilities {
  erg: boolean;
  sim: boolean;
  resistance: boolean;
  powerRange?: { min: number; max: number; step: number };
}

export interface SimParams { grade: number /* % */; windSpeed?: number /* m/s */; crr?: number; cw?: number /* kg/m */ }

export interface Trainer {
  readonly kind: 'ftms' | 'sim';
  readonly name: string;
  readonly state: ConnState;
  readonly capabilities: TrainerCapabilities;
  setTargetPower(watts: number): Promise<void>;     // ERG
  setSimulation(p: SimParams): Promise<void>;       // SIM
  setResistance(pct: number): Promise<void>;        // 0–100
  disconnect(): Promise<void>;
  onData(cb: (d: TrainerData) => void): () => void; // returns unsubscribe
  onState(cb: (s: ConnState) => void): () => void;
}

export interface HeartRateData { t: number; hr: number; rr?: number[] /* seconds */ }

export interface HeartRateSource {
  readonly kind: 'ble' | 'sim';
  readonly name: string;
  readonly state: ConnState;
  disconnect(): Promise<void>;
  onData(cb: (d: HeartRateData) => void): () => void;
  onState(cb: (s: ConnState) => void): () => void;
}
```

## Data flow
```
BLE notification ─► parser ─► Trainer/HRM onData ─► telemetry store (latest + rolling buffers)
                                                         │
                     rAF loop (60 fps) ◄─────────────────┤  tiles/chart read via refs
                     1 Hz sampler (M2) ◄─────────────────┘  → recording → IndexedDB → FIT → Strava
workout engine (M3) ─► trainer.setTargetPower() on interval change only
```

## Connection / reconnect
- `requestDevice` must be triggered by a user tap. Trainer filter: `[{services:[0x1826]},{services:[0x1818]}]`,
  optionalServices `[0x1826, 0x1818, 0x180a]`. HRM filter: `[{services:['heart_rate']}]`.
- On `gattserverdisconnected`: state `reconnecting`, retry `gatt.connect()` with backoff 1, 2, 4, 8, 15, 30 s (then every 30 s
  indefinitely) until the user disconnects. After reconnect: re-subscribe, re-request FTMS control, re-send last target.

## Milestones
1. BLE + simulator + devices screen + stress test (specs `01-*`)
2. Ride screen, free ride, recording, virtual speed, wake lock
3. Workout engine, ERG, builder, .zwo/.erg/.mrc import
4. FIT export, Strava OAuth (Worker), upload queue
5. History, settings, PWA polish
