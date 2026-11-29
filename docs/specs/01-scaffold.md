# Spec 01-scaffold — project setup and app shell (owner: Sonnet)

Read `CLAUDE.md` and `docs/ARCHITECTURE.md` first. Do only what this spec says.

## Setup
- Vite + React 18 + TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`) in the repo root.
- Deps: `uplot`, `idb`. Dev deps: `vitest`, `@types/web-bluetooth`, `vite-plugin-pwa`, `eslint` + `typescript-eslint`, `prettier`.
- Scripts: `dev` (with `--host` so a phone on the LAN can open it), `build`, `preview`, `test` (vitest run), `lint`.
- PWA via vite-plugin-pwa: name "Zwoft", short_name "Zwoft", display `standalone`, orientation `any`,
  theme/background `#0b0d10`, simple generated SVG icon (a stylised "Z"), autoUpdate service worker.
- `.gitignore` for node_modules, dist, coverage.
- Create empty-but-compiling files for the module layout in ARCHITECTURE.md (`src/core/types.ts` with the
  interfaces copied exactly from ARCHITECTURE.md; other modules may be stubs exporting nothing yet).

## App shell (`src/ui/`)
- No router library; a tiny hash router (`#/devices`, `#/stress`, default `#/devices`).
- Top bar: app name, two connection pills ("Trainer", "HR") showing ConnState with colour
  (grey disconnected, amber connecting/reconnecting, green connected). Pills read from `src/core/devices.ts`
  (create a minimal observable registry there: `getTrainer()`, `getHrm()`, `setTrainer()`, `setHrm()`, `subscribe(cb)`).
- Dark theme, CSS variables in `src/ui/theme.css`: background #0b0d10, surface #151a21, text #e8edf2,
  muted #8a96a3, accent #3fa9f5, power #ffb020, hr #ff4d5e, cadence #3ddc97. System font stack,
  tabular numerals (`font-variant-numeric: tabular-nums`) everywhere numbers are shown.
- Layout must work on a phone in portrait and a tablet in landscape; touch targets ≥ 48 px.
- Placeholder screens: `DevicesScreen` and `StressScreen` with a heading each (filled by other specs).

## Done when
`npm run build`, `npm test` (one trivial test is fine) and `npm run lint` pass.
