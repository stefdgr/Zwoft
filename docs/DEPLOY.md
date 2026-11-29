# Deploying Zwoft (one-time setup, ~15 min)

You need: a free Cloudflare account, and your Strava login. Do the steps in this order.

## 1. Host the app on Cloudflare Pages
1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
2. Authorise GitHub and pick the **Zwoft** repo.
3. Settings:
   - Production branch: `main` (or the development branch while testing)
   - Framework preset: **Vite** · Build command: `npm run build` · Output directory: `dist`
4. Deploy. You get a URL like `https://zwoft.pages.dev` (the name may differ — note it).
5. Open it on the tablet in **Chrome** → menu → **Add to Home screen** / **Install app**.

That's enough for milestones 1–3 (Bluetooth riding). Steps 2–4 are only for Strava.

## 2. Create your Strava API app
1. Go to <https://www.strava.com/settings/api>.
2. Application name `Zwoft`, category `Training`, website = your Pages URL.
3. **Authorization Callback Domain** = the Pages host only, e.g. `zwoft.pages.dev` (no `https://`).
4. Note the **Client ID** and **Client Secret**. Never put the secret in the app or the repo.

## 3. Deploy the Strava login worker
Either from the dashboard (**Workers & Pages → Create → Import a repository**, root directory `worker`) or from a computer:
```
cd worker
npm install
npx wrangler login
npx wrangler deploy
npx wrangler secret put STRAVA_CLIENT_SECRET   # paste the secret when asked
```
Then in the worker's **Settings → Variables**: `STRAVA_CLIENT_ID` = your client ID, `ALLOWED_ORIGIN` = your Pages URL
(e.g. `https://zwoft.pages.dev`). Note the worker URL (e.g. `https://zwoft-auth.<you>.workers.dev`).

## 4. Point the app at Strava + the worker
Pages project → **Settings → Environment variables** (Production):
- `VITE_STRAVA_CLIENT_ID` = your client ID
- `VITE_AUTH_WORKER_URL` = the worker URL

Redeploy the Pages project (Deployments → Retry). In the app: **Settings → Connect Strava**.

## Notes
- Strava's API base URL moves to `https://api-v3.strava.com` from 2027-01-04. When needed, set the worker variable
  `STRAVA_API_BASE=https://api-v3.strava.com` — no app change required.
- Only you will use this Strava app, so no Strava review is needed.
