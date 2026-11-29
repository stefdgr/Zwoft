import { deleteAuth, getAuth, putAuth, type AuthRecord } from '../recording/store';
import { isStravaConfigured, stravaClientId, workerUrl } from './config';
import { AuthError, HttpError, NetworkError } from './errors';

// Never log tokens: nothing in this module writes token values anywhere but IndexedDB.

export interface AuthState {
  connected: boolean;
  reconnect: boolean;
  firstname?: string;
  /** One-off message for the Settings screen (callback result). */
  message?: string;
}

let state: AuthState = { connected: false, reconnect: false };
const listeners = new Set<() => void>();

export const getAuthState = (): AuthState => state;
export function subscribeAuth(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function setState(next: AuthState): void {
  if (
    next.connected === state.connected &&
    next.reconnect === state.reconnect &&
    next.firstname === state.firstname &&
    next.message === state.message
  )
    return;
  state = next;
  listeners.forEach((cb) => cb());
}

function setMessage(message: string | undefined): void {
  setState({ ...state, message });
}

/** Re-read the stored tokens into the observable state. */
export async function loadAuthState(): Promise<AuthState> {
  const a = await getAuth().catch(() => undefined);
  setState({
    connected: Boolean(a) && !a?.reconnect,
    reconnect: Boolean(a?.reconnect),
    firstname: a?.athlete?.firstname,
    message: state.message,
  });
  return state;
}

export function connectUrl(origin = location.origin): string {
  return (
    'https://www.strava.com/oauth/authorize?client_id=' +
    encodeURIComponent(stravaClientId()) +
    '&response_type=code&redirect_uri=' +
    encodeURIComponent(origin + '/?strava=callback') +
    '&approval_prompt=auto&scope=activity:write'
  );
}

export function connect(): void {
  if (isStravaConfigured()) location.assign(connectUrl());
}

interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  athlete?: { id: number; firstname?: string };
}

async function workerPost(path: string, body: unknown, bearer?: string): Promise<Response> {
  try {
    return await fetch(workerUrl() + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new NetworkError('Network error');
  }
}

/** Handle `/?strava=callback&code=…` once on app load. Returns true if a callback was processed. */
let callbackDone: Promise<boolean> | null = null;
export function handleStravaCallback(): Promise<boolean> {
  callbackDone ??= processCallback();
  return callbackDone;
}

async function processCallback(): Promise<boolean> {
  const q = new URLSearchParams(location.search);
  if (q.get('strava') !== 'callback') return false;
  const code = q.get('code');
  const error = q.get('error');
  const scope = q.get('scope') ?? '';
  location.hash = '';
  history.replaceState(null, '', `${location.pathname}#/settings`);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  if (error) {
    setMessage(`Strava connection failed: ${error}`);
    return true;
  }
  if (!code || !scope.split(',').includes('activity:write')) {
    setMessage(
      'Strava connection needs the "upload activities" permission — please connect again and keep it ticked.',
    );
    return true;
  }
  try {
    const res = await workerPost('/token', { code });
    if (!res.ok) throw new HttpError(res.status, 'token exchange failed');
    const t = (await res.json()) as TokenResponse;
    await putAuth({
      access_token: t.access_token,
      refresh_token: t.refresh_token,
      expires_at: t.expires_at,
      athlete: t.athlete,
    });
    setState({ connected: true, reconnect: false, firstname: t.athlete?.firstname });
    setMessage(`Connected as ${t.athlete?.firstname ?? 'Strava athlete'}`);
  } catch {
    setMessage('Could not finish connecting to Strava. Please try again.');
  }
  return true;
}

let inflight: Promise<AuthRecord> | null = null;

/** Refresh the access token. Only one refresh runs at a time; the rotated refresh token is persisted. */
export function refreshTokens(): Promise<AuthRecord> {
  inflight ??= doRefresh().finally(() => {
    inflight = null;
  });
  return inflight;
}

async function doRefresh(): Promise<AuthRecord> {
  const rec = await getAuth();
  if (!rec) throw new AuthError('Not connected to Strava');
  const res = await workerPost('/refresh', { refresh_token: rec.refresh_token });
  if (res.status === 400 || res.status === 401 || res.status === 403) {
    await putAuth({ ...rec, reconnect: true });
    await loadAuthState();
    throw new AuthError('Reconnect Strava');
  }
  if (!res.ok) throw new HttpError(res.status, 'token refresh failed');
  const t = (await res.json()) as TokenResponse;
  const next: AuthRecord = {
    ...rec,
    access_token: t.access_token,
    // The refresh token can rotate: always keep the one we just got.
    refresh_token: t.refresh_token || rec.refresh_token,
    expires_at: t.expires_at,
    reconnect: false,
  };
  await putAuth(next);
  return next;
}

export async function getAccessToken(now = Date.now()): Promise<string> {
  const rec = await getAuth();
  if (!rec || rec.reconnect)
    throw new AuthError(rec ? 'Reconnect Strava' : 'Not connected to Strava');
  if (rec.expires_at - 120 < now / 1000) return (await refreshTokens()).access_token;
  return rec.access_token;
}

export async function disconnect(): Promise<void> {
  const rec = await getAuth();
  if (rec) {
    try {
      await workerPost('/deauthorize', {}, rec.access_token);
    } catch {
      /* best effort: tokens are deleted locally either way */
    }
  }
  await deleteAuth();
  setState({ connected: false, reconnect: false, message: undefined });
}
