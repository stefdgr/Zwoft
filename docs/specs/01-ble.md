# Spec 01-ble — Bluetooth protocol layer (owner: Opus)

Pure parsers/encoders + device classes implementing `Trainer` / `HeartRateSource` from
`docs/ARCHITECTURE.md`. All multi-byte values are **little-endian**.

## UUIDs (`src/ble/uuids.ts`)
| Name | UUID |
|---|---|
| Fitness Machine Service | 0x1826 |
| Fitness Machine Feature (read) | 0x2ACC |
| Indoor Bike Data (notify) | 0x2AD2 |
| Training Status (notify, optional) | 0x2AD3 |
| Supported Resistance Level Range (read) | 0x2AD6 |
| Supported Power Range (read) | 0x2AD8 |
| Fitness Machine Control Point (write + indicate) | 0x2AD9 |
| Fitness Machine Status (notify) | 0x2ADA |
| Cycling Power Service | 0x1818 |
| Cycling Power Measurement (notify) | 0x2A63 |
| Heart Rate Service | 0x180D |
| Heart Rate Measurement (notify) | 0x2A37 |
| Device Information | 0x180A |

## Parsers (`src/ble/parsers.ts`)

### Indoor Bike Data 0x2AD2
`flags: uint16`, then fields in this order, present when the flag says so:
| bit | field | type | unit |
|---|---|---|---|
| 0 | **inverted**: 0 ⇒ Instantaneous Speed present | uint16 | 0.01 km/h |
| 1 | Average Speed | uint16 | 0.01 km/h |
| 2 | Instantaneous Cadence | uint16 | 0.5 rpm |
| 3 | Average Cadence | uint16 | 0.5 rpm |
| 4 | Total Distance | uint24 | m |
| 5 | Resistance Level | sint16 | unitless |
| 6 | Instantaneous Power | sint16 | W |
| 7 | Average Power | sint16 | W |
| 8 | Expended Energy: total uint16 kcal, per hour uint16, per minute uint8 | 5 bytes | |
| 9 | Heart Rate | uint8 | bpm |
| 10 | Metabolic Equivalent | uint8 | 0.1 |
| 11 | Elapsed Time | uint16 | s |
| 12 | Remaining Time | uint16 | s |
Output `{ speed?: m/s, cadence?: rpm, power?: W, distance?: m, heartRate?: bpm, elapsed?: s }`.
Must not throw on truncated packets: stop parsing at the end of the buffer and return what was read.

Vectors:
- `44 00 C4 09 B4 00 C8 00` → speed 25.00 km/h (6.944 m/s), cadence 90, power 200.
- `40 00 2C 01` → bit0=0 so speed present (3.00 km/h = 0.8333 m/s); power flag set but bytes missing (truncated) → returns `{speed: 0.8333}` only, no throw.
- `41 00 2C 01` → bit0=1 (no speed), power = 300.
- `54 00 E8 03 A0 00 10 27 00 FA 00` → speed 10.00 km/h, cadence 80, distance 10000 m, power 250.

### Cycling Power Measurement 0x2A63
`flags: uint16`, `instantaneousPower: sint16`, then optional fields in order:
bit0 pedal power balance uint8 · bit2 accumulated torque uint16 · bit4 wheel rev: cumulative uint32 + last event uint16 (1/2048 s) ·
bit5 crank rev: cumulative uint16 + last event uint16 (1/1024 s) · (remaining fields ignored).
Output `{ power, crankRevs?, crankEventTime? (s) , wheelRevs?, wheelEventTime? (s) }`.

Cadence from crank data (in the device class, not the parser): keep previous `(revs, time)`; on new sample with
`Δtime > 0`: `cadence = (Δrevs mod 65536) / (Δtime mod 64 s) * 60`. If revs/time unchanged for > 3 s → cadence 0.

Vector: `20 00 FA 00 0A 00 00 04` → power 250, crankRevs 10, crankEventTime 1.0.

### Heart Rate Measurement 0x2A37
`flags: uint8`; bit0 ⇒ HR uint16 else uint8; bit3 ⇒ energy expended uint16 (skip); bit4 ⇒ remaining bytes are RR intervals uint16 in 1/1024 s.
Vectors: `00 8C` → 140 · `01 8C 00` → 140 · `10 8C 00 04` → 140, rr [1.0] · `18 8C 05 00 00 04 00 02` → 140, rr [1.0, 0.5].

### Fitness Machine Feature 0x2ACC
8 bytes: `machineFeatures uint32`, `targetSettingFeatures uint32`.
Target setting bits: 2 resistance · 3 power (ERG) · 13 indoor bike simulation.
→ `TrainerCapabilities { resistance, erg, sim }`.

### Supported Power Range 0x2AD8
`min sint16, max sint16, step uint16` → `powerRange`.

### Control Point response (indication on 0x2AD9)
`0x80, requestOpcode uint8, result uint8` (1 success, 2 not supported, 3 invalid parameter, 4 operation failed, 5 control not permitted).

## Control Point encoders (`src/ble/ftmsControl.ts`)
| Command | Bytes |
|---|---|
| requestControl | `00` |
| reset | `01` |
| setTargetResistance(level) | `04` + uint8 (0.1 resolution, value = round(level*10)) — clamp to supported range |
| setTargetPower(w) | `05` + sint16 W → 200 W = `05 C8 00` |
| startOrResume | `07` |
| stop / pause | `08` + uint8 (1 stop, 2 pause) |
| setSimulation(wind m/s, grade %, crr, cw kg/m) | `11` + sint16 (0.001 m/s) + sint16 (0.01 %) + uint8 (0.0001) + uint8 (0.01 kg/m) |
Vector: grade 5 %, wind 0, crr 0.004, cw 0.51 → `11 00 00 F4 01 28 33`. Negative grade −2.5 % → `11 00 00 06 FF 28 33`.

## GattQueue (`src/ble/gattQueue.ts`)
`run<T>(op: () => Promise<T>): Promise<T>` — promise chain, one op at a time, a failed op does not break the chain.
Per-op timeout 5 s (reject with `GattTimeoutError`).

## FtmsTrainer (`src/ble/ftmsTrainer.ts`)
Connect sequence (all through the queue):
1. `gatt.connect()`; get FTMS service; read Feature + Power Range (ignore failures → assume erg+sim).
2. startNotifications on Indoor Bike Data, Control Point (must be before first CP write), Status (optional).
3. If CPS present: startNotifications on Cycling Power Measurement (cadence fallback when Indoor Bike Data lacks cadence).
4. Write `requestControl`, await response indication (timeout 3 s), then `startOrResume`.
Commands: write with `writeValueWithResponse`, then await the matching `0x80` response (match on request opcode, 3 s timeout).
De-duplicate: skip `setTargetPower` if equal to the last acknowledged target and < 10 s since sent.
Power source priority: Indoor Bike Data power, else CPS power. Cadence: Indoor Bike Data, else CPS crank-derived.
On result 5 (control not permitted): re-send requestControl once and retry the command.
After reconnect: redo the whole sequence, then re-send the last mode command (target power or sim params).

## HeartRateMonitor (`src/ble/heartRateMonitor.ts`)
Connect, startNotifications on 0x2A37, emit `{t, hr, rr}`. Ignore hr == 0 (strap not on skin) for display but emit state.

## Connection state machine (`src/ble/connection.ts`)
Shared helper: `managedConnection(device, setup: (server) => Promise<void>)` handles `gattserverdisconnected`,
backoff 1, 2, 4, 8, 15, 30 s then every 30 s, emits `ConnState`, stops when `disconnect()` is called.

## Tests
Vitest unit tests for every vector above, the crank-cadence calculation (incl. 16-bit wraparound), the queue
(serialisation + timeout + failure isolation), and FtmsTrainer command/response matching using a fake
characteristic object.
