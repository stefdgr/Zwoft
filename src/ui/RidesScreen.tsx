import { useEffect, useState } from 'react';
import { discardRide, listRides } from '../recording/store';
import type { RideMeta } from '../recording/types';
import { ConfirmDialog } from './Modal';
import { StravaChip, useStravaState } from './StravaChip';
import { fmtDate, fmtDuration, fmtKm, fmtOpt } from './format';
import { periodStarts, totalsSince, type Totals } from './totals';

const line = (label: string, t: Totals) =>
  `${label}: ${t.count} ${t.count === 1 ? 'ride' : 'rides'} · ${t.hours.toFixed(1)} h · ${t.km.toFixed(1)} km · ${Math.round(t.kj)} kJ`;

export function RidesScreen() {
  const [rides, setRides] = useState<RideMeta[] | null>(null);
  const [del, setDel] = useState<RideMeta | null>(null);
  useEffect(() => {
    void listRides('finished')
      .then(setRides)
      .catch(() => setRides([]));
  }, []);
  if (!rides) return <p className="muted">Loading…</p>;
  if (!rides.length) return <p className="muted">No rides yet.</p>;
  const { week, month } = periodStarts(Date.now());
  return (
    <>
      <p className="muted totals" data-testid="ride-totals">
        <span>{line('This week', totalsSince(rides, week))}</span>
        <span>{line('This month', totalsSince(rides, month))}</span>
      </p>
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
            <div className="row">
              <RideChip ride={r} />
              <button className="danger" aria-label={`Delete ${r.name}`} onClick={() => setDel(r)}>
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
      {del && (
        <ConfirmDialog
          title="Delete ride?"
          text={`"${del.name}" and its recorded data will be deleted. This cannot be undone.`}
          confirmLabel="Delete"
          onCancel={() => setDel(null)}
          onConfirm={async () => {
            const id = del.id;
            setDel(null);
            await discardRide(id);
            setRides((rs) => rs?.filter((r) => r.id !== id) ?? rs);
          }}
        />
      )}
    </>
  );
}

function RideChip({ ride }: { ride: RideMeta }) {
  const strava = useStravaState(ride.id, ride.strava);
  return <StravaChip id={ride.id} strava={strava} />;
}
