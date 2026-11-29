import { getAccessToken, refreshTokens } from './auth';
import { workerUrl } from './config';
import { AuthError, NetworkError } from './errors';
import { getAuth } from '../recording/store';

async function send(path: string, init: RequestInit, token: string): Promise<Response> {
  try {
    return await fetch(workerUrl() + path, {
      ...init,
      headers: {
        ...(init.headers as Record<string, string> | undefined),
        Authorization: `Bearer ${token}`,
      },
    });
  } catch {
    throw new NetworkError('Network error');
  }
}

/** Call a worker `/api/*` route with the bearer token. On 401: refresh once and retry. */
export async function stravaFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await getAccessToken();
  const res = await send(path, init, token);
  if (res.status !== 401) return res;
  // Another caller may already have refreshed; only refresh when the stored token is the rejected one.
  const stored = await getAuth();
  const fresh =
    stored && stored.access_token !== token
      ? stored.access_token
      : (await refreshTokens()).access_token;
  const retry = await send(path, init, fresh);
  if (retry.status === 401) throw new AuthError('Reconnect Strava');
  return retry;
}
