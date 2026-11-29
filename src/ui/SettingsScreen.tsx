import { useState, useSyncExternalStore } from 'react';
import { connect, disconnect, getAuthState, isStravaConfigured, subscribeAuth } from '../strava';
import { promptInstall, useCanInstall } from './install';
import { getSettings, subscribeSettings, updateSettings, type Settings } from '../core/settings';

type NumKey = 'ftp' | 'weightKg' | 'bikeKg' | 'maxHr';

function NumField({ k, label }: { k: NumKey; label: string }) {
  const value = useSyncExternalStore(subscribeSettings, () => getSettings()[k]);
  const [text, setText] = useState<string | null>(null);
  return (
    <label className="row">
      <span className="field-label">{label}</span>
      <input
        type="number"
        inputMode="decimal"
        min={1}
        value={text ?? String(value)}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value !== '' && Number.isFinite(n) && n > 0) updateSettings({ [k]: n });
        }}
        onBlur={() => setText(null)}
      />
    </label>
  );
}

export function SettingsScreen() {
  const s = useSyncExternalStore(subscribeSettings, getSettings);
  const canInstall = useCanInstall();
  return (
    <section className="card" data-testid="settings">
      <h2>Settings</h2>
      <NumField k="ftp" label="FTP (W)" />
      <NumField k="weightKg" label="Rider weight (kg)" />
      <NumField k="bikeKg" label="Bike weight (kg)" />
      <NumField k="maxHr" label="Max HR (bpm)" />
      <label className="row">
        <input
          type="checkbox"
          checked={s.autoPause}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            updateSettings({ autoPause: e.target.checked })
          }
        />
        <span>Auto-pause in free ride</span>
      </label>
      <label className="row">
        <span className="field-label">Power display</span>
        <select
          value={s.powerDisplay}
          aria-label="Power display"
          onChange={(e) =>
            updateSettings({ powerDisplay: e.target.value === 'instant' ? 'instant' : '3s' })
          }
        >
          <option value="3s">3 s average</option>
          <option value="instant">Instantaneous</option>
        </select>
      </label>
      {canInstall && (
        <div className="row">
          <button className="sel" data-testid="install-app" onClick={() => void promptInstall()}>
            Install app
          </button>
        </div>
      )}
      <StravaSettings autoUpload={s.autoUpload} />
    </section>
  );
}

function StravaSettings({ autoUpload }: { autoUpload: boolean }) {
  const auth = useSyncExternalStore(subscribeAuth, getAuthState);
  if (!isStravaConfigured()) {
    return (
      <div data-testid="strava-settings">
        <h3>Strava</h3>
        <p className="muted">Strava not configured yet — see docs/DEPLOY.md</p>
      </div>
    );
  }
  return (
    <div data-testid="strava-settings">
      <h3>Strava</h3>
      {auth.message && !auth.connected && <p data-testid="strava-message">{auth.message}</p>}
      {auth.connected || auth.reconnect ? (
        <>
          <p className="muted">
            {auth.reconnect
              ? 'Reconnect Strava — access expired.'
              : `Connected as ${auth.firstname ?? 'Strava athlete'}`}
          </p>
          <div className="row">
            {auth.reconnect && (
              <button className="sel" onClick={connect}>
                Reconnect Strava
              </button>
            )}
            <button className="danger" onClick={() => void disconnect()}>
              Disconnect Strava
            </button>
          </div>
        </>
      ) : (
        <button className="sel" onClick={connect}>
          Connect Strava
        </button>
      )}
      <label className="row">
        <input
          type="checkbox"
          checked={autoUpload}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            updateSettings({ autoUpload: e.target.checked })
          }
        />
        <span>Upload rides to Strava automatically when saved</span>
      </label>
    </div>
  );
}
export type { Settings };
