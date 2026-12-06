/**
 * Soldier art through the shared drawing API (`spec/03` §4.11, Soldier recognition chart).
 * Units face up (-y). Body hull ~10 units across; one map cell ≈ 22 units.
 */
import type { Canvas, Pt } from '@/shared/draw';
import { ARMOUR, ARMOUR_COL, strongVs, type ArmourKey, type BodyKey, type DmgType, type FormKey, type Hand, type Loadout, type RearKey, type ToolKey } from '@/data/units';

const PI = Math.PI;
const ell = (rx: number, ry: number, n = 18): Pt[] => Array.from({ length: n }, (_, i) => [rx * Math.cos((i / n) * 2 * PI), ry * Math.sin((i / n) * 2 * PI)] as Pt);

interface BodyArt {
  hull: Pt[];
  /** Right shoulder position. */
  R: Pt;
  /** Back offset for rear items. */
  rear: number;
  post: (c: Canvas) => void;
}
export const BODY_ART: Record<BodyKey, BodyArt> = {
  light: { hull: ell(9, 5), R: [8, -1], rear: 4, post: (c) => c.circ(0, -0.5, 3.8, { fill: 0.35 }) },
  heavy: {
    hull: [
      [-8, -7],
      [8, -7],
      [13, 0],
      [8, 7],
      [-8, 7],
      [-13, 0],
    ],
    R: [13, -1],
    rear: 8,
    post: (c) => {
      c.rect(0, -2, 7, 7, { fill: 0.35 });
      c.line(-2.5, -4.6, 2.5, -4.6, { w: 1.3 });
    },
  },
  engineer: {
    hull: [
      [-9.5, -4],
      [9.5, -4],
      [10.5, 4],
      [-10.5, 4],
    ],
    R: [10, -1],
    rear: 5,
    post: (c) => {
      c.circ(0, -1, 3.8, { fill: 0.35 });
      c.line(-2.2, -3, 2.2, -3, { w: 1.1 });
      for (const x of [-7.4, -4.6, 4.6, 7.4]) c.rect(x, 2.4, 1.9, 1.8, { fill: 0.45 });
      c.line(-8.5, -3.4, 8.5, 3.4, { w: 0.5, dim: 1 });
    },
  },
};

function along(hull: Pt[], sc: number, step: number): [number, number, number, number][] {
  const P = hull.map(([x, y]) => [x * sc, y * sc] as Pt);
  const out: [number, number, number, number][] = [];
  let carry = 0;
  for (let i = 0; i < P.length; i++) {
    const a = P[i]!;
    const b = P[(i + 1) % P.length]!;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let t = carry;
    while (t < L) {
      const x = a[0] + ((b[0] - a[0]) * t) / L;
      const y = a[1] + ((b[1] - a[1]) * t) / L;
      const n = Math.hypot(x, y) || 1;
      out.push([x, y, x / n, y / n]);
      t += step;
    }
    carry = t - L;
  }
  return out;
}
const hullR = (h: Pt[]) => Math.max(...h.map(([x, y]) => Math.hypot(x, y)));

/**
 * Armour outline: texture = what it stops; colour = variant (D66).
 * `bold` (battle map, 2026-12-06): drawn further out and about twice as thick, so it reads at map zoom.
 */
export function drawArmour(c: Canvas, hull: Pt[], a: ArmourKey, bold = false): void {
  const s = strongVs(a);
  const R = hullR(hull);
  const col = ARMOUR_COL[ARMOUR[a].set];
  const k = bold ? 2.2 : 1;
  const sc = bold ? 1.38 : 1.2;
  if (s === 'kinetic') {
    c.push(0, 0, 0, sc, sc);
    c.poly(hull, { w: 1.05 * k, col });
    c.pop();
    if (bold) {
      c.push(0, 0, 0, sc + 0.22, sc + 0.22);
      c.poly(hull, { w: 1.05 * k * 0.6, col });
      c.pop();
    }
  } else if (s === 'laser') {
    for (const [x, y, nx, ny] of along(hull, sc, R * (bold ? 0.5 : 0.34))) {
      const L = 0.9 * (bold ? 1.8 : 1);
      c.line(x - nx * L, y - ny * L, x + nx * L, y + ny * L, { w: 0.85 * k * 0.8, col });
      c.line(x + ny * L, y - nx * L, x - ny * L, y + nx * L, { w: 0.85 * k * 0.8, col });
    }
  } else if (s === 'plasma') {
    c.push(0, 0, 0, sc, sc);
    c.poly(hull, { w: 1.35 * k, dash: bold ? [4, 2.4] : [3, 1.7], col });
    c.pop();
  } else if (s === 'ion') {
    for (const [x, y] of along(hull, sc, bold ? 3.2 : 2.3)) c.dot(x, y, 0.62 * (bold ? 1.9 : 1), { col });
  } else {
    c.arc(0, 0, R * (bold ? 1.3 : 1.18), -PI / 2 - 1.05, -PI / 2 + 1.05, { w: 1.5 * k, col });
    c.arc(0, 0, R * (bold ? 1.52 : 1.32), -PI / 2 - 0.7, -PI / 2 + 0.7, { w: 0.8 * k, dim: bold ? 0 : 1, col });
  }
}

/** Weapon forms; each returns the muzzle point. */
export const FORM_ART: Record<FormKey, (c: Canvas) => Pt> = {
  pistol: (c) => {
    c.rect(0, -2, 2.2, 4, { fill: 0.4 });
    c.line(0, -4, 0, -7.5, { w: 1.2 });
    return [0, -7.8];
  },
  smg: (c) => {
    c.rect(0, -3, 2.8, 8, { fill: 0.35 });
    c.rect(1.9, -1, 1.2, 2.6);
    c.line(0, -7, 0, -9.5);
    return [0, -9.8];
  },
  shotgun: (c) => {
    c.rect(0, -2, 3.6, 5, { fill: 0.35 });
    c.line(-0.9, -4, -0.9, -14);
    c.line(0.9, -4, 0.9, -14);
    return [0, -14.3];
  },
  rifle: (c) => {
    c.rect(0, -6, 2.4, 14, { fill: 0.35 });
    c.rect(1.7, -3.5, 1.4, 3);
    c.line(0, -13, 0, -16.5, { w: 1.1 });
    return [0, -16.8];
  },
  marksman: (c) => {
    c.rect(0, -7, 2, 16, { fill: 0.35 });
    c.circ(0, -7.5, 1.7, { fill: 0.2 });
    c.line(0, -15, 0, -22.5, { w: 0.9 });
    c.line(-1.2, -1, 1.2, -1, { w: 0.7 });
    return [0, -22.8];
  },
  projector: (c) => {
    c.circ(3.8, 1.6, 2.5, { fill: 0.3 });
    c.rect(0, -2.5, 3, 6, { fill: 0.3 });
    c.poly(
      [
        [-1.5, -5.5],
        [1.5, -5.5],
        [3.4, -10.5],
        [-3.4, -10.5],
      ],
      { fill: 0.22 },
    );
    return [0, -11];
  },
  launcher: (c) => {
    c.rect(0, -5, 4.6, 11, { fill: 0.2 });
    c.circ(0, -3, 2.4);
    c.line(0, -10.5, 0, -12.5, { w: 2 });
    return [0, -12.8];
  },
  heavygun: (c) => {
    c.rect(0, -6, 6, 12, { fill: 0.3 });
    c.circ(0, -1, 2.2);
    for (const x of [-1.6, 0, 1.6]) c.line(x, -12, x, -26, { w: 0.9 });
    c.rect(0, -17, 5.4, 2, { fill: 0.4 });
    c.rect(3.6, -3, 1.6, 4, { fill: 0.4 });
    return [0, -26.3];
  },
  heavylauncher: (c) => {
    c.rect(0, -8, 5.2, 24, { fill: 0.18, w: 1.2 });
    c.line(-2.6, 4, -3.6, 6.5);
    c.line(2.6, 4, 3.6, 6.5);
    c.rect(3.8, -6, 1.6, 3, { fill: 0.4 });
    c.circ(0, -18, 1.6);
    return [0, -20.3];
  },
  blade: (c) => {
    c.poly(
      [
        [-1, 0],
        [1, 0],
        [0.7, -14],
        [0, -17],
        [-0.7, -14],
      ],
      { fill: 0.35 },
    );
    return [0, -17];
  },
  baton: (c) => {
    c.rect(0, 0, 1.8, 4, { fill: 0.4 });
    c.line(0, -2, 0, -12, { w: 1.7 });
    c.circ(0, -12.8, 1.2, { fill: 0.4 });
    return [0, -13.6];
  },
};
export const TOOL_ART: Record<ToolKey, (c: Canvas) => void> = {
  shield: (c) => c.arc(-2, 4, 11, -PI / 2 - 0.75, -PI / 2 + 0.75, { w: 2.4 }),
  breacher: (c) => {
    c.rect(0, -1.5, 4, 5, { fill: 0.25 });
    c.poly(
      [
        [-2, -4],
        [2, -4],
        [0, -11],
      ],
      { fill: 0.35 },
    );
    c.line(-1.3, -6, 1.3, -7, { w: 0.6 });
    c.line(-0.8, -8, 0.8, -8.8, { w: 0.6 });
  },
  medkit: (c) => {
    c.rect(0, -3, 6, 5, { fill: 0.2 });
    c.line(-1.6, -3, 1.6, -3);
    c.line(0, -4.6, 0, -1.4);
  },
};
export const REAR_ART: Record<RearKey, (c: Canvas, y: number) => void> = {
  none: () => {},
  shieldgen: (c, y) => {
    c.rect(0, y + 2.6, 6.4, 3.6, { fill: 0.3 });
    c.circ(0, y + 3, 2, { fill: 0.45 });
    c.arc(0, y + 3, 5, PI * 0.15, PI * 0.85, { w: 0.7, dash: [1.4, 1.2] });
    c.arc(0, y + 3, 7, PI * 0.25, PI * 0.75, { w: 0.5, dim: 1 });
  },
  medpack: (c, y) => {
    c.rect(0, y + 2.8, 7, 4.6, { fill: 0.25 });
    c.line(-1.5, y + 2.8, 1.5, y + 2.8, { w: 0.9 });
    c.line(0, y + 1.3, 0, y + 4.3, { w: 0.9 });
  },
};

/** White damage-type mark at a muzzle. */
export function wmark(c: Canvas, [x, y]: Pt, t: DmgType, k = 1): void {
  const o = { mod: 1, w: 1.1 / k };
  c.push(x, y, 0, k, k);
  if (t === 'kinetic')
    c.poly(
      [
        [-2.6, -0.3],
        [0, -3.4],
        [2.6, -0.3],
      ],
      o,
      false,
    );
  else if (t === 'plasma') {
    c.dot(-2, -1.2, 0.9, o);
    c.dot(0, -2.3, 0.9, o);
    c.dot(2, -1.2, 0.9, o);
  } else if (t === 'ion')
    c.poly(
      [
        [-3, -0.6],
        [-1, -3.4],
        [1, -0.6],
        [3, -3.4],
      ],
      o,
      false,
    );
  else if (t === 'laser') {
    c.line(0, -0.3, 0, -2.9, o);
    c.dot(0, -3.9, 0.85, o);
  } else
    for (let i = 0; i < 6; i++) {
      const a = (i * PI) / 3 + PI / 6;
      c.line(Math.cos(a) * 0.7, -2 + Math.sin(a) * 0.7, Math.cos(a) * 2.3, -2 + Math.sin(a) * 2.3, o);
    }
  c.pop();
}

function hand(c: Canvas, [sx, sy]: Pt, h: Hand, side: number, active: boolean): void {
  c.push(0, 0, 0, side, 1);
  c.line(sx, sy, sx - 1.5, sy - 7, { w: 1.4 });
  c.push(sx - 1.5, sy - 7);
  if (h.kind === 'form') {
    const keep = c.alpha;
    if (!active) c.alpha *= 0.55;
    const tip = FORM_ART[h.k](c);
    c.push(0, 0, 0, side, 1);
    wmark(c, [tip[0] * side, tip[1]], h.dmg, 0.95);
    c.pop();
    c.alpha = keep;
  } else if (h.kind === 'tool') TOOL_ART[h.k](c);
  c.pop();
  c.pop();
}

/**
 * Draws a soldier facing up.
 * @param active which hand's weapon is in use (D67); the other weapon is drawn dimmer. Omit for charts.
 */
export function drawSoldier(c: Canvas, u: Loadout, active?: 'R' | 'L', boldArmour = false): void {
  const b = BODY_ART[u.body];
  const keep = c.alpha;
  REAR_ART[u.rear](c, b.rear);
  c.poly(b.hull, { fill: 0.18 });
  b.post(c);
  drawArmour(c, b.hull, u.armour, boldArmour);
  if (u.L.kind === 'both') {
    const [sx, sy] = b.R;
    c.line(sx, sy, 2.4, -8, { w: 1.4 });
    c.line(-sx, sy, -2.4, -6, { w: 1.4 });
    c.push(0, -6);
    const tip = FORM_ART[u.R.k](c);
    wmark(c, tip, u.R.dmg, 1.05);
    c.pop();
  } else {
    hand(c, b.R, u.R, 1, active !== 'L');
    hand(c, b.R, u.L, -1, active !== 'R');
  }
  c.alpha = keep;
}
