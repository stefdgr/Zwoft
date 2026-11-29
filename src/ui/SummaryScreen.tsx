import { useEffect, useState } from 'react';
import { getSettings } from '../core/settings';
import { summarize } from '../recording/metrics';
import { discardRide, getRide, getSamples, renameRide } from '../recording/store';
import type { RideMeta, RideSummary, Sample } from '../recording/types';
import { fmtDate, fmtDuration, fmtKm, fmtKmh, fmtOpt } from './format';
import { ConfirmDialog } from './Modal';
import { RideChart } from './RideChart';
import { go } from './useHashRoute';

export function SummaryScreen({ id }: { id: string }) {
  const [ride, setRide] = useState<RideMeta | null | undefined>(undefined);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    void (async () => {
      const r = (await getRide(id)) ?? null;
      setRide(r);
      if (r) {
        setName(r.name);
        setSamples(await getSamples(id));
      }
    })().catch(() => setRide(null));
  }, [id]);

  if (ride === undefined) return <p className="muted">Loading…</p>;
  if (ride === null || ride.status === 'discarded') return <p className="muted">Ride not found.</p>;

  const s: RideSummary = ride.summary ?? summarize(samples, getSettings().ftp);
  const stats: [string, string][] = [
    ['Duration', fmtDuration(s.movingS)],
    ['Distance', `${fmtKm(s.distanceM)} km`],
    ['Avg power', `${fmtOpt(s.avgPower)} W`],
    ['Max power', `${fmtOpt(s.maxPower)} W`],
    ['NP', `${fmtOpt(s.np)} W`],
    ['IF', fmtOpt(s.intensityFactor, 2)],
    ['TSS', fmtOpt(s.tss)],
    ['Energy', `${s.kj.toFixed(0)} kJ`],
    ['Avg HR', `${fmtOpt(s.avgHr)} bpm`],
    ['Max HR', `${fmtOpt(s.maxHr)} bpm`],
    ['Avg cadence', `${fmtOpt(s.avgCadence)} rpm`],
    ['Avg speed', `${fmtKmh(s.avgSpeed)} km/h`],
  ];

  return (
    <div className="summary" data-testid="summary">
      <section className="card">
        <p className="muted">{fmtDate(ride.startedAt)}</p>
        <label className="row">
          <input
            className="name-input"
            value={name}
            aria-label="Ride name"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div className="stats">
          {stats.map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <span>{v}</span>
            </div>
          ))}
        </div>
      </section>
      <RideChart samples={samples} />
      <section className="card">
        <p className="muted" data-testid="strava-placeholder">
          Upload to Strava — coming in milestone 4.
        </p>
        <div className="row">
          <button
            className="sel"
            onClick={async () => {
              await renameRide(id, name.trim() || ride.name);
              go('#/rides');
            }}
          >
            Save
          </button>
          <button className="danger" onClick={() => setConfirm(true)}>
            Discard
          </button>
        </div>
      </section>
      {confirm && (
        <ConfirmDialog
          title="Discard ride?"
          text="This deletes the ride and its recorded data."
          confirmLabel="Discard"
          onCancel={() => setConfirm(false)}
          onConfirm={async () => {
            await discardRide(id);
            go('#/rides');
          }}
        />
      )}
    </div>
  );
}
