import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import worker, { type Env } from './index';

const env: Env = {
  STRAVA_CLIENT_ID: '123',
  STRAVA_CLIENT_SECRET: 'shh',
  ALLOWED_ORIGIN: 'https://zwoft.pages.dev',
  STRAVA_API_BASE: 'https://api.test/v3',
  STRAVA_OAUTH_BASE: 'https://oauth.test',
};
const O = { Origin: env.ALLOWED_ORIGIN };
const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: 1 }), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const call = (path: string, init: RequestInit = {}) =>
  worker.fetch(new Request('https://w.test' + path, init) as never, env);

describe('worker', () => {
  it('adds client secret server-side on /token', async () => {
    const res = await call('/token', { method: 'POST', headers: O, body: JSON.stringify({ code: 'abc' }) });
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(env.ALLOWED_ORIGIN);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://oauth.test/token');
    const p = new URLSearchParams(init.body as string);
    expect(p.get('client_secret')).toBe('shh');
    expect(p.get('client_id')).toBe('123');
    expect(p.get('code')).toBe('abc');
    expect(p.get('grant_type')).toBe('authorization_code');
  });

  it('refreshes tokens', async () => {
    await call('/refresh', { method: 'POST', headers: O, body: JSON.stringify({ refresh_token: 'r' }) });
    const p = new URLSearchParams(fetchMock.mock.calls[0][1].body as string);
    expect(p.get('grant_type')).toBe('refresh_token');
    expect(p.get('refresh_token')).toBe('r');
    expect(p.get('client_secret')).toBe('shh');
  });

  it('passes upstream error status through', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: 'bad' }), { status: 400 }));
    const res = await call('/token', { method: 'POST', headers: O, body: JSON.stringify({ code: 'x' }) });
    expect(res.status).toBe(400);
  });

  it('400 on missing code', async () => {
    const res = await call('/token', { method: 'POST', headers: O, body: '{}' });
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects requests without an Origin header', async () => {
    const res = await call('/token', { method: 'POST', body: '{"code":"a"}' });
    expect(res.status).toBe(403);
  });

  it('rejects other origins', async () => {
    const res = await call('/token', { method: 'POST', headers: { Origin: 'https://evil.com' }, body: '{"code":"a"}' });
    expect(res.status).toBe(403);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('handles OPTIONS preflight', async () => {
    const res = await call('/token', { method: 'OPTIONS', headers: O });
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Headers')).toContain('Authorization');
  });

  it('deauthorize forwards Authorization', async () => {
    await call('/deauthorize', { method: 'POST', headers: { ...O, Authorization: 'Bearer t' } });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://oauth.test/deauthorize');
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer t');
  });

  it('proxies allowed paths with only Authorization', async () => {
    await call('/api/athlete', { headers: { ...O, Authorization: 'Bearer t', Cookie: 'x=1' } });
    let [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.test/v3/athlete');
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer t');
    expect(new Headers(init.headers).get('Cookie')).toBeNull();

    await call('/api/uploads/42', { headers: { ...O, Authorization: 'Bearer t' } });
    expect(fetchMock.mock.calls[1][0]).toBe('https://api.test/v3/uploads/42');

    await call('/api/uploads', {
      method: 'POST',
      headers: { ...O, Authorization: 'Bearer t', 'Content-Type': 'multipart/form-data; boundary=x' },
      body: '--x--',
    });
    [url, init] = fetchMock.mock.calls[2];
    expect(url).toBe('https://api.test/v3/uploads');
    expect(init.method).toBe('POST');
  });

  it('404 for paths outside the allowlist', async () => {
    for (const [p, m] of [
      ['/api/activities', 'GET'],
      ['/api/uploads/abc', 'GET'],
      ['/api/athlete', 'POST'],
      ['/nope', 'GET'],
    ]) {
      const res = await call(p, { method: m, headers: { ...O, Authorization: 'Bearer t' } });
      expect(res.status).toBe(404);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('401 on proxy without Authorization', async () => {
    const res = await call('/api/athlete', { headers: O });
    expect(res.status).toBe(401);
  });
});
