# Spec 04-fit-strava — FIT export, Strava OAuth worker, upload queue (owner: Sonnet)

Read `CLAUDE.md`, `docs/ARCHITECTURE.md`, `src/recording/store.ts`, `src/recording/session.ts` first.

## Part A — FIT encoder (`src/export/fit/`)
Own encoder (no runtime dep). Verify in tests by decoding with `@garmin/fitsdk` (dev dep) — the decoder is the oracle:
tests assert decoded message/field names and values, and that `Decoder.checkIntegrity()` is true.

### Format
- 14-byte header: size 14, protocol 0x20, profile version 2132 (uint16), data size (uint32), ".FIT", header CRC (uint16).
- Little-endian definition messages: header `0x40 | local`, reserved 0, architecture 0, global msg number uint16, field count,
  then `(fieldNum, size, baseType)` triples. Data messages: header `local`. Re-define a local type only when its field set changes.
- Base types: enum 0x00, uint8 0x02, uint16 0x84, uint32 0x86, uint32z 0x8C, sint16 0x83. Invalid: 0xFF / 0xFFFF / 0xFFFFFFFF.
  Omit absent fields by writing the invalid value (keep one definition for records).
- FIT timestamp = `floor(epochMs/1000) - 631065600`.
- File CRC (uint16) over header + data. FIT CRC-16 nibble table:
  `[0x0000,0xCC01,0xD801,0x1400,0xF001,0x3C00,0x2800,0xE401,0xA001,0x6C00,0x7800,0xB401,0x5000,0x9C01,0x8801,0x4400]`,
  per byte: `t=T[c&15]; c=(c>>4)&0x0FFF; c=c^t^T[b&15]; t=T[c&15]; c=(c>>4)&0x0FFF; c=c^t^T[(b>>4)&15]`.

### Messages, in order
| msg (global #) | fields (field #: type, scale) |
|---|---|
| file_id (0) | type 0: enum = 4 (activity) · manufacturer 1: uint16 = 255 (development) · product 2: uint16 = 1 · serial_number 3: uint32z = 1 · time_created 4: uint32 |
| event (21) | timestamp 253 · event 0: enum = 0 (timer) · event_type 1: enum (0 start, 4 stop_all) — at start, every pause (stop_all) / resume (start), and end (stop_all) |
| record (20) | timestamp 253 · heart_rate 3: uint8 · cadence 4: uint8 · distance 5: uint32 ×100 (m) · speed 6: uint16 ×1000 (m/s) · power 7: uint16 |
| lap (19) | timestamp 253 · event 0 = 9 (lap) · event_type 1 = 1 (stop) · start_time 2 · total_elapsed_time 7: uint32 ×1000 · total_timer_time 8: uint32 ×1000 · total_distance 9: uint32 ×100 · total_calories 11: uint16 · avg_speed 13: uint16 ×1000 · max_speed 14 · avg_heart_rate 15: uint8 · max_heart_rate 16: uint8 · avg_cadence 17: uint8 · avg_power 19: uint16 · max_power 20: uint16 · sport 25: enum = 2 · sub_sport 39: enum = 58 · message_index 254: uint16 |
| session (18) | timestamp 253 · event 0 = 8 · event_type 1 = 1 · start_time 2 · sport 5 = 2 (cycling) · sub_sport 6 = 58 (virtual_activity) · total_elapsed_time 7 · total_timer_time 8 · total_distance 9 · total_calories 11 · avg_speed 14 · max_speed 15 · avg_heart_rate 16 · max_heart_rate 17 · avg_cadence 18 · avg_power 20 · max_power 21 · first_lap_index 25: uint16 · num_laps 26: uint16 · normalized_power 34: uint16 · training_stress_score 35: uint16 ×10 · intensity_factor 36: uint16 ×1000 · threshold_power 45: uint16 · message_index 254 |
| activity (34) | timestamp 253 · total_timer_time 0: uint32 ×1000 · num_sessions 1: uint16 = 1 · type 2: enum = 0 · event 3: enum = 26 · event_type 4: enum = 1 · local_timestamp 5: uint32 (timestamp + tz offset) |
If a field number turns out wrong, the decoder test will show it under a numeric key — fix the number, not the test.

- Laps: one per workout step that was ridden (skipped steps produce a short lap), one lap for free rides.
  Sessions store step boundaries on samples (`stepIndex`) so laps can be cut.
- `total_calories` = round(kJ) (≈ kcal for cycling). timer time = moving (recorded) time; elapsed = wall clock.
- API: `encodeActivity(ride, samples, laps?): Uint8Array`. Tests: free ride 600 samples; workout with 3 laps and a pause;
  empty HR; decode and check sport/sub_sport (`cycling` / `virtualActivity`), record count, avg power, lap count, integrity.
- Summary screen: **Download .FIT** button (`zwoft-YYYYMMDD-HHmm.fit`).

## Part B — Cloudflare Worker (`worker/`)
Separate package (`worker/package.json`, `wrangler.toml`, TypeScript, own vitest tests). Name `zwoft-auth`.
Env: `STRAVA_CLIENT_ID` (var), `STRAVA_CLIENT_SECRET` (secret), `ALLOWED_ORIGIN` (var, e.g. `https://zwoft.pages.dev`),
`STRAVA_API_BASE` (var, default `https://www.strava.com/api/v3`; switch to `https://api-v3.strava.com` after 2027-01-04),
`STRAVA_OAUTH_BASE` (var, default `https://www.strava.com/oauth`).
Routes (CORS only for `ALLOWED_ORIGIN`, handle OPTIONS preflight; JSON errors `{error}` with upstream status):
- `POST /token` `{code}` → `POST {OAUTH}/token` form `client_id, client_secret, code, grant_type=authorization_code` → pass through
  `{access_token, refresh_token, expires_at, athlete: {id, firstname}, scope?}`.
- `POST /refresh` `{refresh_token}` → `grant_type=refresh_token` → `{access_token, refresh_token, expires_at}`.
- `POST /deauthorize` (Authorization header) → `POST {OAUTH}/deauthorize`.
- Proxy (forward `Authorization` header, nothing else): `POST /api/uploads` (multipart body streamed through),
  `GET /api/uploads/:id`, `GET /api/athlete`. Any other path → 404. Never log tokens.
Tests: mock `fetch`; check secret is added server-side, CORS rejects other origins, path allowlist.

## Part C — Strava client in the app (`src/strava/`)
Config from Vite env (`.env.example`, not secret): `VITE_STRAVA_CLIENT_ID`, `VITE_AUTH_WORKER_URL`.
- **Connect:** `location.assign('https://www.strava.com/oauth/authorize?client_id=…&response_type=code&redirect_uri=' +
  encodeURIComponent(origin + '/?strava=callback') + '&approval_prompt=auto&scope=activity:write')`.
  On app load, if `?strava=callback`: if `error` → show message; else check `scope` contains `activity:write`, `POST /token`,
  store tokens, `history.replaceState` to `/#/settings`, show "Connected as <firstname>".
- **Tokens** in IndexedDB store `auth` (bump DB version): `{access_token, refresh_token, expires_at, athlete}`. `getAccessToken()`
  refreshes when `expires_at - 120 < now/1000`; ALWAYS persist the returned refresh token (it can rotate). One refresh in flight at a time.
  On 401 from the API: refresh once and retry; if refresh fails → status "Reconnect Strava".
- **Upload queue** (`uploader.ts`): ride `strava` field `{status: 'pending'|'uploading'|'processing'|'done'|'error', uploadId?,
  activityId?, error?, attempts, nextAttemptAt?}`.
  - On Save (summary) with auto-upload on (setting, default on) → `pending`. Also a manual "Upload to Strava" / "Retry" button.
  - Process on app start, on `online`, after save, and every 60 s while pending items exist (only one upload at a time).
  - Upload: multipart `file` (Blob of FIT, filename `zwoft-<rideId>.fit`), `data_type=fit`, `name`, `description` (workout name,
    "Recorded with Zwoft"), `trainer=1`, `external_id=zwoft-<rideId>`. Then poll `GET /api/uploads/:id` every 2 s (max 2 min)
    until `activity_id` → `done`, or `error`. A "duplicate of activity <id>" error → `done` with that id.
  - Network/5xx errors → exponential backoff (30 s, 2, 5, 15, 60 min). 429 → retry at the next quarter hour.
- **UI:** Settings: Connect / Disconnect Strava (disconnect = deauthorize + delete tokens), auto-upload toggle. Summary &
  rides list: status chip (Pending / Uploading / On Strava ↗ link `https://www.strava.com/activities/<id>` / Error + Retry).

## Done when
`npm run build`, `npm test`, `npm run lint` pass in the root and in `worker/`. Playwright: finish a sim ride, download the FIT,
decode it with `@garmin/fitsdk` in a Node script and print the session summary. Strava calls are mocked in tests (no real network).
