/**
 * Behaviour plans (`spec/04_command_model.md` §4.1–4.5, D70–D75): settings, phases with triggers,
 * presets, and the Auto plan built from a loadout. Every setting can stay 'auto' (decided by the unit
 * in the moment) or be locked. Pure data; the unit brain in `battle.ts` reads it.
 */
import { BODIES, FORMS, weaponsOf, toolOf, type Loadout, type FormKey } from '@/data/units';

export type Dist = 'pb' | 'close' | 'medium' | 'long' | 'extreme';
/** Distance bands in cells (spec/04 §4.2 A). */
export const BANDS: Record<Dist, [number, number]> = { pb: [0, 2], close: [2, 6], medium: [6, 14], long: [14, 24], extreme: [24, 32] };
export const DIST_NAME: Record<Dist, string> = { pb: 'Point-blank', close: 'Close', medium: 'Medium', long: 'Long', extreme: 'Extreme' };

export type TargetMode = 'nearest' | 'dangerous' | 'weakest' | 'matchup' | 'clusters' | 'support' | 'heavies';
export interface Settings {
  dist: Dist | 'auto';
  /** If the enemy is closer than the preferred distance. */
  closer: 'hold' | 'back' | 'close' | 'auto';
  /** If the enemy is farther than the preferred distance. */
  farther: 'wait' | 'advance' | 'cover' | 'auto';
  cover: 'ignore' | 'handy' | 'prefer' | 'must' | 'auto';
  target: TargetMode | 'auto';
  focus: 'own' | 'group' | 'auto';
  /** Which weapon to use (one at a time, D67). */
  weapon: 'range' | 'primary' | 'secondary' | 'auto';
  tool: 'fight' | 'tool' | 'safe' | 'auto';
  /** HP % to fall back at (0 = never). */
  fallback: 0 | 25 | 50 | 75 | 'auto';
  place: 'front' | 'middle' | 'rear' | 'auto';
  spacing: 'tight' | 'normal' | 'spread' | 'auto';
  pursuit: 'room' | 'order' | 'auto';
  /** Quick room actions on own initiative or only on order (D74, default own). */
  roomActs: 'own' | 'order';
}
export const AUTO: Settings = {
  dist: 'auto',
  closer: 'auto',
  farther: 'auto',
  cover: 'auto',
  target: 'auto',
  focus: 'auto',
  weapon: 'auto',
  tool: 'auto',
  fallback: 'auto',
  place: 'auto',
  spacing: 'auto',
  pursuit: 'auto',
  roomActs: 'own',
};

export type Trigger =
  | { k: 'contact' }
  | { k: 'time'; v: number }
  | { k: 'enemyWithin'; v: number }
  | { k: 'hpBelow'; v: number }
  | { k: 'targetHpBelow'; v: number }
  | { k: 'fewEnemies'; v: number };
export interface Phase {
  /** Overrides on top of the plan's base settings. */
  s: Partial<Settings>;
  /** Weapon form to use in this phase, if the unit carries it. */
  use?: FormKey;
  /** Condition to move on to the next phase. */
  next?: Trigger[];
}
export interface Plan {
  name: string;
  base: Partial<Settings>;
  phases: Phase[];
}

export const TRIGGER_TEXT = (t: Trigger): string =>
  t.k === 'contact'
    ? 'on contact'
    : t.k === 'time'
      ? `after ${t.v} s`
      : t.k === 'enemyWithin'
        ? `enemy within ${t.v} cells`
        : t.k === 'hpBelow'
          ? `own HP below ${t.v} %`
          : t.k === 'targetHpBelow'
            ? `target HP below ${t.v} %`
            : `${t.v} or fewer enemies in view`;

/** Presets (spec/04 §4.5). */
export const PRESETS: Record<string, Plan> = {
  Assault: { name: 'Assault', base: { dist: 'close', closer: 'close', farther: 'advance', cover: 'handy', target: 'nearest', place: 'front' }, phases: [{ s: {} }] },
  Skirmisher: { name: 'Skirmisher', base: { dist: 'medium', closer: 'back', cover: 'prefer', target: 'weakest' }, phases: [{ s: {} }] },
  Overwatch: { name: 'Overwatch', base: { dist: 'long', farther: 'wait', cover: 'must', target: 'dangerous', place: 'rear', pursuit: 'room' }, phases: [{ s: {} }] },
  Marksman: { name: 'Marksman', base: { dist: 'extreme', closer: 'back', cover: 'must', target: 'support', place: 'rear' }, phases: [{ s: {} }] },
  Breacher: { name: 'Breacher', base: { dist: 'pb', closer: 'close', farther: 'advance', tool: 'tool', place: 'front' }, phases: [{ s: {} }] },
  Suppressor: { name: 'Suppressor', base: { dist: 'medium', closer: 'hold', cover: 'prefer', target: 'clusters', place: 'middle' }, phases: [{ s: {} }] },
  Grenadier: { name: 'Grenadier', base: { dist: 'medium', target: 'clusters', spacing: 'spread' }, phases: [{ s: {} }] },
  Medic: { name: 'Medic', base: { dist: 'medium', place: 'middle', tool: 'safe', cover: 'prefer' }, phases: [{ s: {} }] },
  Engineer: { name: 'Engineer', base: { dist: 'medium', place: 'middle', tool: 'tool', roomActs: 'own' }, phases: [{ s: {} }] },
  Bodyguard: { name: 'Bodyguard', base: { dist: 'close', place: 'front', focus: 'group' }, phases: [{ s: {} }] },
  Scout: { name: 'Scout', base: { dist: 'long', cover: 'prefer', pursuit: 'room', place: 'front' }, phases: [{ s: {} }] },
  Ambusher: { name: 'Ambusher', base: { dist: 'close', target: 'support', cover: 'prefer' }, phases: [{ s: {} }] },
  'Overwatch, then close': {
    name: 'Overwatch, then close',
    base: {},
    phases: [
      { s: { dist: 'long', cover: 'must', farther: 'wait', closer: 'back' }, next: [{ k: 'fewEnemies', v: 2 }, { k: 'targetHpBelow', v: 50 }] },
      { s: { dist: 'close', closer: 'close', farther: 'advance', cover: 'handy' } },
    ],
  },
  'Breach, then back off': {
    name: 'Breach, then back off',
    base: {},
    phases: [
      { s: { dist: 'close', closer: 'close', farther: 'advance', cover: 'handy' }, next: [{ k: 'hpBelow', v: 60 }, { k: 'time', v: 8 }] },
      { s: { dist: 'medium', closer: 'back', cover: 'must' } },
    ],
  },
};
export const PRESET_NAMES = Object.keys(PRESETS);

/** Range band a weapon wants. */
export function bandOf(f: FormKey): [number, number] {
  const F = FORMS[f] as { opt: number; minOpt?: number; max: number; melee?: boolean };
  if (F.melee) return [0, 1.2];
  const lo = F.minOpt ?? Math.max(1, Math.round(F.opt * 0.45));
  return [lo, F.opt];
}
export const distOfForm = (f: FormKey): Dist => {
  const o = FORMS[f].opt;
  return o <= 2 ? 'pb' : o <= 6 ? 'close' : o <= 14 ? 'medium' : o <= 24 ? 'long' : 'extreme';
};

/** Role from tools and back items (spec/04 §4.4 step 3–5). */
export function roleOf(u: Loadout): 'medic' | 'engineer' | 'breacher' | 'scout' | 'shield' | 'fighter' {
  const t = toolOf(u);
  if (t === 'medkit' || u.rear === 'medpack') return 'medic';
  if (t === 'repair' || u.body === 'engineer') return 'engineer';
  if (t === 'breacher') return 'breacher';
  if (t === 'scanner' || t === 'hacker' || u.rear === 'drone') return 'scout';
  if (t === 'shield') return 'shield';
  return 'fighter';
}

/** The Auto plan built from a loadout (spec/04 §4.4). Settings it doesn't lock stay 'auto'. */
export function autoPlan(u: Loadout): Plan {
  const ws = weaponsOf(u);
  const tough = u.body === 'heavy' || u.body === 'armoured' || (u.L.kind === 'tool' && u.L.k === 'shield');
  const role = roleOf(u);
  const base: Partial<Settings> = {};
  if (role === 'medic') Object.assign(base, { place: 'middle', tool: 'safe' });
  if (role === 'engineer') Object.assign(base, { place: 'middle' });
  if (role === 'breacher' || role === 'shield') Object.assign(base, { place: 'front' });
  if (u.stealth) Object.assign(base, { target: 'support' });
  const sorted = ws.slice().sort((a, b) => FORMS[a.k].opt - FORMS[b.k].opt);
  const short = sorted[0];
  const long = sorted[sorted.length - 1];
  if (short && long && distOfForm(short.k) !== distOfForm(long.k)) {
    if (tough)
      return {
        name: 'Auto: Breach, then back off',
        base,
        phases: [
          { s: { closer: 'close', farther: 'advance' }, use: short.k, next: [{ k: 'hpBelow', v: 60 }, { k: 'time', v: 8 }] },
          { s: { closer: 'back', cover: 'must' }, use: long.k },
        ],
      };
    return {
      name: 'Auto: Overwatch, then close',
      base,
      phases: [
        { s: { cover: 'must', farther: 'wait', closer: 'back' }, use: long.k, next: [{ k: 'fewEnemies', v: 2 }, { k: 'targetHpBelow', v: 50 }] },
        { s: { closer: 'close', farther: 'advance' }, use: short.k },
      ],
    };
  }
  const w = ws[0];
  const d = w ? distOfForm(w.k) : 'medium';
  const name =
    role === 'medic'
      ? 'Medic'
      : role === 'engineer'
        ? 'Engineer'
        : role === 'breacher'
          ? 'Breacher'
          : role === 'scout'
            ? 'Scout'
            : d === 'pb' || d === 'close'
              ? 'Assault'
              : d === 'medium'
                ? w && (FORMS[w.k] as { splash?: number }).splash
                  ? 'Grenadier'
                  : w?.k === 'heavygun'
                    ? 'Suppressor'
                    : 'Skirmisher'
                : d === 'long'
                  ? 'Overwatch'
                  : 'Marksman';
  return { name: 'Auto: ' + name, base, phases: [{ s: {} }] };
}

/** Fragile bodies fall back earlier (spec/04 §4.2 E). */
export const autoFallback = (u: Loadout): number => (u.body === 'heavy' ? 25 : BODIES[u.body].hp <= 110 ? 50 : 35);

/** One-line summary for Inspect (spec/04 §4.9). */
export function planSummary(p: Plan): string {
  const parts = p.phases.map((ph, i) => {
    const s = { ...p.base, ...ph.s };
    const bits: string[] = [];
    if (ph.use) bits.push(FORMS[ph.use].n);
    if (s.dist && s.dist !== 'auto') bits.push(DIST_NAME[s.dist]);
    if (s.cover && s.cover !== 'auto') bits.push('cover ' + s.cover);
    if (s.target && s.target !== 'auto') bits.push('targets ' + s.target);
    const tr = ph.next && i < p.phases.length - 1 ? ' → when ' + ph.next.map(TRIGGER_TEXT).join(' or ') : '';
    return (bits.join(', ') || 'auto') + tr;
  });
  return parts.join(' → ');
}
