# Spec 05-polish — PWA install, layout fit, ride ergonomics (owner: Sonnet)

Read `CLAUDE.md`, `docs/ARCHITECTURE.md` first, then only the files you change.

## PWA installability (Android Chrome)
- Generate PNG icons from `public/icon.svg`: 192×192, 512×512, and a 512×512 **maskable** variant (logo inside the
  central 80 % safe zone on the background colour). Use Playwright/Chromium to rasterise the SVG (no new deps).
  Reference them in the vite-plugin-pwa manifest (`purpose: 'any'` and `'maskable'`), plus `apple-touch-icon`.
- Manifest: `start_url: '/#/ride'`, `scope: '/'`, `display: 'standalone'`, `orientation: 'any'`, description.
- `index.html`: `theme-color` meta, `viewport` with `viewport-fit=cover`; respect `env(safe-area-inset-*)` paddings.
- Service worker: app shell precached; navigation fallback to `index.html`; do not cache `/api` or the worker origin.
- In Settings, show an "Install app" button when `beforeinstallprompt` fired (hide otherwise).

## Ride screen fits the viewport
- Ride screen (free and workout mode) must fit without page scroll on 1280×800 and 1024×600 landscape, and on
  390×844 portrait the tiles + controls fit and only the chart may be below the fold.
  Use a CSS grid with `height: 100dvh` minus top bar; the chart takes the remaining space (`min-height` 120 px) and
  uPlot is resized via `ResizeObserver` (not re-created).
- **Focus mode while riding:** once a ride is running, the top bar collapses to a slim bar (connection dots + a
  "⋯" button that reveals nav); nav is fully visible when idle/paused.
- **Fullscreen** toggle button on the ride screen (Fullscreen API, feature-detected).
- Phone top bar: nav must not wrap to two rows — use a horizontally scrollable nav or icon+label compact items.

## Ergonomics
- Keyboard shortcuts on desktop (ignored when typing in inputs): Space pause/resume, ←/→ intensity −/+ 5 %
  (workout) or grade/ERG −/+ (free ride), S skip.
- After a **Ramp Test** ride, the summary shows "Estimated FTP: N W (75 % of best 1-min power)" with a
  "Set as my FTP" button that updates settings.
- Rides list: delete ride (confirm), and a small total line (rides this week / month: count, hours, km, kJ).
- Settings: cadence/HR display options are not needed; add "Power display: 3 s average / instantaneous" and use it on
  the ride screen's power tile.

## Done when
`npm run build`, `npm test`, `npm run lint` pass. Playwright screenshots (deviceScaleFactor 1) of the running ride
in free and workout mode at 1280×800, 1024×600 and 390×844, confirming `document.scrollingElement.scrollHeight <=
innerHeight` for the landscape cases; a Lighthouse-free installability check: fetch the built manifest from
`npm run preview` and assert icons 192/512 PNG exist and are served with `image/png`.
