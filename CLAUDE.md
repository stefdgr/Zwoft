# Zwoft — working agreement for Claude sessions

Zwoft is a personal indoor-cycling web app (PWA) for one rider: Wahoo KICKR + Garmin HRM-Pro
over Web Bluetooth, on Chrome for Android. Rides are recorded and uploaded to Strava.

Read `docs/ARCHITECTURE.md` before changing code. Task specs live in `docs/specs/`.

## Model split (token budget)
- **Orchestrator (Opus, main session):** research, architecture, writing task specs,
  reviewing diffs, BLE byte-level parsing and trainer control, debugging real-ride reports.
- **Implementers (Sonnet subagents, `model: "sonnet"`):** scaffolding, UI, styling, charts,
  simulator, file parsers/encoders, tests — always from a spec file in `docs/specs/`.
- Each subagent gets ONE self-contained spec and the instruction to read `CLAUDE.md` +
  `docs/ARCHITECTURE.md` + that spec only. Do not ask it to explore the repo broadly.
- Small fixes (a few lines) are done inline by the orchestrator, not delegated.
- The orchestrator reviews every subagent diff (`git diff`) and runs `npm test` + `npm run build`
  before committing.

## Code conventions
- TypeScript `strict`, Vite, React, Vitest. Metric units internally (W, rpm, bpm, m, m/s, s).
- High-frequency sensor data NEVER goes through React state. It flows through the telemetry
  store (`src/core/telemetry.ts`); UI reads it in a `requestAnimationFrame` loop via refs.
- Every Web Bluetooth GATT operation (read, write, startNotifications) goes through the
  per-device `GattQueue`. Never call GATT methods directly.
- Byte parsers are pure functions with unit tests using the vectors in the specs.
- Display smoothing is cosmetic only; recorded data is always the raw 1 Hz samples.
- No secrets in the frontend. The Strava client secret lives only in the Cloudflare Worker.
