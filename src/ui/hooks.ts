import { useEffect, useRef, useState } from 'react';
import { getHrm, getTrainer, subscribe } from '../core/devices';
import type { ConnState, HeartRateSource, Trainer } from '../core/types';

function useDevice<T extends { state: ConnState; onState(cb: (s: ConnState) => void): () => void }>(
  get: () => T | null,
): { device: T | null; state: ConnState } {
  const [device, setDevice] = useState<T | null>(get);
  const [state, setState] = useState<ConnState>(() => get()?.state ?? 'disconnected');
  useEffect(() => {
    let offState: (() => void) | undefined;
    const bind = () => {
      offState?.();
      const dev = get();
      setDevice(dev);
      setState(dev ? dev.state : 'disconnected');
      offState = dev?.onState(setState);
    };
    bind();
    const offReg = subscribe(bind);
    return () => {
      offReg();
      offState?.();
    };
  }, []);
  return { device, state };
}

export const useTrainer = (): { device: Trainer | null; state: ConnState } => useDevice(getTrainer);
export const useHrm = (): { device: HeartRateSource | null; state: ConnState } => useDevice(getHrm);

/** Runs cb every animation frame with the rAF timestamp. cb may change between renders. */
export function useRaf(cb: (ts: number) => void): void {
  const ref = useRef(cb);
  ref.current = cb;
  useEffect(() => {
    let id = requestAnimationFrame(function loop(ts) {
      ref.current(ts);
      id = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(id);
  }, []);
}

export const BT_UNAVAILABLE =
  'Web Bluetooth not available — use Chrome on Android/desktop over HTTPS';

/** Returns a message to show, or null for a silent user-cancel. */
export function connectError(e: unknown): string | null {
  if (e instanceof DOMException && e.name === 'NotFoundError') return null;
  if (e instanceof Error && e.name === 'NotFoundError') return null;
  return e instanceof Error ? e.message : String(e);
}
