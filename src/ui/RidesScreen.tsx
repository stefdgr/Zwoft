import { useEffect, useState } from 'react';
import { listRides } from '../recording/store';
import type { RideMeta } from '../recording/types';
import { StravaChip, useStravaState } from './StravaChip';
import { fmtDate, fmtDuration, fmtKm, fmtOpt } from './format';

export function RidesScreen() {
  const [rides, setRides] = useState<RideMeta[] | null>(null);
  useEffect(() => {
    void listRides('finished')
      .then(setRides)
      .catch(() => setRides([]));
  }, []);
  if (!rides) return <p className="muted">Loading…</p>;
  if (!rides.length) return <p className="muted">No rides yet.</p>;
  return (
    <ul className="rides" data-testid="rides-list">
      {rides.map((r) => (
        <li key={r.id}>
          <a href={`#/summary/${r.id}`} className="card ride-row">
            <strong>{r.name}</strong>
            <span className="muted">{fmtDate(r.startedAt)}</span>
            <span>
              {fmtDuration(r.summary?.movingS ?? 0)} · {fmtKm(r.summary?.distanceM ?? 0)} km ·{' '}
              {fmtOpt(r.summary?.avgPower)} W
            </span>
          </a>
          <RideChip ride={r} />
        </li>
      ))}
    </ul>
  );
}

function RideChip({ ride }: { ride: RideMeta }) {
  const strava = useStravaState(ride.id, ride.strava);
  return <StravaChip id={ride.id} strava={strava} />;
}
