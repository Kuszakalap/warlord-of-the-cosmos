/**
 * Rosters and groups before deployment (D84–D90, D95, `spec/04` §4.15).
 * Defenders: 5 random types, types 4–5 have 2 full rerolls each, 0–10 per type.
 * Attackers: 3 types (globally sourced), 2 full rerolls each.
 * Both sides: 15 soldiers at most (D95, replaces 25 vs 40).
 */
import { rng, childSeed } from '@/shared/rng';
import { BODIES, FORMS, TOOLS, genUnit, type Loadout } from '@/data/units';
import { autoPlan, type Plan } from './plans';

export type Side = 'att' | 'def';
/** Most soldiers per side (D95: 15 vs 15). */
export const MAX_UNITS = 15;
export interface UnitType {
  id: number;
  seed: number;
  loadout: Loadout;
  name: string;
  rerollsLeft: number;
}
export interface Roster {
  side: Side;
  types: UnitType[];
  counts: number[];
  max: number;
  perTypeMax: number;
}
export interface GroupSpec {
  name: string;
  /** Units per roster type (groups may mix types, D89). */
  counts: number[];
  /** Plan: 'auto' (each unit's Auto plan) or a preset name. */
  plan: string;
  /** Attackers: entry room index; defenders: starting room index. -1 = auto. */
  start: number;
  /** Group colour for markers and order arrows (UI only; picked by the player). */
  color?: string;
  /** Room actions: automatic when needed (default) or manual (D93). */
  acts?: 'auto' | 'manual';
}
/** Default group colours: distinct from the side hues and the fixed armour colours (D66). */
export const GROUP_COLOURS = ['#ffd166', '#c792ea', '#9ef07a', '#ff8fab', '#ffb36b', '#f472d0', '#8fb3ff', '#e9e46a', '#d4a373', '#a3e4ff'];

export function typeName(u: Loadout): string {
  const body = BODIES[u.body].n.replace(' trooper', '').replace(' suit', '').replace(' rig', '');
  const w = FORMS[u.R.k].n.replace(' rifle', '');
  const extra = u.L.kind === 'form' ? ' + ' + FORMS[u.L.k].n.replace(' rifle', '') : u.L.kind === 'tool' ? ' + ' + TOOLS[u.L.k].n.replace('Riot ', '').replace(' kit', '').replace(' tool', '') : '';
  return `${body} ${w}${extra}`;
}
function makeType(id: number, seed: number, rerolls: number): UnitType {
  const loadout = genUnit(rng(seed));
  return { id, seed, loadout, name: typeName(loadout), rerollsLeft: rerolls };
}

export function newRoster(side: Side, seed: number): Roster {
  const r = rng(seed * 131 + (side === 'att' ? 7 : 3));
  if (side === 'def') {
    const types = [0, 1, 2, 3, 4].map((i) => makeType(i, childSeed(r), i >= 3 ? 2 : 0));
    return { side, types, counts: [3, 3, 3, 3, 3], max: MAX_UNITS, perTypeMax: 10 };
  }
  const types = [0, 1, 2].map((i) => makeType(i, childSeed(r), 2));
  return { side, types, counts: [5, 5, 5], max: MAX_UNITS, perTypeMax: MAX_UNITS };
}

/** A full reroll of one type (D87, D88). */
export function rerollType(ro: Roster, i: number): boolean {
  const t = ro.types[i];
  if (!t || t.rerollsLeft <= 0) return false;
  const seed = childSeed(rng(t.seed * 977 + t.rerollsLeft));
  ro.types[i] = { ...makeType(t.id, seed, t.rerollsLeft - 1) };
  return true;
}

export const total = (ro: Roster): number => ro.counts.reduce((a, b) => a + b, 0);

/** Clamp counts to the per-type and total limits. */
export function setCount(ro: Roster, i: number, n: number): void {
  const others = total(ro) - ro.counts[i]!;
  ro.counts[i] = Math.max(0, Math.min(ro.perTypeMax, n, ro.max - others));
}

/** The AI fills its roster to the maximum (D90); a simple even spread for now (no overarching personality yet). */
export function aiFill(ro: Roster): void {
  ro.counts = ro.types.map(() => 0);
  let i = 0;
  while (total(ro) < ro.max) {
    if (ro.counts[i]! < ro.perTypeMax) ro.counts[i]!++;
    i = (i + 1) % ro.types.length;
    if (ro.counts.every((c) => c >= ro.perTypeMax)) break;
  }
}

/** Starting suggestion: one group per type, a type with more than 6 units split in two (spec/04 §4.15). */
export function autoGroups(ro: Roster): GroupSpec[] {
  const out: GroupSpec[] = [];
  ro.types.forEach((t, i) => {
    const n = ro.counts[i]!;
    if (!n) return;
    const parts = n > 6 ? [Math.ceil(n / 2), Math.floor(n / 2)] : [n];
    parts.forEach((p, k) => {
      const counts = ro.types.map(() => 0);
      counts[i] = p;
      out.push({ name: t.name + (parts.length > 1 ? ' ' + 'AB'[k] : ''), counts, plan: 'auto', start: -1, color: GROUP_COLOURS[out.length % GROUP_COLOURS.length]! });
    });
  });
  return out.slice(0, 10);
}

/** Checks that groups use exactly the roster (every unit in one group). */
export function groupsMatch(ro: Roster, gs: GroupSpec[]): boolean {
  return ro.counts.every((c, i) => gs.reduce((s, g) => s + (g.counts[i] ?? 0), 0) === c) && gs.length >= 1 && gs.length <= 10;
}

export const planFor = (u: Loadout, plan: string, presets: Record<string, Plan>): Plan => (plan === 'auto' ? autoPlan(u) : (presets[plan] ?? autoPlan(u)));
