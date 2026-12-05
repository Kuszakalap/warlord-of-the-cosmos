/**
 * Soldier-scale unit model data (`spec/03_unit_model.md`, soldier-scale draft).
 * Pure data and small helpers: no DOM, no rendering. Values must match spec/03.
 */
import { pick, type Rng } from '@/shared/rng';

export const DMG = ['kinetic', 'laser', 'plasma', 'ion', 'explosive'] as const;
export type DmgType = (typeof DMG)[number];

export interface DmgInfo {
  n: string;
  raw: number;
  burn?: number;
  fx: string;
}
export const DMG_INFO: Record<DmgType, DmgInfo> = {
  kinetic: { n: 'Kinetic', raw: 1.0, fx: 'Plain damage. Shoots through soft cover.' },
  laser: { n: 'Laser', raw: 1.0, fx: 'Loses only half as much accuracy with range. Only 60 % damage through steam or smoke.' },
  plasma: {
    n: 'Plasma',
    raw: 0.65,
    burn: 0.15,
    fx: 'Hits set the target burning for 3 s (adds 15 % of the hit damage per second while hits keep landing). Each hit leaves a 1-cell fire for 3 s. Sprinklers put fires out.',
  },
  ion: {
    n: 'Ion',
    raw: 0.7,
    fx: 'Every 40 ion damage shuts electronics down for 3 s (turrets, cameras, blast doors). Synth bodies are stunned for 1 s.',
  },
  explosive: { n: 'Explosive', raw: 0.75, fx: 'Splash +1 cell. Damages cover and barricades. Hurts friends too.' },
};

/** Armour: % of damage let through, in DMG order (spec/05 §4.11 C, D53). Set A = grey, B = light blue (D66). */
export const ARMOUR = {
  composite: { n: 'Composite plate', set: 'A', thru: [40, 60, 120, 80, 100] },
  impactgel: { n: 'Impact gel', set: 'B', thru: [40, 100, 80, 60, 120] },
  reflective: { n: 'Reflective weave', set: 'B', thru: [120, 40, 100, 60, 80] },
  prism: { n: 'Prism plating', set: 'A', thru: [80, 40, 120, 100, 60] },
  ceramic: { n: 'Thermal ceramic', set: 'A', thru: [60, 80, 40, 100, 120] },
  cryo: { n: 'Cryo jacket', set: 'B', thru: [100, 60, 40, 120, 80] },
  mesh: { n: 'Insulated mesh', set: 'B', thru: [100, 120, 80, 40, 60] },
  lattice: { n: 'Grounding lattice', set: 'A', thru: [120, 80, 60, 40, 100] },
  barrier: { n: 'Barrier field', set: 'B', thru: [80, 100, 60, 120, 40] },
  blastgel: { n: 'Blast gel', set: 'A', thru: [60, 120, 100, 80, 40] },
} as const satisfies Record<string, { n: string; set: 'A' | 'B'; thru: readonly number[] }>;
export type ArmourKey = keyof typeof ARMOUR;
export const ARMOUR_KEYS = Object.keys(ARMOUR) as ArmourKey[];

/** Armour variant outline colour (D66): fixed for every side. */
export const ARMOUR_COL = { A: 0xa9b6bb, B: 0x7fd0ff } as const;

/** Fraction of damage of `type` that `armour` lets through. */
export const thru = (armour: ArmourKey, type: DmgType): number => ARMOUR[armour].thru[DMG.indexOf(type)]! / 100;
export const strongVs = (a: ArmourKey): DmgType => DMG[ARMOUR[a].thru.indexOf(40)]!;
export const weakVs = (a: ArmourKey): DmgType => DMG[ARMOUR[a].thru.indexOf(120)]!;

export interface Body {
  n: string;
  hp: number;
  speed: number;
  sight: number;
  heavyOneArm?: boolean;
  electronic?: boolean;
  gasImmune?: boolean;
  repairOnly?: boolean;
  stealthBias?: boolean;
  toolSpeed?: number;
  note: string;
}
const BODY_DATA = {
  light: { n: 'Light trooper', hp: 100, speed: 3.0, sight: 12, note: 'Fast and quiet.' },
  armoured: { n: 'Armoured trooper', hp: 130, speed: 2.6, sight: 12, note: 'All-rounder.' },
  heavy: { n: 'Heavy suit', hp: 170, speed: 2.0, sight: 11, heavyOneArm: true, note: 'Slow and tough; holds a two-handed weapon in one arm.' },
  synth: {
    n: 'Synth',
    hp: 120,
    speed: 2.6,
    sight: 13,
    electronic: true,
    gasImmune: true,
    repairOnly: true,
    note: 'Machine: immune to gas; stunned by ion; repaired, not healed.',
  },
  infiltrator: { n: 'Infiltrator suit', hp: 85, speed: 3.2, sight: 12, stealthBias: true, note: 'Fragile; usually carries a stealth field.' },
  engineer: { n: 'Engineer rig', hp: 110, speed: 2.6, sight: 12, toolSpeed: 1.5, note: 'Tools and room actions 1.5× faster.' },
} as const satisfies Record<string, Body>;
export type BodyKey = keyof typeof BODY_DATA;
export const BODIES: Record<BodyKey, Body> = BODY_DATA;
export const body = (k: BodyKey): Body => BODIES[k];

/**
 * Weapon forms (the hand piece). dmg per hit before damage type and armour; pellets; rate = shots/s;
 * opt = range (cells) with full accuracy; max = longest shot; acc = hit chance at opt range.
 */
export interface Form {
  n: string;
  hands: 1 | 2;
  dmg: number;
  pellets?: number;
  rate: number;
  minOpt?: number;
  opt: number;
  max: number;
  acc: number;
  aim?: number;
  cone?: boolean;
  splash?: number;
  lob?: boolean;
  spin?: number;
  suppress?: boolean;
  breaks?: boolean;
  melee?: boolean;
  stagger?: number;
  swap?: number;
  note: string;
}
const FORM_DATA = {
  pistol: { n: 'Pistol', hands: 1, dmg: 8, rate: 2.0, opt: 8, max: 14, acc: 0.85, swap: 0.2, note: 'Light sidearm; swaps in 0.2 s.' },
  smg: { n: 'SMG', hands: 1, dmg: 5, rate: 4.5, opt: 6, max: 12, acc: 0.8, note: 'Close and fast.' },
  shotgun: { n: 'Shotgun', hands: 1, dmg: 3, pellets: 6, rate: 1.2, opt: 4, max: 9, acc: 0.9, note: 'Close burst; pellets spread.' },
  rifle: { n: 'Rifle', hands: 1, dmg: 10, rate: 2.0, opt: 14, max: 22, acc: 0.85, note: 'Mid-range all-rounder.' },
  marksman: {
    n: 'Marksman rifle',
    hands: 1,
    dmg: 30,
    rate: 0.6,
    minOpt: 8,
    opt: 28,
    max: 32,
    acc: 0.9,
    aim: 0.8,
    note: 'Long range; half accuracy under 8 cells.',
  },
  projector: { n: 'Projector', hands: 1, dmg: 7, rate: 3.5, opt: 4, max: 5, acc: 1, cone: true, note: 'Very close spray that hits everyone in a cone.' },
  launcher: { n: 'Launcher', hands: 1, dmg: 24, rate: 0.6, opt: 18, max: 22, acc: 0.8, splash: 1, lob: true, note: 'Lobs over cover; 1-cell splash.' },
  heavygun: {
    n: 'Heavy gun',
    hands: 2,
    dmg: 7,
    rate: 5,
    opt: 16,
    max: 22,
    acc: 0.75,
    spin: 0.8,
    suppress: true,
    note: 'Two-handed. Suppresses: targets under fire move 30 % slower.',
  },
  heavylauncher: {
    n: 'Heavy launcher',
    hands: 2,
    dmg: 70,
    rate: 0.25,
    opt: 24,
    max: 26,
    acc: 0.8,
    splash: 2,
    breaks: true,
    note: 'Two-handed. 2-cell splash; destroys cover, barricades and sealed doors.',
  },
  blade: { n: 'Blade', hands: 1, dmg: 25, rate: 1.2, opt: 1, max: 1, acc: 0.95, melee: true, note: 'Melee.' },
  baton: { n: 'Baton', hands: 1, dmg: 15, rate: 1.5, opt: 1, max: 1, acc: 0.95, melee: true, stagger: 0.5, note: 'Melee; each hit staggers for 0.5 s.' },
} as const satisfies Record<string, Form>;
export type FormKey = keyof typeof FORM_DATA;
export const FORMS: Record<FormKey, Form> = FORM_DATA;
export const FORM_KEYS = Object.keys(FORMS) as FormKey[];
export const form = (k: FormKey): Form => FORMS[k];

export const TOOLS = {
  shield: { n: 'Riot shield', note: 'Moving hard cover: blocks 80 % of shots from the front; carrier moves 10 % slower.' },
  breacher: { n: 'Breaching tool', note: 'Forces sealed doors and gates (6 s), welded shafts (8 s), blast doors (12 s); Reinforced doubles the time.' },
  scanner: { n: 'Scanner', note: 'Reveals stealthed units and mines within 8 cells; needed for scanner room actions.' },
  hacker: { n: 'Hacking kit', note: 'Needed for hacks: cameras, turrets, locks, checkpoints.' },
  medkit: { n: 'Medkit', note: 'Heals one ally 15 HP/s while channelling (not synths).' },
  repair: { n: 'Repair tool', note: 'Repairs turrets, doors and the generator; repairs synths 15 HP/s.' },
} as const;
export type ToolKey = keyof typeof TOOLS;

export const REAR = {
  jetpack: { n: 'Jetpack', note: 'Hops up to 3 cells over cover and furniture every 6 s.' },
  exo: { n: 'Exoskeleton', note: 'Holds a two-handed weapon in one arm; +10 % speed.' },
  comms: {
    n: 'Comms pack',
    note: 'Listening post (D83): senses enemies in neighbouring rooms through walls as rough blips; the enemy senses its group the same way.',
  },
  drone: { n: 'Drone dock', note: 'Scout drone up to 10 cells ahead, sight 8, 20 HP; may discover rooms.' },
  shieldgen: { n: 'Shield generator', note: 'Allies within 3 cells get a 40-HP shield that recharges 5 HP/s after 3 s unhit; ion does double to it.' },
  rebreather: { n: 'Rebreather', note: 'Immune to gas.' },
  medpack: { n: 'Med pack', note: 'Group members within 4 cells regain 2 HP/s (not synths).' },
} as const;
export type RearKey = keyof typeof REAR;

export const MODS = { stealth: { n: 'Stealth field', note: 'Only seen within 3 cells unless by scanner or checkpoint; firing reveals the unit for 2 s.' } } as const;

/** Hit-chance multipliers when the target is behind cover. */
export const COVER = { hard: 0.3, soft: 0.55 } as const; // v1.5: stronger cover (user 2026-12-05); was 0.5 / 0.7

export type Hand = { kind: 'form'; k: FormKey; dmg: DmgType } | { kind: 'tool'; k: ToolKey } | { kind: 'both' };
/** A unit type's loadout (D84: every unit of a type is identical). */
export interface Loadout {
  body: BodyKey;
  armour: ArmourKey;
  R: Hand & { kind: 'form' };
  L: Hand;
  rear: RearKey;
  stealth: boolean;
}

/** Hit chance at distance d (cells), before cover. */
export function hitChance(f: FormKey, d: number, type: DmgType): number {
  const F: Form = FORMS[f];
  if (d > F.max) return 0;
  let a = F.acc;
  if (F.minOpt && d < F.minOpt) a *= 0.5;
  if (d > F.opt) {
    const t = (d - F.opt) / Math.max(1, F.max - F.opt);
    a *= 1 - (type === 'laser' ? 0.325 : 0.65) * t;
  }
  return a;
}

/** Expected damage per second on one target, before cover. `d` defaults to the form's best range. */
export function dps(f: FormKey, type: DmgType, armour: ArmourKey | null, d?: number): number {
  const F: Form = FORMS[f];
  const raw = DMG_INFO[type].raw;
  const th = armour ? thru(armour, type) : 1;
  let v = F.dmg * (F.pellets ?? 1) * F.rate * raw * hitChance(f, d ?? Math.max(F.minOpt ?? 0, Math.min(F.opt, F.max)), type);
  if (type === 'plasma') v *= (raw + (DMG_INFO.plasma.burn ?? 0)) / raw;
  return v * th;
}
export function ttk(f: FormKey, type: DmgType, armour: ArmourKey | null, hp: number, d?: number): number {
  const v = dps(f, type, armour, d);
  return v > 0 ? hp / v : Infinity;
}

/** Seeded generation of one unit type (P2). Same draw order as the soldier chart prototype. */
export function genUnit(r: Rng): Loadout {
  const bodyK = pick(r, Object.keys(BODIES) as BodyKey[]);
  const armour = pick(r, ARMOUR_KEYS);
  const rear = pick(r, Object.keys(REAR) as RearKey[]);
  const R = { kind: 'form' as const, k: pick(r, FORM_KEYS), dmg: pick(r, DMG) };
  const oneArmHeavy = !!(BODIES[bodyK] as Body).heavyOneArm || rear === 'exo';
  let L: Hand;
  if (FORMS[R.k].hands === 2 && !oneArmHeavy) L = { kind: 'both' };
  else {
    const x = r();
    if (x < 0.45) {
      let k: FormKey;
      do k = pick(r, FORM_KEYS);
      while (FORMS[k].hands === 2 && !oneArmHeavy);
      L = { kind: 'form', k, dmg: pick(r, DMG) };
    } else if (x < 0.88) L = { kind: 'tool', k: pick(r, (Object.keys(TOOLS) as ToolKey[]).filter((t) => t !== 'shield')) };
    else L = { kind: 'tool', k: 'shield' };
  }
  const stealth = r() < ((BODIES[bodyK] as Body).stealthBias ? 0.6 : 0.12);
  return { body: bodyK, armour, R, L, rear, stealth };
}

/** Weapons a loadout carries (one active at a time, D67). */
export const weaponsOf = (u: Loadout): (Hand & { kind: 'form' })[] => [u.R, u.L].filter((h): h is Hand & { kind: 'form' } => h.kind === 'form');
export const toolOf = (u: Loadout): ToolKey | null => (u.L.kind === 'tool' ? u.L.k : null);

export function unitStats(u: Loadout) {
  const B: Body = BODIES[u.body];
  let speed = B.speed;
  if (u.rear === 'exo') speed *= 1.1;
  if (u.L.kind === 'tool' && u.L.k === 'shield') speed *= 0.9;
  const best = weaponsOf(u)
    .map((w) => ({ w, v: dps(w.k, w.dmg, null) }))
    .sort((a, b) => b.v - a.v)[0];
  return {
    hp: B.hp,
    speed: +speed.toFixed(2),
    sight: B.sight,
    bestDps: best ? +best.v.toFixed(1) : 0,
    bestRange: best ? FORMS[best.w.k].opt : 0,
  };
}
