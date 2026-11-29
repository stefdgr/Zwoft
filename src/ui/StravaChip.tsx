import { useEffect, useState } from 'react';
import { getRide } from '../recording/store';
import type { RideMeta, StravaState } from '../recording/types';
import { queueUpload, subscribeUploads } from '../strava';

/** Re-reads a ride's Strava state whenever the uploader changes it. */
export function useStravaState(
  id: string,
  initial: StravaState | undefined,
): StravaState | undefined {
  const [state, setState] = useState(initial);
  useEffect(() => {
    setState(initial);
    return subscribeUploads(() => {
      void getRide(id).then((r: RideMeta | undefined) => setState(r?.strava));
    });
  }, [id, initial]);
  return state;
}

export function StravaChip({ id, strava }: { id: string; strava: StravaState | undefined }) {
  if (!strava) return null;
  const label = (() => {
    switch (strava.status) {
      case 'done':
        return (
          <a
            href={`https://www.strava.com/activities/${strava.activityId}`}
            target="_blank"
            rel="noreferrer"
          >
            On Strava ↗
          </a>
        );
      case 'uploading':
        return 'Uploading…';
      case 'processing':
        return 'Processing…';
      case 'error':
        return (
          <>
            Error: {strava.error ?? 'upload failed'}{' '}
            <button className="chip-btn" onClick={() => void queueUpload(id)}>
              Retry
            </button>
          </>
        );
      default:
        return strava.error === 'Reconnect Strava' ? (
          <a href="#/settings">Reconnect Strava</a>
        ) : (
          'Pending'
        );
    }
  })();
  return (
    <span className="chip strava-chip" data-testid="strava-chip" data-status={strava.status}>
      {label}
    </span>
  );
}
