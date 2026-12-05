/**
 * Backend-neutral drawing API (the template's `mk()`), shared by every layer.
 *
 * Part drawings call `c.poly/line/circ/dot/rect/arc/push/pop` in local units. `mk()` applies the
 * current transform and style, then hands finished polylines to a backend `PathFn`
 * (PixiJS: `pixiPath`, Canvas 2D: `canvasPath`). The same drawing code therefore renders in
 * both, and part drawings stay free of PixiJS imports.
 */

export type Pt = readonly [number, number];

/** Style handed to the backend for one polyline. */
export interface Stroke {
  color: number;
  alpha: number;
  /** Line width in output pixels; 0 = no stroke. */
  width: number;
  /** Fill alpha factor (0 = no fill); only used for closed paths. */
  fill: number;
}

/** A backend: draws one polyline. */
export type PathFn = (pts: Pt[], closed: boolean, s: Stroke) => void;

/** Per-call style options. */
export interface DrawOpts {
  /** Fill alpha factor for closed shapes. */
  fill?: number;
  /** Stroke width factor (×1.3 × the canvas line-width factor). */
  w?: number;
  /** Dimmed (×0.42 alpha). */
  dim?: boolean | number;
  /** Modifier colour (white): ammo marks, room modifiers. */
  mod?: boolean | number;
  /** Extra alpha factor. */
  a?: number;
  /** Dash pattern [on, off] in local units. */
  dash?: readonly [number, number] | null;
  /** Explicit colour, overriding the canvas colour (e.g. armour variants). */
  col?: number;
}

export interface Canvas {
  /** Current colour (side hue). */
  col: number;
  /** Current alpha. */
  alpha: number;
  /** Default dash pattern for every shape, or null. */
  dash: readonly [number, number] | null;
  poly(p: readonly Pt[], o?: DrawOpts, closed?: boolean): void;
  line(x0: number, y0: number, x1: number, y1: number, o?: DrawOpts): void;
  circ(x: number, y: number, r: number, o?: DrawOpts): void;
  dot(x: number, y: number, r: number, o?: DrawOpts): void;
  rect(cx: number, cy: number, w: number, h: number, o?: DrawOpts): void;
  arc(x: number, y: number, r: number, a0: number, a1: number, o?: DrawOpts): void;
  /** Push a transform: translate (x, y), rotate r, scale (sx, sy). */
  push(x?: number, y?: number, r?: number, sx?: number, sy?: number): void;
  pop(): void;
}

/** White used for modifiers and ammo marks (`spec/00` §1.6). */
export const MOD_COLOUR = 0xeaf6ff;

type M = [number, number, number, number, number, number];

/**
 * Creates a drawing canvas over a backend.
 * @param lw line-width factor (use 1/scale to keep strokes constant on screen)
 */
export function mk(path: PathFn, col: number, alpha = 1, lw = 1): Canvas {
  const stack: M[] = [];
  let m: M = [1, 0, 0, 1, 0, 0];
  const tp = (x: number, y: number): Pt => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const c: Canvas = {
    col,
    alpha,
    dash: null,
    poly(p, o = {}, closed = true) {
      if (dashed(p, closed, o)) return;
      path(
        p.map((q) => tp(q[0], q[1])),
        closed,
        sty(o),
      );
    },
    line(x0, y0, x1, y1, o = {}) {
      c.poly(
        [
          [x0, y0],
          [x1, y1],
        ],
        o,
        false,
      );
    },
    circ(x, y, r, o = {}) {
      const p: Pt[] = [];
      for (let i = 0; i < 18; i++) p.push([x + r * Math.cos((i / 18) * 2 * Math.PI), y + r * Math.sin((i / 18) * 2 * Math.PI)]);
      c.poly(p, o);
    },
    dot(x, y, r, o = {}) {
      c.circ(x, y, r, { ...o, fill: 1 });
    },
    rect(x, y, w, h, o = {}) {
      c.poly(
        [
          [x - w / 2, y - h / 2],
          [x + w / 2, y - h / 2],
          [x + w / 2, y + h / 2],
          [x - w / 2, y + h / 2],
        ],
        o,
      );
    },
    arc(x, y, r, a0, a1, o = {}) {
      const n = 14;
      const p: Pt[] = [];
      for (let i = 0; i <= n; i++) {
        const t = a0 + ((a1 - a0) * i) / n;
        p.push([x + r * Math.cos(t), y + r * Math.sin(t)]);
      }
      c.poly(p, o, false);
    },
    push(x = 0, y = 0, r = 0, sx = 1, sy = 1) {
      stack.push(m);
      const co = Math.cos(r);
      const si = Math.sin(r);
      const n = [co * sx, si * sx, -si * sy, co * sy, x, y] as const;
      m = [
        m[0] * n[0] + m[2] * n[1],
        m[1] * n[0] + m[3] * n[1],
        m[0] * n[2] + m[2] * n[3],
        m[1] * n[2] + m[3] * n[3],
        m[0] * n[4] + m[2] * n[5] + m[4],
        m[1] * n[4] + m[3] * n[5] + m[5],
      ];
    },
    pop() {
      const top = stack.pop();
      if (top) m = top;
    },
  };
  function sty(o: DrawOpts): Stroke {
    return {
      color: o.mod ? MOD_COLOUR : (o.col ?? c.col),
      alpha: c.alpha * (o.dim ? 0.42 : 1) * (o.a ?? 1),
      width: 1.3 * lw * (o.w ?? 1),
      fill: o.fill ?? 0,
    };
  }
  function dashed(pts: readonly Pt[], closed: boolean, o: DrawOpts): boolean {
    const d = o.dash ?? c.dash;
    if (!d) return false;
    const first = pts[0];
    if (!first) return true;
    const P = closed ? [...pts, first] : pts;
    const s = sty(o);
    const sc = Math.hypot(m[0], m[1]);
    if (s.fill) path(pts.map((p) => tp(p[0], p[1])), true, { ...s, width: 0 });
    let on = true;
    let left = d[0] * sc;
    let i = 0;
    for (let k = 0; k < P.length - 1; k++) {
      const pa = P[k] as Pt;
      const pb = P[k + 1] as Pt;
      let a = tp(pa[0], pa[1]);
      const b = tp(pb[0], pb[1]);
      let L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      while (L > 0) {
        const step = Math.min(L, left);
        const t = step / L;
        const nx = a[0] + (b[0] - a[0]) * t;
        const ny = a[1] + (b[1] - a[1]) * t;
        if (on) path([a, [nx, ny]], false, { ...s, fill: 0 });
        a = [nx, ny];
        L -= step;
        left -= step;
        if (left <= 1e-6) {
          on = !on;
          left = d[++i % 2]! * sc;
        }
      }
    }
    return true;
  }
  return c;
}

/** Hex string for a 0xRRGGBB number. */
export const hex = (n: number): string => '#' + n.toString(16).padStart(6, '0');

/** Canvas 2D backend. */
export const canvasPath =
  (g: CanvasRenderingContext2D): PathFn =>
  (pts, closed, s) => {
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    if (closed) g.closePath();
    g.strokeStyle = g.fillStyle = hex(s.color);
    g.lineJoin = 'round';
    g.lineCap = 'round';
    if (s.fill && closed) {
      g.globalAlpha = s.fill * s.alpha;
      g.fill();
    }
    if (s.width > 0) {
      g.globalAlpha = s.alpha;
      g.lineWidth = s.width;
      g.stroke();
    }
    g.globalAlpha = 1;
  };

/** Collects paths into a list, for tests and for counting draw calls. */
export function recordPath(out: { pts: Pt[]; closed: boolean; s: Stroke }[]): PathFn {
  return (pts, closed, s) => out.push({ pts, closed, s });
}
