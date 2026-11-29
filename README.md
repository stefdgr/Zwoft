# Zwoft

Personal indoor-cycling app: ride structured workouts or free rides on a **Wahoo KICKR** with a
**Garmin HRM-Pro**, straight from **Chrome on Android** (installable PWA, Web Bluetooth), and upload
the ride to **Strava**.

## Features
- Bluetooth FTMS trainer control (ERG and SIM), Cycling Power fallback for cadence, heart-rate strap,
  automatic reconnect during a ride.
- Ride screen: power (3 s), HR, cadence, time, distance, speed, avg power, NP, kJ, live chart, zone colours.
- Free ride (SIM grade or manual ERG) and structured workouts: 8 built-ins (incl. ramp FTP test),
  builder, import `.zwo` / `.erg` / `.mrc`, export `.zwo`, intensity ±, skip, countdown beeps.
- Recording every second to IndexedDB with crash recovery; ride history and summaries.
- FIT export (Strava "Virtual Ride") and automatic Strava upload with retry.
- Simulator + stress test page to try everything without hardware.

## Develop
```
npm install
npm run dev      # http://localhost:5173 (use "Use simulator" on the Devices screen)
npm test
npm run lint
npm run build
```
Web Bluetooth needs HTTPS (or localhost) and Chrome/Edge. Not supported in Safari/iOS.

## Deploy
See [docs/DEPLOY.md](docs/DEPLOY.md) (Cloudflare Pages + a small Cloudflare Worker for Strava login).

## Docs
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — design, research findings, module layout
- [docs/specs/](docs/specs/) — per-milestone specs
- [CLAUDE.md](CLAUDE.md) — working agreement for Claude sessions
