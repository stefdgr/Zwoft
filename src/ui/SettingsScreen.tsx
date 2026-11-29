import { useState, useSyncExternalStore } from 'react';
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
    </section>
  );
}
export type { Settings };
