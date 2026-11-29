/** Build-time Strava config (public values; the client secret lives only in the worker). */
export const stravaClientId = (): string =>
  (import.meta.env.VITE_STRAVA_CLIENT_ID as string | undefined) ?? '';

export const workerUrl = (): string =>
  ((import.meta.env.VITE_AUTH_WORKER_URL as string | undefined) ?? '').replace(/\/+$/, '');

export const isStravaConfigured = (): boolean => Boolean(stravaClientId() && workerUrl());
