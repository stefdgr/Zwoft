import { blockDuration, newWorkoutId, type Block, type Workout } from '../model';
import { parseXml, type XmlElement } from './miniXml';
import type { ParseResult } from './types';

const num = (el: XmlElement, ...names: string[]): number | undefined => {
  for (const n of names) {
    const v = el.getAttribute(n);
    if (v !== null && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  }
  return undefined;
};
const text = (root: XmlElement, tag: string): string | undefined => {
  const el = root.children.find((c) => c.tagName.toLowerCase() === tag);
  return el?.textContent?.trim() || undefined;
};

export function parseZwo(xml: string): ParseResult {
  let root: XmlElement;
  try {
    root = parseXml(xml);
  } catch {
    throw new Error('Not a valid .zwo file');
  }
  if (root.tagName.toLowerCase() !== 'workout_file') throw new Error('Not a .zwo workout file');
  const sport = text(root, 'sporttype');
  if (sport && sport.toLowerCase() !== 'bike') throw new Error(`Unsupported sport type: ${sport}`);

  const warnings: string[] = [];
  const blocks: Block[] = [];
  const messages: { at: number; text: string }[] = [];
  const body = root.children.find((c) => c.tagName.toLowerCase() === 'workout');
  let t = 0;

  for (const el of body ? body.children : []) {
    const tag = el.tagName.toLowerCase();
    const cadence = num(el, 'Cadence');
    const duration = num(el, 'Duration');
    let block: Block | null = null;
    switch (tag) {
      case 'warmup':
      case 'cooldown':
      case 'ramp': {
        const from = num(el, 'PowerLow');
        const to = num(el, 'PowerHigh');
        if (duration === undefined || from === undefined || to === undefined) break;
        block = { type: 'ramp', duration, from, to, cadence };
        break;
      }
      case 'steadystate': {
        const lo = num(el, 'PowerLow');
        const hi = num(el, 'PowerHigh');
        const power =
          num(el, 'Power') ?? (lo !== undefined && hi !== undefined ? (lo + hi) / 2 : (lo ?? hi));
        if (duration === undefined || power === undefined) break;
        block = { type: 'steady', duration, power, cadence };
        break;
      }
      case 'intervalst': {
        const repeat = num(el, 'Repeat');
        const onD = num(el, 'OnDuration');
        const offD = num(el, 'OffDuration');
        const onP = num(el, 'OnPower', 'PowerOnHigh', 'PowerOnLow');
        const offP = num(el, 'OffPower', 'PowerOffLow', 'PowerOffHigh');
        if ([repeat, onD, offD, onP, offP].some((v) => v === undefined)) break;
        block = {
          type: 'intervals',
          repeat: repeat!,
          on: { duration: onD!, power: onP!, cadence },
          off: { duration: offD!, power: offP!, cadence: num(el, 'CadenceResting') },
        };
        break;
      }
      case 'freeride':
      case 'maxeffort':
        if (duration === undefined) break;
        block = { type: 'free', duration };
        break;
      default:
        warnings.push(`Skipped unknown element <${el.tagName}>`);
        continue;
    }
    if (!block) {
      warnings.push(`Skipped incomplete <${el.tagName}>`);
      continue;
    }
    for (const ev of el.children) {
      if (ev.tagName.toLowerCase() !== 'textevent') continue;
      const msg = ev.getAttribute('message');
      if (msg) messages.push({ at: t + (num(ev, 'timeoffset') ?? 0), text: msg });
    }
    blocks.push(stripUndefined(block));
    t += blockDuration(block);
  }
  if (!blocks.length) warnings.push('No workout blocks found');

  const workout: Workout = {
    id: newWorkoutId(),
    name: text(root, 'name') ?? 'Imported workout',
    description: text(root, 'description'),
    author: text(root, 'author'),
    source: 'import',
    blocks,
    messages: messages.length ? messages.sort((a, b) => a.at - b.at) : undefined,
  };
  return { workout, warnings };
}

function stripUndefined<T extends object>(o: T): T {
  return JSON.parse(JSON.stringify(o)) as T;
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r4 = (n: number) => String(Math.round(n * 10000) / 10000);

/** Serialise to Zwift .zwo. Absolute-watt workouts are converted using `ftp`. */
export function serializeZwo(w: Workout, ftp = 250): string {
  const k = w.absoluteWatts ? 1 / ftp : 1;
  const msgs = w.messages ?? [];
  let start = 0;
  const events = (len: number): string => {
    const end = start + len;
    const inside = msgs.filter((m) => m.at >= start && m.at < end);
    return inside
      .map((m) => `\n      <textevent timeoffset="${r4(m.at - start)}" message="${esc(m.text)}"/>`)
      .join('');
  };
  const wrap = (tag: string, attrs: string, len: number) => {
    const ev = events(len);
    start += len;
    return ev ? `    <${tag} ${attrs}>${ev}\n    </${tag}>` : `    <${tag} ${attrs}/>`;
  };
  const cad = (c?: number, name = 'Cadence') => (c ? ` ${name}="${c}"` : '');
  const lines = w.blocks.map((b) => {
    switch (b.type) {
      case 'steady':
        return wrap(
          'SteadyState',
          `Duration="${b.duration}" Power="${r4(b.power * k)}"${cad(b.cadence)}`,
          b.duration,
        );
      case 'ramp':
        return wrap(
          'Ramp',
          `Duration="${b.duration}" PowerLow="${r4(b.from * k)}" PowerHigh="${r4(b.to * k)}"${cad(b.cadence)}`,
          b.duration,
        );
      case 'intervals':
        return wrap(
          'IntervalsT',
          `Repeat="${b.repeat}" OnDuration="${b.on.duration}" OffDuration="${b.off.duration}" OnPower="${r4(b.on.power * k)}" OffPower="${r4(b.off.power * k)}"${cad(b.on.cadence)}${cad(b.off.cadence, 'CadenceResting')}`,
          blockDuration(b),
        );
      case 'free':
        return wrap('FreeRide', `Duration="${b.duration}"`, b.duration);
    }
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<workout_file>
  <author>${esc(w.author ?? '')}</author>
  <name>${esc(w.name)}</name>
  <description>${esc(w.description ?? '')}</description>
  <sportType>bike</sportType>
  <workout>
${lines.join('\n')}
  </workout>
</workout_file>
`;
}
