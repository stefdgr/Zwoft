import { useEffect, useState } from 'react';
import { getHrm, getTrainer, subscribe } from '../core/devices';
import type { ConnState } from '../core/types';

type Source = 'trainer' | 'hrm';

export function ConnPill({ label, source }: { label: string; source: Source }) {
  const [state, setState] = useState<ConnState>('disconnected');

  useEffect(() => {
    let offState: (() => void) | undefined;
    const bind = () => {
      offState?.();
      const dev = source === 'trainer' ? getTrainer() : getHrm();
      setState(dev ? dev.state : 'disconnected');
      offState = dev?.onState(setState);
    };
    bind();
    const offReg = subscribe(bind);
    return () => {
      offReg();
      offState?.();
    };
  }, [source]);

  return (
    <span
      className={`pill ${state}`}
      title={`${label}: ${state}`}
      aria-label={`${label}: ${state}`}
    >
      <span className="dot" />
      <span className="pill-label">{label}</span>
    </span>
  );
}
