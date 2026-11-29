# zwoft-auth (Cloudflare Worker)

Holds the Strava client secret and proxies OAuth + upload calls for the Zwoft PWA.

Routes: `POST /token`, `POST /refresh`, `POST /deauthorize`, `POST /api/uploads`,
`GET /api/uploads/:id`, `GET /api/athlete`. CORS is limited to `ALLOWED_ORIGIN`.

## Deploy
1. Edit `wrangler.toml`: set `STRAVA_CLIENT_ID` and `ALLOWED_ORIGIN`.
2. `npm install`
3. `npx wrangler secret put STRAVA_CLIENT_SECRET`
4. `npx wrangler deploy`

Alternative: connect the GitHub repo in the Cloudflare dashboard (Workers > Create > Import repository)
with root directory `worker`, then add `STRAVA_CLIENT_SECRET` as a secret in the Worker settings.

After 2027-01-04 set `STRAVA_API_BASE` to `https://api-v3.strava.com`.

## Dev
`npm test`, `npx tsc --noEmit`
