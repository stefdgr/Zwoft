import { useEffect, useState } from 'react';
import { getSettings } from '../core/settings';
import { serializeZwo } from '../workout/formats';
import { copyWorkout, getWorkoutById, saveUserWorkout } from '../workout/library';
import {
  estimateTss,
  newWorkoutId,
  totalDuration,
  toWatts,
  type Block,
  type Workout,
} from '../workout/model';
import { downloadText, safeFileName } from './download';
import { fmtDuration, parseDuration } from './format';
import { ProfileSvg } from './ProfileSvg';
import { go } from './useHashRoute';

const blank = (): Workout => ({
  id: newWorkoutId(),
  name: 'New workout',
  source: 'user',
  blocks: [
    { type: 'ramp', duration: 600, from: 0.5, to: 0.75 },
    { type: 'steady', duration: 600, power: 0.8 },
    { type: 'ramp', duration: 300, from: 0.6, to: 0.4 },
  ],
});

/** Builder edits FTP-relative powers; convert absolute-watt workouts once on load. */
function toRelative(w: Workout, ftp: number): Workout {
  if (!w.absoluteWatts) return w;
  const f = (v: number) => Math.round((v / ftp) * 1000) / 1000;
  const blocks = w.blocks.map((b): Block => {
    switch (b.type) {
      case 'steady':
        return { ...b, power: f(b.power) };
      case 'ramp':
        return { ...b, from: f(b.from), to: f(b.to) };
      case 'intervals':
        return {
          ...b,
          on: { ...b.on, power: f(b.on.power) },
          off: { ...b.off, power: f(b.off.power) },
        };
      default:
        return b;
    }
  });
  return { ...w, blocks, absoluteWatts: undefined };
}

function DurationField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (s: number) => void;
}) {
  const [text, setText] = useState(fmtDuration(value));
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setText(fmtDuration(value));
  }, [value, editing]);
  const commit = () => {
    setEditing(false);
    const s = parseDuration(text);
    if (Number.isFinite(s) && s > 0) onChange(s);
    else setText(fmtDuration(value));
  };
  return (
    <label className="field">
      <small>{label}</small>
      <input
        type="text"
        inputMode="numeric"
        value={text}
        aria-label={label}
        onFocus={() => setEditing(true)}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
    </label>
  );
}

function NumField({
  label,
  value,
  onChange,
  min,
  max,
  suffix,
  optional,
}: {
  label: string;
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  min: number;
  max: number;
  suffix?: string;
  optional?: boolean;
}) {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  useEffect(() => {
    setText((t) =>
      Number(t) === value || (t === '' && value === undefined) ? t : String(value ?? ''),
    );
  }, [value]);
  return (
    <label className="field">
      <small>
        {label}
        {suffix ? ` · ${suffix}` : ''}
      </small>
      <input
        type="number"
        inputMode="decimal"
        value={text}
        aria-label={label}
        min={min}
        max={max}
        onChange={(e) => {
          setText(e.target.value);
          if (e.target.value === '' && optional) return onChange(undefined);
          const n = Number(e.target.value);
          if (Number.isFinite(n) && n >= min && n <= max) onChange(n);
        }}
      />
    </label>
  );
}

const pct = (v: number) => Math.round(v * 1000) / 10;
const frac = (v: number | undefined) => (v === undefined ? 0 : v / 100);

function BlockEditor({
  b,
  ftp,
  onChange,
}: {
  b: Block;
  ftp: number;
  onChange: (b: Block) => void;
}) {
  const w = (v: number) => `${Math.round(v * ftp)} W`;
  switch (b.type) {
    case 'steady':
      return (
        <div className="fields">
          <DurationField
            label="Duration"
            value={b.duration}
            onChange={(d) => onChange({ ...b, duration: d })}
          />
          <NumField
            label="Power"
            suffix={`% FTP (${w(b.power)})`}
            value={pct(b.power)}
            min={1}
            max={300}
            onChange={(v) => onChange({ ...b, power: frac(v) })}
          />
          <NumField
            label="Cadence"
            suffix="rpm"
            optional
            value={b.cadence}
            min={30}
            max={200}
            onChange={(v) => onChange({ ...b, cadence: v })}
          />
        </div>
      );
    case 'ramp':
      return (
        <div className="fields">
          <DurationField
            label="Duration"
            value={b.duration}
            onChange={(d) => onChange({ ...b, duration: d })}
          />
          <NumField
            label="From"
            suffix={`% FTP (${w(b.from)})`}
            value={pct(b.from)}
            min={1}
            max={300}
            onChange={(v) => onChange({ ...b, from: frac(v) })}
          />
          <NumField
            label="To"
            suffix={`% FTP (${w(b.to)})`}
            value={pct(b.to)}
            min={1}
            max={300}
            onChange={(v) => onChange({ ...b, to: frac(v) })}
          />
          <NumField
            label="Cadence"
            suffix="rpm"
            optional
            value={b.cadence}
            min={30}
            max={200}
            onChange={(v) => onChange({ ...b, cadence: v })}
          />
        </div>
      );
    case 'intervals':
      return (
        <div className="fields">
          <NumField
            label="Repeat"
            value={b.repeat}
            min={1}
            max={99}
            onChange={(v) => onChange({ ...b, repeat: Math.round(v ?? 1) })}
          />
          <DurationField
            label="On time"
            value={b.on.duration}
            onChange={(d) => onChange({ ...b, on: { ...b.on, duration: d } })}
          />
          <NumField
            label="On power"
            suffix={`% FTP (${w(b.on.power)})`}
            value={pct(b.on.power)}
            min={1}
            max={300}
            onChange={(v) => onChange({ ...b, on: { ...b.on, power: frac(v) } })}
          />
          <DurationField
            label="Off time"
            value={b.off.duration}
            onChange={(d) => onChange({ ...b, off: { ...b.off, duration: d } })}
          />
          <NumField
            label="Off power"
            suffix={`% FTP (${w(b.off.power)})`}
            value={pct(b.off.power)}
            min={1}
            max={300}
            onChange={(v) => onChange({ ...b, off: { ...b.off, power: frac(v) } })}
          />
          <NumField
            label="Cadence"
            suffix="rpm"
            optional
            value={b.on.cadence}
            min={30}
            max={200}
            onChange={(v) => onChange({ ...b, on: { ...b.on, cadence: v } })}
          />
        </div>
      );
    case 'free':
      return (
        <div className="fields">
          <DurationField
            label="Duration"
            value={b.duration}
            onChange={(d) => onChange({ ...b, duration: d })}
          />
          <span className="muted field">No ERG — simulation at 0 % grade</span>
        </div>
      );
  }
}

const TYPES: Block['type'][] = ['steady', 'ramp', 'intervals', 'free'];
const TYPE_LABEL: Record<Block['type'], string> = {
  steady: 'Steady',
  ramp: 'Ramp',
  intervals: 'Intervals',
  free: 'Free ride',
};

function convert(b: Block, type: Block['type']): Block {
  if (b.type === type) return b;
  const dur = b.type === 'intervals' ? b.on.duration + b.off.duration : b.duration;
  const p = b.type === 'steady' ? b.power : b.type === 'ramp' ? b.to : 0.75;
  switch (type) {
    case 'steady':
      return { type, duration: dur, power: p };
    case 'ramp':
      return { type, duration: dur, from: Math.max(0.4, p - 0.2), to: p };
    case 'intervals':
      return {
        type,
        repeat: 5,
        on: { duration: 180, power: 1.1 },
        off: { duration: 180, power: 0.5 },
      };
    case 'free':
      return { type, duration: dur };
  }
}

function clone(b: Block): Block {
  return structuredClone(b);
}

export function BuilderScreen({ id }: { id?: string }) {
  const ftp = getSettings().ftp;
  const [w, setW] = useState<Workout | null>(id ? null : blank());
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!id) return;
    void getWorkoutById(id).then((found) => {
      if (!found) return setMissing(true);
      const rel = toRelative(found, ftp);
      setW(found.source === 'user' ? rel : copyWorkout(rel));
    });
  }, [id, ftp]);

  if (missing) return <p className="muted">Workout not found.</p>;
  if (!w) return <p className="muted">Loading…</p>;

  const setBlocks = (blocks: Block[]) => setW({ ...w, blocks });
  const patch = (i: number, b: Block) => setBlocks(w.blocks.map((x, j) => (j === i ? b : x)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= w.blocks.length) return;
    const next = [...w.blocks];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setBlocks(next);
  };
  const dur = totalDuration(w);
  const peak = Math.max(
    0,
    ...w.blocks.map((b) =>
      b.type === 'steady'
        ? b.power
        : b.type === 'ramp'
          ? Math.max(b.from, b.to)
          : b.type === 'intervals'
            ? Math.max(b.on.power, b.off.power)
            : 0,
    ),
  );

  return (
    <div className="builder">
      <section className="card">
        <label className="field wide">
          <small>Name</small>
          <input
            className="name-input"
            value={w.name}
            aria-label="Workout name"
            onChange={(e) => setW({ ...w, name: e.target.value })}
          />
        </label>
        <label className="field wide">
          <small>Description</small>
          <textarea
            value={w.description ?? ''}
            aria-label="Description"
            rows={2}
            onChange={(e) => setW({ ...w, description: e.target.value || undefined })}
          />
        </label>
        <ProfileSvg workout={w} ftp={ftp} className="big" ftpLine />
        <p className="muted" data-testid="builder-stats">
          {fmtDuration(dur)} · TSS {estimateTss(w, ftp)} · peak {toWatts(w, peak, ftp)} W at FTP{' '}
          {ftp} W · dashed line = 100 % FTP
        </p>
      </section>

      <ol className="blocks">
        {w.blocks.map((b, i) => (
          <li key={i} className="card block" data-testid="block">
            <div className="row">
              <strong>{i + 1}.</strong>
              <select
                aria-label="Block type"
                value={b.type}
                onChange={(e) => patch(i, convert(b, e.target.value as Block['type']))}
              >
                {TYPES.map((t) => (
                  <option key={t} value={t}>
                    {TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
              <span className="spacer" />
              <button aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                ↑
              </button>
              <button
                aria-label="Move down"
                disabled={i === w.blocks.length - 1}
                onClick={() => move(i, 1)}
              >
                ↓
              </button>
              <button
                aria-label="Duplicate"
                onClick={() =>
                  setBlocks([...w.blocks.slice(0, i + 1), clone(b), ...w.blocks.slice(i + 1)])
                }
              >
                ⧉
              </button>
              <button
                className="danger"
                aria-label="Delete block"
                onClick={() => setBlocks(w.blocks.filter((_, j) => j !== i))}
              >
                ✕
              </button>
            </div>
            <BlockEditor b={b} ftp={ftp} onChange={(nb) => patch(i, nb)} />
          </li>
        ))}
      </ol>

      <div className="row">
        <button
          onClick={() => setBlocks([...w.blocks, { type: 'steady', duration: 300, power: 0.75 }])}
        >
          + Add block
        </button>
        <span className="spacer" />
        <button onClick={() => downloadText(`${safeFileName(w.name)}.zwo`, serializeZwo(w, ftp))}>
          Export .zwo
        </button>
        <button onClick={() => go('#/workouts')}>Cancel</button>
        <button
          className="sel"
          disabled={!w.blocks.length || !w.name.trim()}
          onClick={async () => {
            await saveUserWorkout({ ...w, name: w.name.trim() });
            go('#/workouts');
          }}
        >
          Save
        </button>
      </div>
    </div>
  );
}
