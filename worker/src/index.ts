export interface Env {
  STRAVA_CLIENT_ID: string;
  STRAVA_CLIENT_SECRET: string;
  ALLOWED_ORIGIN: string;
  STRAVA_API_BASE?: string;
  STRAVA_OAUTH_BASE?: string;
}

const DEFAULT_API = 'https://www.strava.com/api/v3';
const DEFAULT_OAUTH = 'https://www.strava.com/oauth';

function corsHeaders(env: Env): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(body: unknown, status: number, env: Env): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(env) },
  });
}

async function relay(upstream: Response, env: Env): Promise<Response> {
  const headers = new Headers(corsHeaders(env));
  headers.set('Content-Type', upstream.headers.get('Content-Type') ?? 'application/json');
  return new Response(upstream.body, { status: upstream.status, headers });
}

async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const v = await req.json();
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function oauthPost(env: Env, path: string, params: Record<string, string>): Promise<Response> {
  const base = env.STRAVA_OAUTH_BASE || DEFAULT_OAUTH;
  try {
    const up = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams(params).toString(),
    });
    return relay(up, env);
  } catch {
    return json({ error: 'Upstream unreachable' }, 502, env);
  }
}

async function proxy(req: Request, env: Env, path: string): Promise<Response> {
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Missing Authorization header' }, 401, env);
  const base = env.STRAVA_API_BASE || DEFAULT_API;
  const headers = new Headers({ Authorization: auth });
  const ct = req.headers.get('Content-Type');
  if (ct) headers.set('Content-Type', ct);
  const init: RequestInit = { method: req.method, headers };
  if (req.method === 'POST') init.body = req.body;
  try {
    const up = await fetch(`${base}${path}`, init);
    return relay(up, env);
  } catch {
    return json({ error: 'Upstream unreachable' }, 502, env);
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const origin = req.headers.get('Origin');
    // Browsers always send Origin on cross-origin fetches; requiring it blocks scripted use of the client secret.
    if (origin !== env.ALLOWED_ORIGIN) {
      return new Response(JSON.stringify({ error: 'Origin not allowed' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(env) });
    }

    const { pathname } = new URL(req.url);
    const m = req.method;

    if (m === 'POST' && pathname === '/token') {
      const body = await readJson(req);
      if (!body || typeof body.code !== 'string' || !body.code) {
        return json({ error: 'Missing code' }, 400, env);
      }
      return oauthPost(env, '/token', {
        client_id: env.STRAVA_CLIENT_ID,
        client_secret: env.STRAVA_CLIENT_SECRET,
        code: body.code,
        grant_type: 'authorization_code',
      });
    }
    if (m === 'POST' && pathname === '/refresh') {
      const body = await readJson(req);
      if (!body || typeof body.refresh_token !== 'string' || !body.refresh_token) {
        return json({ error: 'Missing refresh_token' }, 400, env);
      }
      return oauthPost(env, '/token', {
        client_id: env.STRAVA_CLIENT_ID,
        client_secret: env.STRAVA_CLIENT_SECRET,
        refresh_token: body.refresh_token,
        grant_type: 'refresh_token',
      });
    }
    if (m === 'POST' && pathname === '/deauthorize') {
      const auth = req.headers.get('Authorization');
      if (!auth) return json({ error: 'Missing Authorization header' }, 401, env);
      const base = env.STRAVA_OAUTH_BASE || DEFAULT_OAUTH;
      try {
        const up = await fetch(`${base}/deauthorize`, { method: 'POST', headers: { Authorization: auth } });
        return relay(up, env);
      } catch {
        return json({ error: 'Upstream unreachable' }, 502, env);
      }
    }
    if (m === 'POST' && pathname === '/api/uploads') return proxy(req, env, '/uploads');
    if (m === 'GET' && pathname === '/api/athlete') return proxy(req, env, '/athlete');
    const mm = /^\/api\/uploads\/(\d+)$/.exec(pathname);
    if (m === 'GET' && mm) return proxy(req, env, `/uploads/${mm[1]}`);

    return json({ error: 'Not found' }, 404, env);
  },
};
