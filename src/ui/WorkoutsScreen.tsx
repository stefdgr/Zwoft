import { useCallback, useEffect, useState } from 'react';
import { getSettings } from '../core/settings';
import { IMPORT_ACCEPT, serializeZwo } from '../workout/formats';
import { importFiles, listAllWorkouts, removeUserWorkout } from '../workout/library';
import { estimateTss, totalDuration, type Workout } from '../workout/model';
import { downloadText, safeFileName } from './download';
import { fmtDuration } from './format';
import { ConfirmDialog } from './Modal';
import { ProfileSvg } from './ProfileSvg';
import { go } from './useHashRoute';

type Filter = 'all' | 'builtin' | 'mine';

export function WorkoutsScreen() {
  const [list, setList] = useState<Workout[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [del, setDel] = useState<Workout | null>(null);
  const ftp = getSettings().ftp;

  const reload = useCallback(() => {
    void listAllWorkouts().then(setList);
  }, []);
  useEffect(reload, [reload]);

  const onImport = async (files: FileList | null) => {
    if (!files?.length) return;
    const res = await importFiles([...files]);
    setWarnings(res.warnings);
    reload();
  };

  const shown = (list ?? []).filter(
    (w) =>
      filter === 'all' || (filter === 'builtin' ? w.source === 'builtin' : w.source !== 'builtin'),
  );

  return (
    <div className="workouts">
      <div className="row">
        {(['all', 'builtin', 'mine'] as const).map((f) => (
          <button
            key={f}
            className={`chip-btn ${filter === f ? 'sel' : ''}`}
            onClick={() => setFilter(f)}
          >
            {f === 'all' ? 'All' : f === 'builtin' ? 'Built-in' : 'Mine'}
          </button>
        ))}
        <span className="spacer" />
        <label className="btn-like">
          Import
          <input
            type="file"
            multiple
            accept={IMPORT_ACCEPT}
            data-testid="import-input"
            onChange={(e) => {
              void onImport(e.target.files);
              e.target.value = '';
            }}
          />
        </label>
        <button onClick={() => go('#/builder')}>New workout</button>
      </div>
      {warnings.length > 0 && (
        <div className="banner" role="status" data-testid="import-warnings">
          {warnings.map((w, i) => (
            <div key={i}>{w}</div>
          ))}
        </div>
      )}
      {!list && <p className="muted">Loading…</p>}
      <div className="cards">
        {shown.map((w) => (
          <article className="card workout-card" key={w.id} data-testid="workout-card">
            <h3 className="wc-title">{w.name}</h3>
            <p className="muted wc-meta">
              {fmtDuration(totalDuration(w))} · TSS {estimateTss(w, ftp)}
              {w.source === 'builtin' ? ' · built-in' : ''}
            </p>
            <ProfileSvg workout={w} ftp={ftp} className="mini" />
            <div className="row">
              <button
                className="sel"
                onClick={() => go(`#/ride?workout=${encodeURIComponent(w.id)}`)}
              >
                Ride
              </button>
              <button onClick={() => go(`#/builder/${encodeURIComponent(w.id)}`)}>
                {w.source === 'builtin' ? 'Copy & edit' : 'Edit'}
              </button>
              <button
                onClick={() =>
                  downloadText(`${safeFileName(w.name)}.zwo`, serializeZwo(w, getSettings().ftp))
                }
              >
                Export .zwo
              </button>
              {w.source !== 'builtin' && (
                <button className="danger" onClick={() => setDel(w)}>
                  Delete
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
      {del && (
        <ConfirmDialog
          title="Delete workout?"
          text={`"${del.name}" will be removed.`}
          confirmLabel="Delete"
          onCancel={() => setDel(null)}
          onConfirm={async () => {
            await removeUserWorkout(del.id);
            setDel(null);
            reload();
          }}
        />
      )}
    </div>
  );
}
