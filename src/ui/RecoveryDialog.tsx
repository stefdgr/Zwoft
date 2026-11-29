import { useEffect, useState } from 'react';
import { getSettings } from '../core/settings';
import { session } from '../recording/session';
import { discardRide, findActiveRide, finishStoredRide, getSamples } from '../recording/store';
import type { RideMeta } from '../recording/types';
import { fmtDate, fmtDuration } from './format';
import { Modal } from './Modal';
import { go } from './useHashRoute';

/** Shown on app start when a ride was left `active` (crash / closed tab). */
export function RecoveryDialog() {
  const [found, setFound] = useState<{ ride: RideMeta; movingS: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (session.state !== 'idle') return;
      const ride = await findActiveRide();
      if (!ride || cancelled) return;
      const movingS = (await getSamples(ride.id)).length;
      if (!cancelled) setFound({ ride, movingS });
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (!found) return null;
  const { ride, movingS } = found;
  const close = () => setFound(null);
  return (
    <Modal title="Unfinished ride">
      <p>
        Unfinished ride from {fmtDate(ride.startedAt)}, {fmtDuration(movingS)}.
      </p>
      <div className="row">
        <button
          className="sel"
          onClick={async () => {
            if (await session.restore(ride.id)) go('#/ride');
            close();
          }}
        >
          Resume
        </button>
        <button
          onClick={async () => {
            await finishStoredRide(ride.id, getSettings().ftp);
            close();
            go(`#/summary/${ride.id}`);
          }}
        >
          Finish &amp; save
        </button>
        <button
          className="danger"
          onClick={async () => {
            await discardRide(ride.id);
            close();
          }}
        >
          Discard
        </button>
      </div>
    </Modal>
  );
}
