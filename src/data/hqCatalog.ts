/**
 * HQ room block catalog (`spec/05_hq_battle.md` §4.3–4.4): shapes, fixtures, block functions, modifiers.
 * Pure data. Fixture drawings live in `src/render/art/hqArt.ts`.
 */
import { pick, type Rng } from '@/shared/rng';

export type Cell = [number, number];
export type StructType = 'room' | 'corridor' | 'connector' | 'entry' | 'core' | 'network';
export type Category = 'Entry' | 'Core' | 'Network' | 'Corridor' | 'Defensive' | 'Utility';
export type Size = 'S' | 'M' | 'L';

export const ri = (r: Rng, a: number, b: number): number => a + Math.floor(r() * (b - a + 1));
export const DX = [0, 1, 0, -1] as const;
export const DY = [-1, 0, 1, 0] as const;
/** Fixture rotation per wall direction (fixture art has its back toward +y). */
export const ANG = [Math.PI, -Math.PI / 2, 0, Math.PI / 2] as const;
export const K = (x: number, y: number): string => x + ',' + y;
export const dx = (d: number): number => DX[d & 3]!;
export const dy = (d: number): number => DY[d & 3]!;

/**
 * Builder rules. v2 (D97, fewer but bigger rooms): 14 blocks instead of 24 (one is always a barracks, D99), so the depth rules shrink with
 * them (proposal): command room ≥3 doors from every entry (AI prefers 4), ≥3 rooms between the entries,
 * gates ≥22 cells apart, plot 76 × 56.
 */
export const RULES = {
  DOOR: 2,
  CORE_MIN: 3,
  ENTRY_GAP: 3,
  GATE_SPACING: 22,
  POWER_REACH: Infinity,
  CORE_PREF: 4,
  SET_SIZE: 14,
  CORRIDORS: 2,
  REROLLS: 2,
  PLOT: { w: 76, h: 56 },
};

/* ---------- shapes (D22) ---------- */
export interface ShapeParams {
  w: number;
  h: number;
  t?: number;
}
export type ShapeKind = 'rect' | 'bar' | 'L' | 'T' | 'U' | 'cross' | 'straight' | 'bend' | 'tee' | 'crossing';
type BaseShape = 'rect' | 'bar' | 'L' | 'T' | 'U' | 'cross';

const grid = (w: number, h: number, f: (x: number, y: number) => boolean): Cell[] => {
  const c: Cell[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (f(x, y)) c.push([x, y]);
  return c;
};
export const SHAPES: Record<BaseShape, (p: ShapeParams) => Cell[]> = {
  rect: (p) => grid(p.w, p.h, () => true),
  bar: (p) => grid(p.w, p.h, () => true),
  L: (p) => grid(p.w, p.h, (x, y) => x < p.t! || y >= p.h - p.t!),
  T: (p) => {
    const c = Math.floor((p.w - p.t!) / 2);
    return grid(p.w, p.h, (x, y) => y < p.t! || (x >= c && x < c + p.t!));
  },
  U: (p) => grid(p.w, p.h, (x, y) => x < p.t! || x >= p.w - p.t! || y >= p.h - p.t!),
  cross: (p) => {
    const cx = Math.floor((p.w - p.t!) / 2);
    const cy = Math.floor((p.h - p.t!) / 2);
    return grid(p.w, p.h, (x, y) => (x >= cx && x < cx + p.t!) || (y >= cy && y < cy + p.t!));
  },
};
export const CORR: Partial<Record<ShapeKind, BaseShape>> = { straight: 'rect', bend: 'L', tee: 'T', crossing: 'cross' };
export const baseShape = (k: ShapeKind): BaseShape => CORR[k] ?? (k as BaseShape);
export const SHAPE_NAME: Record<ShapeKind, string> = {
  rect: 'rectangle',
  bar: 'long bar',
  L: 'L',
  T: 'T',
  U: 'U',
  cross: 'cross',
  straight: 'straight',
  bend: 'bend',
  tee: 'T-junction',
  crossing: 'crossing',
};

/**
 * Block sizes. v2 (user 2026-12-05, D98): fewer but bigger rooms; roughly 1.4× the v1 sizes,
 * corridors 3 cells wide.
 */
export function params(r: Rng, kind: ShapeKind, sz?: Size): ShapeParams {
  const L = sz === 'L';
  switch (kind) {
    case 'rect': {
      const R = { S: [5, 6, 4, 5], M: [7, 9, 6, 7], L: [11, 13, 8, 10] }[sz ?? 'M'];
      return { w: ri(r, R[0]!, R[1]!), h: ri(r, R[2]!, R[3]!) };
    }
    case 'bar':
      return L ? { w: ri(r, 14, 16), h: 5 } : { w: ri(r, 11, 12), h: 4 };
    case 'L':
      return L ? { w: ri(r, 11, 12), h: ri(r, 10, 11), t: 5 } : { w: 8, h: ri(r, 7, 8), t: 4 };
    case 'T':
      return L ? { w: 12, h: 10, t: 5 } : { w: 10, h: 7, t: 4 };
    case 'U':
      return L ? { w: ri(r, 11, 12), h: 9, t: 4 } : { w: 9, h: 7, t: 3 };
    case 'cross':
      return L ? { w: 12, h: 12, t: 5 } : { w: 10, h: 10, t: 4 };
    case 'straight':
      return { w: ri(r, 7, 11), h: 3 };
    case 'bend':
      return { w: ri(r, 6, 8), h: ri(r, 6, 8), t: 3 };
    case 'tee':
      return { w: ri(r, 9, 11), h: ri(r, 6, 7), t: 3 };
    case 'crossing':
      return { w: ri(r, 9, 11), h: ri(r, 9, 11), t: 3 };
  }
}

/* ---------- fixtures (D16): meta and battle hooks (spec/05 §4.3 C) ---------- */
export type CoverKind = 'hard' | 'soft';
export interface FixtureMeta {
  n: string;
  /** Stands against a wall. */
  wall?: boolean;
  /** Cover it gives in battle (proposal). */
  cover?: CoverKind;
  /** Blocks sight (shelving, stalls). */
  sight?: boolean;
}
export const FX_META = {
  table: { n: 'Table', cover: 'soft' },
  counter: { n: 'Serving counter', wall: true, cover: 'hard' },
  stall: { n: 'Stalls', cover: 'soft', sight: true },
  medshelf: { n: 'Medicine shelves', wall: true },
  stove: { n: 'Stoves', wall: true, cover: 'hard' },
  gasline: { n: 'Gas line', wall: true },
  bed: { n: 'Bed', cover: 'soft' },
  medcab: { n: 'Med cabinet', wall: true },
  bunk: { n: 'Bunks', cover: 'soft' },
  locker: { n: 'Lockers', wall: true },
  crate: { n: 'Crate', cover: 'hard' },
  shelving: { n: 'Shelving', cover: 'soft', sight: true },
  weaprack: { n: 'Weapon rack', wall: true },
  ammo: { n: 'Ammo crates', cover: 'hard' },
  bench: { n: 'Workbench', wall: true, cover: 'hard' },
  toolwall: { n: 'Tool wall', wall: true },
  server: { n: 'Server racks', cover: 'hard', sight: true },
  console: { n: 'Console', wall: true },
  desk: { n: 'Desk', cover: 'soft' },
  safe: { n: 'Safe', wall: true, cover: 'hard' },
  planter: { n: 'Planter', cover: 'soft' },
  vehicle: { n: 'Parked vehicle', cover: 'hard' },
  drum: { n: 'Fuel drums', cover: 'hard' },
  sandbag: { n: 'Sandbag line', cover: 'hard' },
  turret: { n: 'Turret' },
  camera: { n: 'Camera', wall: true },
  scanner: { n: 'Scanner arch' },
  gate: { n: 'Gate', wall: true },
  blastdoor: { n: 'Blast door', wall: true },
  walkway: { n: 'Raised walkway', wall: true },
  stair: { n: 'Stair' },
  vent: { n: 'Floor vent' },
  monitors: { n: 'Monitor wall', wall: true },
  generator: { n: 'Generator', cover: 'hard' },
  breaker: { n: 'Breaker panel', wall: true },
  scrubber: { n: 'Air scrubber', cover: 'hard' },
  valve: { n: 'Valves', wall: true },
  antiwarp: { n: 'Anti-warp console', cover: 'hard' },
  cmdtable: { n: 'Command table', cover: 'soft' },
  lights: { n: 'Flood lights', wall: true },
  rubble: { n: 'Rubble', cover: 'soft' },
  pillar: { n: 'Pillar', cover: 'hard', sight: true },
  barrier: { n: 'Low wall', cover: 'hard' },
} as const satisfies Record<string, FixtureMeta>;
export type FxKey = keyof typeof FX_META;
export const fxMeta = (k: FxKey): FixtureMeta => FX_META[k];

/* ---------- block functions (catalog v1, spec/05 §4.3 E) ---------- */
type FxCount = number | ((cells: number) => number);
type FxAt = 'gate' | 'end' | 'center';
export interface BlockFn {
  n: string;
  t: StructType;
  cat: Category;
  sz?: Size;
  sh: ShapeKind[];
  pp?: (r: Rng, k: ShapeKind) => ShapeParams;
  /** Gate width (entries). */
  g?: number;
  fx: [FxKey, FxCount, FxAt?][];
  often?: ModKey;
  force?: ModKey[];
  act: string[];
}
const A = (n: number): number => Math.max(2, Math.round(n));

export const MODS = {
  reinforced: { n: 'Reinforced', e: 'Sealed doors resist breaching much longer.' },
  dark: { n: 'Dark', e: 'Shorter vision; stealth stronger.' },
  cluttered: { n: 'Cluttered', e: 'More cover, slower movement.' },
  cramped: { n: 'Cramped', e: 'Short sight lines, close fighting.' },
  fortified: { n: 'Fortified', e: 'Extra hard cover (sandbags).' },
  alarmed: { n: 'Alarmed', e: 'Defender is told when an attacker enters.' },
  trapped: { n: 'Trapped', e: 'Hidden mines; a scanner reveals them.' },
  sealed: { n: 'Sealed', e: 'Doors locked until breached, hacked or power cut.' },
  sprinklers: { n: 'Sprinklers', e: 'Puts out fires and incendiary effects.' },
} as const;
export type ModKey = keyof typeof MODS;
export const MOD_KEYS = Object.keys(MODS) as ModKey[];

export const FN: Record<string, BlockFn> = {
  // entries (g = number of gate cells on the top edge)
  gate: {
    n: 'Main gate',
    t: 'entry',
    cat: 'Entry',
    sh: ['rect'],
    pp: (r) => ({ w: 8, h: 5 }),
    g: 4,
    fx: [['sandbag', 2], ['crate', (n) => A(n / 14)]],
    act: ['D: Close gate (attackers must breach; needs power).', 'A: Breach gate (needs a breaching tool).'],
  },
  hangar: {
    n: 'Hangar door',
    t: 'entry',
    cat: 'Entry',
    sh: ['rect'],
    pp: (r) => ({ w: 10, h: 7 }),
    g: 6,
    fx: [['vehicle', 2], ['drum', 2], ['crate', (n) => A(n / 14)]],
    act: ['D: Lower shutter (units entering are slowed for 30 s).', 'Both: Detonate fuel drums (blast and fire zone, once).'],
  },
  shaft: {
    n: 'Maintenance shaft',
    t: 'entry',
    cat: 'Entry',
    sh: ['rect'],
    pp: (r) => ({ w: 3, h: ri(r, 6, 7) }),
    g: 3,
    fx: [['crate', 1]],
    act: ['D: Weld shut (closed until cut open).', 'A: Cut open (needs a breaching tool). Small groups only.'],
  },
  // core
  command: {
    n: 'Command room',
    t: 'core',
    cat: 'Core',
    sh: ['rect', 'cross'],
    pp: (r, k) => (k === 'cross' ? { w: 10, h: 10, t: 4 } : { w: ri(r, 9, 10), h: 8 }),
    fx: [['antiwarp', 1, 'center'], ['cmdtable', 1], ['pillar', (n) => A(n / 18)], ['sandbag', 2], ['turret', 1]],
    act: [
      'A: Seize (hold 60 s to capture the planet).',
      'D: Lockdown protocol (every Sealed door locks for 30 s; needs security).',
      'D: Rally point (defenders here recover faster).',
    ],
  },
  // network
  generator: {
    n: 'Generator room',
    t: 'network',
    cat: 'Network',
    sz: 'M',
    sh: ['rect', 'L'],
    fx: [['generator', 1], ['pillar', (n) => A(n / 20)], ['crate', (n) => A(n / 16)]],
    act: [
      'A: Sabotage (whole-HQ blackout until restarted).',
      'A: Overload (generator destroyed in a blast; needs a Workshop repair).',
      'D: Restart.',
      'D: Reroute (turrets fire faster for 30 s).',
    ],
  },
  security: {
    n: 'Security office',
    t: 'network',
    cat: 'Network',
    sz: 'S',
    sh: ['rect'],
    fx: [['desk', 2], ['server', 1], ['camera', 1]],
    act: [
      'D: Camera sweep (reveal one chosen room for 20 s).',
      'D: Remote lock (seal any one door for 30 s).',
      'A: Hack feed (attackers see the cameras for 60 s).',
      'A: Loop feed (defender cameras blind for 60 s).',
    ],
  },
  lifesupport: {
    n: 'Life-support plant',
    t: 'network',
    cat: 'Network',
    sz: 'M',
    sh: ['rect', 'U'],
    fx: [['scrubber', 2], ['pillar', (n) => A(n / 20)], ['crate', (n) => A(n / 18)]],
    act: ['D: Flood vents (gas into a chosen vented room).', 'Both: Purge air (clears all gas).', 'A: Cut air (no gas actions for anyone).'],
  },
  // corridors and connectors
  corridor: { n: 'Corridor', t: 'corridor', cat: 'Corridor', sh: ['straight', 'bend', 'tee', 'crossing'], fx: [], act: ['Passage. No actions.'] },
  killcorr: {
    n: 'Kill corridor',
    t: 'corridor',
    cat: 'Defensive',
    sh: ['straight'],
    pp: (r) => ({ w: ri(r, 12, 15), h: 3 }),
    fx: [['turret', 1, 'end']],
    act: ['D: Floodlights (attackers in the corridor shoot worse).', 'A: Shoot out the lights (corridor turns Dark).'],
  },
  checkpoint: {
    n: 'Checkpoint',
    t: 'connector',
    cat: 'Defensive',
    sh: ['rect'],
    pp: (r) => ({ w: ri(r, 6, 7), h: ri(r, 6, 7) }),
    fx: [['turret', 2], ['camera', 1], ['sandbag', 2], ['barrier', 1]],
    act: [
      'Passive: reveals stealth; turrets fire on attackers.',
      'D: Lockdown (gate shut 20 s).',
      'A: Disable scanner (needs a scanner).',
      'A: Turn the turrets (they fire on defenders for 30 s; needs a scanner).',
    ],
  },
  vestibule: {
    n: 'Blast vestibule',
    t: 'connector',
    cat: 'Defensive',
    sh: ['rect'],
    pp: () => ({ w: 4, h: 5 }),
    fx: [['barrier', 1]],
    act: ['D: Seal (shut until breached or power is cut).', 'A: Breach (slow; needs a breaching tool).'],
  },
  atrium: {
    n: 'Atrium',
    t: 'connector',
    cat: 'Utility',
    sz: 'L',
    sh: ['rect', 'L', 'cross'],
    fx: [['planter', (n) => A(n / 10)], ['pillar', (n) => A(n / 24)]],
    act: ['Both: Topple planters (planters become hard cover).'],
  },
  // defensive rooms
  guard: {
    n: 'Guard post',
    t: 'room',
    cat: 'Defensive',
    sz: 'S',
    sh: ['rect'],
    fx: [['sandbag', 3], ['crate', 1]],
    act: ['D: Overwatch (the group here fires first at anyone coming through the door).', 'D: Resupply.'],
  },
  gallery: {
    n: 'Gun gallery',
    t: 'room',
    cat: 'Defensive',
    sz: 'L',
    sh: ['rect', 'bar'],
    fx: [['pillar', (n) => A(n / 14)], ['crate', (n) => A(n / 14)], ['barrier', 1]],
    act: ['Passive: units on the walkway see and shoot further.', 'D: Raise the stair (walkway unreachable from the floor for 30 s).'],
  },
  traphall: {
    n: 'Trap hall',
    t: 'room',
    cat: 'Defensive',
    sz: 'M',
    sh: ['rect', 'L', 'bar'],
    fx: [['crate', (n) => A(n / 12)], ['pillar', 2]],
    often: 'trapped',
    act: ['D: Vent gas (hazard zone).', 'D: Arm mines (if Trapped).', 'A: Sweep for mines (reveals and disarms; needs a scanner).'],
  },
  saferoom: {
    n: 'Safe room',
    t: 'room',
    cat: 'Defensive',
    sz: 'S',
    sh: ['rect'],
    fx: [['sandbag', 2], ['crate', 1]],
    force: ['reinforced'],
    act: ['D: Hole up (door seals for 30 s; the group inside recovers slowly).'],
  },
  // utility rooms
  dining: {
    n: 'Dining hall',
    t: 'room',
    cat: 'Utility',
    sz: 'L',
    sh: ['rect', 'L', 'T'],
    fx: [['table', (n) => A(n / 7)], ['counter', 1]],
    act: ['Both: Flip tables (tables become hard cover).', 'Both: Barricade a door with tables (blocks it until destroyed; uses tables).'],
  },
  washroom: {
    n: 'Washroom',
    t: 'room',
    cat: 'Utility',
    sz: 'S',
    sh: ['rect'],
    fx: [['stall', 2], ['barrier', 1]],
    act: ['Both: Patch up (heals a group; 3 uses).'],
  },
  kitchen: {
    n: 'Kitchen',
    t: 'room',
    cat: 'Utility',
    sz: 'M',
    sh: ['rect', 'L'],
    fx: [['stove', 2], ['counter', 2], ['crate', (n) => A(n / 16)]],
    act: ['Both: Rupture gas line (fire zone).', 'D: Rig the stoves (fire trap that triggers when attackers enter).'],
  },
  medbay: {
    n: 'Med bay',
    t: 'room',
    cat: 'Utility',
    sz: 'M',
    sh: ['rect', 'T'],
    fx: [['bed', (n) => A(n / 8)], ['barrier', 1]],
    act: ['Both: Treat (strong heal, long channel).', 'D: Revive (brings back one downed defender, once).', 'A: Raid supplies (empties the med stock).'],
  },
  barracks: {
    n: 'Barracks',
    t: 'room',
    cat: 'Utility',
    sz: 'M',
    sh: ['rect', 'L', 'U'],
    fx: [['bunk', (n) => A(n / 7)], ['crate', 1]],
    act: ['D: Muster (groups that start here deploy faster).', 'Both: Resupply.'],
  },
  storage: {
    n: 'Storage',
    t: 'room',
    cat: 'Utility',
    sz: 'M',
    sh: ['rect', 'L', 'U', 'bar'],
    fx: [['crate', (n) => A(n / 5)], ['shelving', 2]],
    act: ['Both: Shove crates (new hard cover, or block a door).', 'A: Scavenge (one ammo refill).'],
  },
  armory: {
    n: 'Armory',
    t: 'room',
    cat: 'Utility',
    sz: 'S',
    sh: ['rect'],
    fx: [['ammo', (n) => A(n / 6)], ['crate', 1]],
    act: ['Both: Resupply.', 'Both: Issue special rounds (group switches damage type; limited stock).', 'A: Blow the armory (destroys the remaining stock in a blast).'],
  },
  workshop: {
    n: 'Workshop',
    t: 'room',
    cat: 'Utility',
    sz: 'M',
    sh: ['rect', 'L'],
    fx: [['bench', 2], ['crate', (n) => A(n / 10)]],
    act: ['D: Repair (turret, blast door or network source nearby).', 'D: Build barricade (blocks one door until destroyed).'],
  },
};
export const fn = (k: string): BlockFn => {
  const f = FN[k];
  if (!f) throw new Error('Unknown block function ' + k);
  return f;
};
export const ENTRIES = ['gate', 'hangar', 'shaft'];
export const POOL = ['killcorr', 'checkpoint', 'vestibule', 'atrium', 'guard', 'gallery', 'traphall', 'saferoom', 'dining', 'washroom', 'kitchen', 'medbay', 'barracks', 'storage', 'armory', 'workshop'];
export const MOD_BY_TYPE: Record<StructType, ModKey[]> = {
  room: MOD_KEYS,
  connector: ['reinforced', 'dark', 'cluttered', 'fortified', 'alarmed', 'trapped', 'sealed', 'sprinklers'],
  network: ['reinforced', 'dark', 'cramped', 'fortified', 'alarmed', 'sealed', 'sprinklers'],
  corridor: ['dark', 'cluttered', 'alarmed', 'trapped', 'sprinklers'],
  entry: ['dark', 'fortified', 'alarmed'],
  core: ['reinforced', 'fortified', 'alarmed', 'sealed'],
};
export const pickFn = (r: Rng, list: readonly string[]): string => pick(r, list);
