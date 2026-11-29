let sentinel: WakeLockSentinel | null = null;

export function wakeLockSupported(): boolean {
  return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
}

export async function acquireWakeLock(): Promise<void> {
  if (!wakeLockSupported() || (sentinel && !sentinel.released)) return;
  try {
    sentinel = await navigator.wakeLock.request('screen');
  } catch {
    sentinel = null; // denied (e.g. page hidden or battery saver)
  }
}

export function releaseWakeLock(): void {
  const s = sentinel;
  sentinel = null;
  s?.release().catch(() => undefined);
}
