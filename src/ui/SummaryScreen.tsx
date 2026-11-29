import { useEffect, useState, useSyncExternalStore } from 'react';
import { getSettings, subscribeSettings, updateSettings } from '../core/settings';
import { summarize } from '../recording/metrics';
import { discardRide, getRide, getSamples, renameRide } from '../recording/store';
import type { RideMeta, RideSummary, Sample } from '../recording/types';
import { encodeActivity } from '../export/fit';
import { isStravaConfigured, queueAfterSave, queueUpload } from '../strava';
import { RAMP_TEST_ID } from '../workout/builtin';
import { fmtDate, fmtDuration, fmtKm, fmtKmh, fmtOpt } from './format';
import { ConfirmDialog } from './Modal';
import { RideChart } from './RideChart';
import { downloadBytes } from './download';
import { StravaChip, useStravaState } from './StravaChip';
import { go } from './useHashRoute';

/** Highest 60-sample mean power (undefined for rides shorter than a minute). */
function bestMinutePower(samples: Sample[]): number | undefined {
  let best: number | undefined;
  let sum = 0;
  samples.forEach((x, i) => {
    sum += x.power ?? 0;
    if (i >= 60) sum -= samples[i - 60]!.power ?? 0;
    if (i >= 59 && (best === undefined || sum / 60 > best)) best = sum / 60;
  });
  return best;
}

export function SummaryScreen({ id }: { id: string }) {
  const [ride, setRide] = useState<RideMeta | null | undefined>(undefined);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState(false);
  const strava = useStravaState(id, ride?.strava);
  const ftpNow = useSyncExternalStore(subscribeSettings, () => getSettings().ftp);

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

  const best1min = ride.workoutId === RAMP_TEST_ID ? bestMinutePower(samples) : undefined;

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
      {best1min !== undefined && (
        <section className="card" data-testid="ramp-result">
          <strong>Estimated FTP: {Math.round(best1min * 0.75)} W (75 % of best 1-min power)</strong>
          <p className="muted">Best 1-minute power: {Math.round(best1min)} W.</p>
          <div className="row">
            <button
              className="sel"
              data-testid="set-ftp"
              onClick={() => updateSettings({ ftp: Math.round(best1min * 0.75) })}
            >
              Set as my FTP
            </button>
            {ftpNow === Math.round(best1min * 0.75) && <span className="muted">FTP is set.</span>}
          </div>
        </section>
      )}
      <RideChart samples={samples} />
      <section className="card">
        <div className="row">
          <StravaChip id={id} strava={strava} />
          {isStravaConfigured() && (!strava || strava.status === 'pending') && (
            <button
              data-testid="upload-strava"
              onClick={async () => {
                await renameRide(id, name.trim() || ride.name);
                await queueUpload(id);
              }}
            >
              Upload to Strava
            </button>
          )}
          <button
            data-testid="download-fit"
            onClick={() => void downloadFit(ride, samples, name, s.ftp)}
          >
            Download .FIT
          </button>
        </div>
        <div className="row">
          <button
            className="sel"
            onClick={async () => {
              await renameRide(id, name.trim() || ride.name);
              await queueAfterSave(id);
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

const pad = (n: number) => String(n).padStart(2, '0');

function downloadFit(ride: RideMeta, samples: Sample[], name: string, ftp: number): void {
  const d = new Date(ride.startedAt);
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  const bytes = encodeActivity({ ...ride, name: name.trim() || ride.name }, samples, { ftp });
  downloadBytes(`zwoft-${stamp}.fit`, bytes);
}
