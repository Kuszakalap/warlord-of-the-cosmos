/**
 * HQ block art through the shared drawing API: fixtures, walls, gates, doors, modifier marks.
 * Backend-neutral (no PixiJS import): draw into any `Canvas` from `@/shared/draw`.
 */
import type { Canvas, DrawOpts, Pt } from '@/shared/draw';
import { K, dx, dy, fn, rotData, type Block, type Door, type FxKey, type RotData, type StructType } from '@/data/hq';

const PI = Math.PI;
/** Pixels per cell at zoom 1 (builder scale). */
export const CELL = 24;

function ell(x: number, y: number, rx: number, ry: number, n = 14): Pt[] {
  const p: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * PI;
    p.push([x + rx * Math.cos(a), y + ry * Math.sin(a)]);
  }
  return p;
}

/** Fixture drawings in a 10-unit cell, back of the object toward +y (the wall). */
export const FX_ART: Record<FxKey, (c: Canvas) => void> = {
  table: (c) => {
    c.rect(0, 0, 8, 4.4, { fill: 0.22 });
    for (const x of [-2.4, 2.4]) for (const y of [-3.4, 3.4]) c.circ(x, y, 0.9, { w: 0.7 });
  },
  counter: (c) => {
    c.rect(0, 2.6, 9.4, 3, { fill: 0.3 });
    c.line(-4, 1, 4, 1, { w: 0.6 });
  },
  stall: (c) => {
    for (const x of [-3, 0, 3]) c.rect(x, 0.5, 2.6, 7, { w: 0.8, fill: 0.08 });
  },
  medshelf: (c) => {
    c.rect(0, 3, 8.4, 3, { fill: 0.25 });
    c.line(-1.3, 3, 1.3, 3, { mod: 1 });
    c.line(0, 1.7, 0, 4.3, { mod: 1 });
  },
  stove: (c) => {
    c.rect(0, 2, 8.4, 5, { fill: 0.2 });
    c.circ(-2, 2, 1.4);
    c.circ(2, 2, 1.4);
  },
  gasline: (c) => {
    c.line(-5, 4, 5, 4, { dash: [1.4, 1], w: 1.2 });
    c.circ(0, 4, 1.1, { fill: 0.4 });
  },
  bed: (c) => {
    c.rect(0, 0, 4.6, 8.4, { fill: 0.18 });
    c.rect(0, -2.9, 3.4, 1.5, { fill: 0.35 });
  },
  medcab: (c) => {
    c.rect(0, 3, 6, 3, { fill: 0.22 });
    c.line(-1.1, 3, 1.1, 3, { mod: 1 });
    c.line(0, 1.9, 0, 4.1, { mod: 1 });
  },
  bunk: (c) => {
    c.rect(0, 0, 5, 8.6, { fill: 0.14 });
    c.line(-2.5, 0, 2.5, 0, { w: 0.7 });
    c.rect(0, -3, 3.4, 1.2, { fill: 0.3 });
    c.rect(0, 1.4, 3.4, 1.2, { fill: 0.3 });
  },
  locker: (c) => {
    for (const x of [-3.3, -1.1, 1.1, 3.3]) c.rect(x, 3.2, 1.9, 3, { fill: 0.2 });
  },
  crate: (c) => {
    c.rect(0, 0, 6.4, 6.4, { fill: 0.22 });
    c.line(-3.2, -3.2, 3.2, 3.2, { w: 0.7 });
    c.line(3.2, -3.2, -3.2, 3.2, { w: 0.7 });
  },
  shelving: (c) => {
    c.rect(0, 0, 9.4, 2.6, { fill: 0.2 });
    for (const x of [-3, 0, 3]) c.line(x, -1.3, x, 1.3, { w: 0.7 });
  },
  weaprack: (c) => {
    c.rect(0, 3.4, 8.4, 1.8, { fill: 0.25 });
    for (let x = -3; x <= 3; x += 1.5) c.line(x, 2.5, x, -1.2, { w: 0.8 });
  },
  ammo: (c) => {
    c.rect(-1.5, 0, 4.4, 3.6, { fill: 0.3 });
    c.rect(2.2, 0.6, 2.6, 2.6, { fill: 0.3 });
    c.dot(-1.5, 0, 0.7);
  },
  bench: (c) => {
    c.rect(0, 2, 8.6, 4, { fill: 0.2 });
    c.circ(2.2, 1.6, 1.1);
    c.line(-3, 1.2, -0.6, 2.6, { w: 0.9 });
  },
  toolwall: (c) => {
    c.line(-4.6, 4.4, 4.6, 4.4, { w: 1.4 });
    for (const x of [-3, -1, 1, 3]) c.line(x, 4.4, x, 2.4, { w: 0.8 });
  },
  server: (c) => {
    for (const x of [-2.2, 2.2]) {
      c.rect(x, 0, 3, 8.4, { fill: 0.25 });
      for (let y = -3; y <= 3; y += 2) c.dot(x + 0.7, y, 0.45);
    }
  },
  console: (c) => {
    c.rect(0, 3.2, 6.4, 2.4, { fill: 0.3 });
    c.arc(0, 1.8, 3.6, -PI / 2 - 0.7, -PI / 2 + 0.7, { w: 0.8 });
  },
  desk: (c) => {
    c.rect(0, -0.6, 7, 3.8, { fill: 0.2 });
    c.circ(0, 3, 1.4, { w: 0.8 });
  },
  safe: (c) => {
    c.rect(0, 2, 4.6, 4.6, { fill: 0.3 });
    c.circ(0, 2, 1.2);
    c.line(0, 2, 1, 1.1, { w: 0.8 });
  },
  planter: (c) => {
    c.circ(0, 0, 3.4, { fill: 0.12 });
    for (let i = 0; i < 6; i++) {
      const a = (i * PI) / 3 + 0.3;
      c.line(Math.cos(a) * 0.8, Math.sin(a) * 0.8, Math.cos(a) * 2.8, Math.sin(a) * 2.8, { w: 0.8 });
    }
  },
  vehicle: (c) => {
    c.poly(
      [
        [-2.6, -4.4],
        [2.6, -4.4],
        [3, -3],
        [3, 4],
        [2.4, 4.6],
        [-2.4, 4.6],
        [-3, 4],
        [-3, -3],
      ],
      { fill: 0.2 },
    );
    c.line(-2.4, -2, 2.4, -2, { w: 0.8 });
    for (const x of [-3.4, 3.4]) for (const y of [-2.6, 2.8]) c.rect(x, y, 0.9, 2, { dim: 1, fill: 0.4 });
  },
  drum: (c) => {
    for (const x of [-1.9, 1.9]) {
      c.circ(x, 0, 1.8, { fill: 0.3 });
      c.circ(x, 0, 0.6);
    }
  },
  sandbag: (c) => {
    for (const x of [-3.6, -1.2, 1.2, 3.6]) c.poly(ell(x, 1, 1.3, 0.95), { fill: 0.28 });
  },
  turret: (c) => {
    c.circ(0, 0, 2.7, { fill: 0.3 });
    c.rect(0, -3.9, 1.3, 4, { fill: 0.5 });
    c.circ(0, 0, 4.2, { dim: 1, dash: [1, 1] });
  },
  camera: (c) => {
    c.rect(0, 3.6, 2.4, 1.4, { fill: 0.5 });
    c.poly(
      [
        [0, 2.8],
        [-3.6, -3.4],
        [3.6, -3.4],
      ],
      { dim: 1, dash: [1, 1] },
    );
  },
  scanner: (c) => {
    c.rect(-4, 0, 1.2, 3.4, { fill: 0.4 });
    c.rect(4, 0, 1.2, 3.4, { fill: 0.4 });
    c.line(-3.4, 0, 3.4, 0, { dash: [0.8, 0.8] });
  },
  gate: (c) => {
    c.line(-4.8, 3.4, 4.8, 3.4, { w: 1.3 });
    c.line(-4.8, 1.6, 4.8, 1.6, { w: 0.8 });
    for (let x = -4; x <= 4; x += 2) c.line(x, 1.6, x, 3.4, { w: 0.9 });
  },
  blastdoor: (c) => {
    c.rect(0, 3.4, 9.4, 2.4, { fill: 0.35, w: 1.5 });
    c.line(0, 2.2, 0, 4.6, { w: 0.7 });
  },
  walkway: (c) => {
    c.rect(0, 2.4, 10, 5.2, { fill: 0.12, dash: [1.6, 1] });
    c.line(-5, -0.2, 5, -0.2, { w: 1.1 });
  },
  stair: (c) => {
    c.rect(0, 0, 4.4, 8, { w: 0.8 });
    for (let y = -3; y <= 3; y += 1.5) c.line(-2.2, y, 2.2, y, { w: 0.7 });
  },
  vent: (c) => {
    c.rect(0, 0, 6.4, 6.4, { fill: 0.08 });
    for (const y of [-2, 0, 2]) c.line(-2.6, y, 2.6, y, { w: 0.8 });
  },
  monitors: (c) => {
    for (const x of [-3, 0, 3]) c.rect(x, 3.4, 2.6, 1.8, { fill: 0.4 });
    c.line(-4.6, 4.6, 4.6, 4.6);
  },
  generator: (c) => {
    c.circ(0, 0, 4.2, { dim: 1 });
    c.circ(0, 0, 3.4, { fill: 0.2 });
    c.poly(
      [
        [0.9, -2.3],
        [-1, 0.2],
        [0.7, 0.2],
        [-0.9, 2.3],
      ],
      { w: 1.1 },
      false,
    );
  },
  breaker: (c) => {
    c.rect(0, 3.4, 7, 2.4, { fill: 0.2 });
    for (let x = -2.4; x <= 2.4; x += 1.2) c.line(x, 2.9, x, 3.9, { w: 0.7 });
  },
  scrubber: (c) => {
    c.circ(0, 0, 3.6, { fill: 0.14 });
    for (let i = 0; i < 4; i++) {
      const a = (i * PI) / 2;
      c.poly(
        [
          [0, 0],
          [Math.cos(a) * 3, Math.sin(a) * 3],
          [Math.cos(a + 0.6) * 2.6, Math.sin(a + 0.6) * 2.6],
        ],
        { fill: 0.3, w: 0.7 },
      );
    }
    c.dot(0, 0, 0.6);
  },
  valve: (c) => {
    c.line(-4.6, 4, 4.6, 4, { w: 1.2 });
    for (const x of [-2, 2]) {
      c.circ(x, 2.6, 1.4);
      c.line(x - 1.4, 2.6, x + 1.4, 2.6, { w: 0.7 });
    }
  },
  antiwarp: (c) => {
    c.circ(0, 0, 4.4, { w: 1.3 });
    c.circ(0, 0, 2.4, { fill: 0.35 });
    for (let i = 0; i < 6; i++) {
      const a = (i * PI) / 3;
      c.line(Math.cos(a) * 2.4, Math.sin(a) * 2.4, Math.cos(a) * 4.4, Math.sin(a) * 4.4, { w: 0.7 });
    }
  },
  cmdtable: (c) => {
    c.rect(0, 0, 8.4, 5, { fill: 0.15 });
    c.line(-4.2, 0, 4.2, 0, { dim: 1 });
    c.line(0, -2.5, 0, 2.5, { dim: 1 });
    c.dot(-1.8, -1.2, 0.6);
    c.dot(2, 1, 0.6);
  },
  lights: (c) => {
    c.circ(0, 3, 1.2, { fill: 0.6 });
    for (const a of [-2.2, -1.57, -0.9]) c.line(Math.cos(a) * 2, 3 + Math.sin(a) * 2, Math.cos(a) * 3.8, 3 + Math.sin(a) * 3.8, { w: 0.7 });
  },
  pillar: (c) => {
    c.rect(0, 0, 7, 7, { fill: 0.4, w: 1.4 });
    c.line(-3.5, -3.5, 3.5, 3.5, { w: 0.6, dim: 1 });
  },
  barrier: (c) => {
    c.rect(0, 0, 9.6, 3.4, { fill: 0.35, w: 1.3 });
    for (const x of [-2.4, 0, 2.4]) c.line(x, -1.7, x, 1.7, { w: 0.6, dim: 1 });
  },
  rubble: (c) => {
    c.poly(
      [
        [-3, 1],
        [-1.4, -1.6],
        [0.4, -0.4],
        [2.6, -2],
        [3.4, 1.4],
        [0, 2.6],
      ],
      { fill: 0.15, dim: 1 },
    );
    c.line(-2, 0, 0, 1, { w: 0.6 });
  },
};

/** Flipped table / toppled planter: drawn on its side (hard cover). */
export function drawToppled(c: Canvas): void {
  c.rect(0, 0, 8.4, 1.8, { fill: 0.45, w: 1.3 });
  for (const x of [-3, 3]) c.line(x, 0.9, x, 2.6, { w: 0.8 });
}

const FILL: Record<StructType, number> = { room: 0.1, corridor: 0.04, connector: 0.08, entry: 0.1, core: 0.17, network: 0.12 };
const WALLW: Record<StructType, number> = { room: 1.3, corridor: 1, connector: 1.2, entry: 1.4, core: 1.8, network: 1.4 };
const ANGD = [0, PI / 2, PI, -PI / 2];

export interface BlockDrawOpts {
  ox?: number;
  oy?: number;
  /** Wall edges to leave open (doors): "x,y:d" in world cells. */
  cut?: Set<string>;
  /** Skip a wall edge (the neighbour draws it). */
  skip?: (x: number, y: number, d: number) => boolean;
  unpowered?: boolean;
  wallMul?: number;
  /** Fixture indices not to draw (drawn by the battle renderer instead). */
  hideFx?: Set<number>;
  /** Pixels per cell (default CELL). */
  cell?: number;
}

/** One block, drawn the same way in the tray and on the map. */
export function drawBlock(c: Canvas, b: Block, rot: number, o: BlockDrawOpts = {}): void {
  const C = o.cell ?? CELL;
  const R = rotData(b, rot);
  const t = fn(b.fn).t;
  const set = new Set(R.cells.map((q) => K(q[0], q[1])));
  const ox = o.ox ?? 0;
  const oy = o.oy ?? 0;
  const cut = o.cut ?? new Set<string>();
  const skip = o.skip ?? (() => false);
  // floor fill, merged per row
  const rows = new Map<number, number[]>();
  for (const [x, y] of R.cells) {
    let r = rows.get(y);
    if (!r) rows.set(y, (r = []));
    r.push(x);
  }
  for (const [y, xs] of rows) {
    xs.sort((a, b) => a - b);
    let s = xs[0]!;
    let p = xs[0]!;
    for (let i = 1; i <= xs.length; i++) {
      if (i < xs.length && xs[i] === p + 1) {
        p = xs[i]!;
        continue;
      }
      c.poly(
        [
          [(ox + s) * C, (oy + y) * C],
          [(ox + p + 1) * C, (oy + y) * C],
          [(ox + p + 1) * C, (oy + y + 1) * C],
          [(ox + s) * C, (oy + y + 1) * C],
        ],
        { fill: FILL[t] * (b.mods.includes('dark') ? 0.25 : 1), w: 0 },
      );
      if (i < xs.length) s = p = xs[i]!;
    }
  }
  // floor texture by structural type
  const k = C / CELL;
  if (t === 'corridor') for (const [x, y] of R.cells) c.dot((ox + x + 0.5) * C, (oy + y + 0.5) * C, 0.9 * k, { dim: 1 });
  if (t === 'connector')
    for (const [x, y] of R.cells) {
      const X = (ox + x + 0.5) * C;
      const Y = (oy + y + 0.5) * C;
      c.line(X - 2 * k, Y, X + 2 * k, Y, { dim: 1, w: 0.6 });
      c.line(X, Y - 2 * k, X, Y + 2 * k, { dim: 1, w: 0.6 });
    }
  // walls: boundary edges minus doors and gates, merged into segments
  const gateSet = new Set(R.gate.map((e) => K(e.x, e.y) + ':' + e.d));
  const segs = new Map<string, number[]>();
  for (const [x, y] of R.cells)
    for (let d = 0; d < 4; d++) {
      if (set.has(K(x + dx(d), y + dy(d)))) continue;
      const wx = x + ox;
      const wy = y + oy;
      if (cut.has(K(wx, wy) + ':' + d) || gateSet.has(K(x, y) + ':' + d) || skip(wx, wy, d)) continue;
      const h = d === 0 || d === 2;
      const line = h ? (d === 0 ? wy : wy + 1) : d === 3 ? wx : wx + 1;
      const key = (h ? 'h' : 'v') + line;
      let l = segs.get(key);
      if (!l) segs.set(key, (l = []));
      l.push(h ? wx : wy);
    }
  const ww = WALLW[t] * (o.wallMul ?? 1);
  for (const [key, arr] of segs) {
    arr.sort((a, b) => a - b);
    const h = key[0] === 'h';
    const line = +key.slice(1);
    let s = arr[0]!;
    let p = arr[0]!;
    const emit = (a: number, z: number) => {
      if (h) c.line(a * C, line * C, (z + 1) * C, line * C, { w: ww });
      else c.line(line * C, a * C, line * C, (z + 1) * C, { w: ww });
    };
    for (let i = 1; i <= arr.length; i++) {
      if (i < arr.length && arr[i] === p + 1) {
        p = arr[i]!;
        continue;
      }
      emit(s, p);
      if (i < arr.length) s = p = arr[i]!;
    }
  }
  // reinforced = double outline (plated-armour convention); core = inner line; network = dashed inner line
  if (b.mods.includes('reinforced') || t === 'core' || t === 'network')
    insetOutline(c, R, ox, oy, C, b.mods.includes('reinforced') ? { mod: 1, w: 0.8 } : t === 'network' ? { w: 0.7, dash: [3 * k, 2.5 * k] } : { w: 0.7 });
  // entry gate: open edge with outward chevrons
  for (const e of R.gate) {
    const x = (ox + e.x + [0.5, 1, 0.5, 0][e.d]!) * C;
    const y = (oy + e.y + [0, 0.5, 1, 0.5][e.d]!) * C;
    c.push(x, y, ANGD[e.d]!, k, k);
    c.line(-CELL * 0.5, 0, -CELL * 0.32, 0, { w: 1.6 });
    c.line(CELL * 0.32, 0, CELL * 0.5, 0, { w: 1.6 });
    c.poly(
      [
        [-4, -3],
        [0, -7],
        [4, -3],
      ],
      { w: 1.1 },
      false,
    );
    c.pop();
  }
  // fixtures
  const fa = o.unpowered ? 0.45 : 1;
  R.fx.forEach((f, i) => {
    if (o.hideFx?.has(i)) return;
    c.push((ox + f.x) * C, (oy + f.y) * C, f.a, C / 10.5, C / 10.5);
    const keep = c.alpha;
    c.alpha *= fa;
    FX_ART[f.k](c);
    c.alpha = keep;
    c.pop();
  });
  modMarks(c, b, R, ox, oy, C);
}

function insetOutline(c: Canvas, R: RotData, ox: number, oy: number, C: number, o: DrawOpts): void {
  const set = new Set(R.cells.map((q) => K(q[0], q[1])));
  const i = 3 * (C / CELL);
  for (const [x, y] of R.cells)
    for (let d = 0; d < 4; d++) {
      if (set.has(K(x + dx(d), y + dy(d)))) continue;
      const X = (ox + x) * C;
      const Y = (oy + y) * C;
      const has = (dd: number) => !set.has(K(x + dx(dd), y + dy(dd)));
      if (d === 0) c.line(X + (has(3) ? i : 0), Y + i, X + C - (has(1) ? i : 0), Y + i, o);
      if (d === 2) c.line(X + (has(3) ? i : 0), Y + C - i, X + C - (has(1) ? i : 0), Y + C - i, o);
      if (d === 3) c.line(X + i, Y + (has(0) ? i : 0), X + i, Y + C - (has(2) ? i : 0), o);
      if (d === 1) c.line(X + C - i, Y + (has(0) ? i : 0), X + C - i, Y + C - (has(2) ? i : 0), o);
    }
}

function modMarks(c: Canvas, b: Block, R: RotData, ox: number, oy: number, C: number): void {
  const cells = R.cells;
  const n = cells.length;
  const k = C / CELL;
  const M: DrawOpts = { mod: 1, w: 0.9 };
  const at = (i: number): [number, number] => {
    const q = cells[(i * 7919) % n]!;
    return [(ox + q[0] + 0.5) * C, (oy + q[1] + 0.5) * C];
  };
  c.push(0, 0, 0, 1, 1);
  for (const m of b.mods) {
    const P = (i: number) => {
      const [x, y] = at(i);
      c.push(x, y, 0, k, k);
    };
    if (m === 'dark') {
      P(8);
      c.arc(0, 0, 5, PI * 0.35, PI * 1.65, M);
      c.arc(2.2, 0, 3.6, PI * 0.42, PI * 1.58, M);
      c.pop();
    }
    if (m === 'cluttered')
      for (let i = 1; i <= 3; i++) {
        P(i * 3 + 1);
        c.line(-5, 4, -1, 6, M);
        c.line(2, -5, 6, -3, M);
        c.pop();
      }
    if (m === 'cramped') {
      P(2);
      c.poly(
        [
          [-7, -4],
          [-3, 0],
          [-7, 4],
        ],
        M,
        false,
      );
      c.poly(
        [
          [7, -4],
          [3, 0],
          [7, 4],
        ],
        M,
        false,
      );
      c.pop();
    }
    if (m === 'fortified') {
      P(3);
      for (const ddx of [-6, -2, 2, 6]) c.poly(ell(ddx, 0, 2, 1.4, 12), { mod: 1, w: 0.7, fill: 0.25 });
      c.pop();
    }
    if (m === 'alarmed') {
      P(1);
      c.circ(0, 0, 2.2, { mod: 1, fill: 1, w: 0.5, a: 0.9 });
      c.arc(0, 0, 5, -PI * 0.8, -PI * 0.2, M);
      c.pop();
    }
    if (m === 'trapped')
      for (let i = 1; i <= 2; i++) {
        P(i * 5 + 2);
        c.line(-3, -3, 3, 3, M);
        c.line(3, -3, -3, 3, M);
        c.pop();
      }
    if (m === 'sealed') {
      P(4);
      c.rect(0, 0, 8, 8, M);
      for (const ddx of [-2, 0, 2]) c.line(ddx, -4, ddx, 4, { mod: 1, w: 0.7 });
      c.pop();
    }
    if (m === 'sprinklers')
      for (let i = 0; i < Math.min(n, 6); i++) {
        P(i * 11 + 3);
        const X = 6;
        const Y = -6;
        const S: DrawOpts = { mod: 1, w: 0.6 };
        c.line(X - 2, Y, X + 2, Y, S);
        c.line(X, Y - 2, X, Y + 2, S);
        c.line(X - 1.4, Y - 1.4, X + 1.4, Y + 1.4, S);
        c.line(X + 1.4, Y - 1.4, X - 1.4, Y + 1.4, S);
        c.pop();
      }
  }
  c.pop();
}

/** Door: architectural plan symbol, two leaves hinged at the jambs. Optional doors get white hinge rings. */
export function drawDoor(c: Canvas, d: Pick<Door, 'p0' | 'p1' | 'd' | 'open' | 'opt'>, cell = CELL, hinges = true): void {
  const C = cell;
  const k = C / CELL;
  const x0 = d.p0[0] * C;
  const y0 = d.p0[1] * C;
  const x1 = d.p1[0] * C;
  const y1 = d.p1[1] * C;
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  const nx = -dx(d.d);
  const ny = -dy(d.d);
  const L = C * 0.92;
  const jx = dy(d.d) !== 0 ? 0 : 3 * k;
  const jy = dy(d.d) !== 0 ? 3 * k : 0;
  for (const [x, y] of [
    [x0, y0],
    [x1, y1],
  ] as const)
    c.line(x - jx, y - jy, x + jx, y + jy, { w: 1.8 });
  for (const [hx, hy] of [
    [x0, y0],
    [x1, y1],
  ] as const) {
    if (d.open) {
      const an = Math.atan2(ny, nx);
      const au = Math.atan2(my - hy, mx - hx);
      let dl = au - an;
      while (dl > PI) dl -= 2 * PI;
      while (dl < -PI) dl += 2 * PI;
      c.line(hx, hy, hx + nx * L, hy + ny * L, { w: 1.6 });
      c.arc(hx, hy, L, an, an + dl, { w: 0.7, dim: 1, dash: [2 * k, 2 * k] });
      if (d.opt && hinges) c.circ(hx, hy, 2.6 * k, { mod: 1, w: 1 });
    } else c.line(hx, hy, hx + (mx - hx) * 0.92, hy + (my - hy) * 0.92, { mod: 1, w: 2.2 });
  }
}
