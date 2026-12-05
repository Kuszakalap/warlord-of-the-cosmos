/**
 * Projectiles, impacts and damage labels for the battle view (v1.7).
 *
 * Shots in the sim are instant; here each one becomes a projectile that travels from the shooter to where it
 * lands, so the eye can follow who fired at whom. A damage label appears when the projectile lands, not when
 * the sim resolves the hit. Everything is timed with the view's smooth clock (the same one units are drawn
 * with), never with the 10 Hz sim clock.
 */
import { BitmapText, Container, Graphics } from 'pixi.js';
import { FORMS, type DmgType } from '@/data/units';
import type { ShotFx } from '@/sim/battle';
import type { Side } from '@/sim/roster';
import { CELL } from './art/hqArt';

export const DMG_COL: Record<string, number> = { kinetic: 0xeaf6ff, laser: 0x7fe3ff, plasma: 0xffa24a, ion: 0xb59bff, explosive: 0xffd65a };

/** Cells per second by damage type; lobbed and melee forms override it. */
const SPEED: Record<string, number> = { kinetic: 55, laser: Infinity, plasma: 26, ion: 34, explosive: 40 };
const LOB_SPEED = 13;
const MELEE = new Set(['blade', 'baton', 'butt']);

const formOf = (k: string) => (FORMS as Record<string, { lob?: boolean; cone?: boolean; pellets?: number; max: number } | undefined>)[k];

/** Seconds a projectile of this form and damage type takes to travel `d` cells. Shared by shots and labels. */
export function travel(form: string, type: string, d: number): number {
  if (MELEE.has(form) || d < 1.7) return 0;
  const F = formOf(form);
  if (F?.lob) return Math.max(0.22, d / LOB_SPEED);
  if (F?.cone) return 0.05;
  const v = SPEED[type] ?? 50;
  return v === Infinity ? 0 : Math.max(0.03, d / v);
}

interface Proj {
  s: ShotFx;
  dur: number;
  /** Where the projectile ends: the target on a hit, past it on a miss. */
  ex: number;
  ey: number;
  seed: number;
}

export interface HitRec {
  x: number;
  y: number;
  a: number;
  type: DmgType;
  t: number;
  side: Side;
  target: number;
  group: number;
  mult: number;
  sx: number;
  sy: number;
  form: string;
}

export class ShotLayer {
  readonly core = new Graphics();
  readonly glow = new Graphics();
  readonly labels = new Container();
  private live: Proj[] = [];
  private seen = new WeakSet<ShotFx>();
  private pool: DmgLabel[] = [];

  reset(): void {
    this.live = [];
    this.seen = new WeakSet();
  }

  /** Picks up new sim shots. Call every frame (shots stay in the sim for 0.35 s). */
  ingest(shots: ShotFx[]): void {
    for (const s of shots) {
      if (this.seen.has(s)) continue;
      this.seen.add(s);
      const d = Math.hypot(s.x1 - s.x0, s.y1 - s.y0);
      let ex = s.x1;
      let ey = s.y1;
      const seed = (Math.sin(s.t * 12.9898 + s.x0 * 78.233 + s.y0 * 37.719) * 43758.5453) % 1;
      if (!s.hit && !s.splash && !MELEE.has(s.form) && d > 0.5) {
        // misses visibly fly past the target, a little to one side
        const ux = (s.x1 - s.x0) / d;
        const uy = (s.y1 - s.y0) / d;
        const side = seed > 0 ? 1 : -1;
        ex = s.x1 + ux * 1.6 - uy * side * (0.45 + Math.abs(seed) * 0.4);
        ey = s.y1 + uy * 1.6 + ux * side * (0.45 + Math.abs(seed) * 0.4);
      }
      const dur = travel(s.form, s.type, Math.hypot(ex - s.x0, ey - s.y0));
      this.live.push({ s, dur, ex, ey, seed });
    }
  }

  /** Draws projectiles and impacts at view time `now`. `zoom` keeps strokes readable at any zoom. */
  draw(now: number, zoom: number): void {
    const c = this.core;
    const g = this.glow;
    c.clear();
    g.clear();
    const w = 1 / Math.max(0.6, Math.min(2.5, zoom)) * 2; // ~2 screen px
    const keep: Proj[] = [];
    for (const p of this.live) {
      const { s } = p;
      const age = now - s.t;
      if (age < 0) {
        keep.push(p);
        continue;
      }
      const IMPACT = s.splash ? 0.45 : 0.28;
      if (age > p.dur + IMPACT + 0.15) continue;
      keep.push(p);
      const col = DMG_COL[s.type] ?? 0xffffff;
      const x0 = s.x0 * CELL;
      const y0 = s.y0 * CELL;
      const x1 = p.ex * CELL;
      const y1 = p.ey * CELL;
      const F = formOf(s.form);
      if (MELEE.has(s.form)) {
        // a quick slash arc at the target
        const k = age / 0.22;
        if (k < 1) {
          const a = Math.atan2(y1 - y0, x1 - x0);
          const r = CELL * 0.55;
          c.moveTo(x1 + Math.cos(a - 1.1) * r, y1 + Math.sin(a - 1.1) * r)
            .arc(x1, y1, r, a - 1.1, a - 1.1 + 2.2 * Math.min(1, k * 2))
            .stroke({ width: w * 1.6, color: 0xffffff, alpha: 1 - k });
        }
      } else if (F?.cone) {
        // projector: a flickering spray wedge
        const k = age / 0.18;
        if (k < 1) {
          const a = Math.atan2(y1 - y0, x1 - x0);
          const R = F.max * CELL;
          const flick = 0.75 + 0.25 * Math.sin(age * 90 + p.seed * 10);
          c.moveTo(x0, y0).lineTo(x0 + Math.cos(a - 0.4) * R, y0 + Math.sin(a - 0.4) * R).arc(x0, y0, R, a - 0.4, a + 0.4).lineTo(x0, y0).fill({ color: col, alpha: 0.16 * (1 - k) * flick });
          g.moveTo(x0, y0).lineTo(x0 + Math.cos(a) * R * 0.8, y0 + Math.sin(a) * R * 0.8).stroke({ width: w * 5, color: col, alpha: 0.5 * (1 - k) });
        }
      } else if (p.dur === 0) {
        // laser: an instant beam that fades
        const k = age / 0.16;
        if (k < 1) {
          c.moveTo(x0, y0).lineTo(x1, y1).stroke({ width: w * 1.2, color: 0xffffff, alpha: 1 - k });
          g.moveTo(x0, y0).lineTo(x1, y1).stroke({ width: w * 4, color: col, alpha: 0.9 * (1 - k) });
        }
      } else if (age <= p.dur) {
        const k = age / p.dur;
        const pellets = F?.pellets ? Math.min(4, F.pellets) : 1;
        for (let i = 0; i < pellets; i++) {
          // shotgun pellets fan out slightly
          const spread = pellets > 1 ? (i / (pellets - 1) - 0.5) * 0.22 : 0;
          const a = Math.atan2(y1 - y0, x1 - x0) + spread;
          const L = Math.hypot(x1 - x0, y1 - y0);
          const tx = x0 + Math.cos(a) * L;
          const ty = y0 + Math.sin(a) * L;
          let hx = x0 + (tx - x0) * k;
          let hy = y0 + (ty - y0) * k;
          if (F?.lob) {
            // lobbed shell: an arc, drawn as a round shell with a short trail
            const h = Math.min(CELL * 3, L * 0.35) * 4 * k * (1 - k);
            hy -= h;
            c.circle(hx, hy, w * 2.2).fill({ color: col }).stroke({ width: w * 0.8, color: 0x000000, alpha: 0.6 });
            g.circle(hx, hy, w * 5).fill({ color: col, alpha: 0.8 });
            continue;
          }
          // tracer: bright head and a fading tail (~2 cells, shorter for slow bolts)
          const tail = Math.min(L * k, CELL * (s.type === 'kinetic' ? 2.4 : 1.4));
          const bx = hx - Math.cos(a) * tail;
          const by = hy - Math.sin(a) * tail;
          if (s.type === 'ion') {
            // ion: a jagged arc
            const n = 4;
            c.moveTo(bx, by);
            for (let j = 1; j <= n; j++) {
              const f = j / n;
              const off = j === n ? 0 : (((j + Math.floor(age * 30)) % 2) * 2 - 1) * w * 2;
              c.lineTo(bx + (hx - bx) * f - Math.sin(a) * off, by + (hy - by) * f + Math.cos(a) * off);
            }
            c.stroke({ width: w, color: col, alpha: 0.95 });
          } else {
            c.moveTo(bx, by).lineTo(hx, hy).stroke({ width: w * (s.type === 'plasma' ? 1.8 : 1.1), color: col, alpha: 0.9 });
          }
          c.circle(hx, hy, w * (s.type === 'plasma' ? 1.8 : 1.1)).fill({ color: 0xffffff });
          g.moveTo(bx, by).lineTo(hx, hy).stroke({ width: w * 4, color: col, alpha: 0.7 });
        }
      }
      // impact
      const ia = age - p.dur;
      if (ia >= 0 && ia < IMPACT && !F?.cone) {
        const k = ia / IMPACT;
        if (s.splash) {
          const R = CELL * Math.min(2.2, s.splash * 0.9 + 0.2);
          c.circle(x1, y1, R * (0.3 + 0.7 * k)).stroke({ width: w * 1.6, color: DMG_COL.explosive!, alpha: 1 - k });
          g.circle(x1, y1, R * 0.6 * (1 - k * 0.5)).fill({ color: DMG_COL.explosive!, alpha: 0.7 * (1 - k) });
        } else if (s.hit) {
          // sparks
          for (let j = 0; j < 5; j++) {
            const a = p.seed * 7 + j * 1.256;
            const r0 = CELL * 0.12;
            const r1 = CELL * (0.25 + 0.3 * k);
            c.moveTo(x1 + Math.cos(a) * r0, y1 + Math.sin(a) * r0).lineTo(x1 + Math.cos(a) * r1, y1 + Math.sin(a) * r1).stroke({ width: w, color: col, alpha: 1 - k });
          }
          g.circle(x1, y1, CELL * 0.35 * (1 - k * 0.5)).fill({ color: col, alpha: 0.8 * (1 - k) });
        } else if (!MELEE.has(s.form)) {
          // miss: a small dull puff where it lands
          c.circle(x1, y1, CELL * (0.08 + 0.15 * k)).stroke({ width: w * 0.8, color: 0x9aa6a8, alpha: 0.6 * (1 - k) });
        }
      }
    }
    this.live = keep;
  }

  /**
   * Damage labels: [group swatch] value ×armour. A label appears when the projectile lands; hits by one group on
   * one target landing within 0.5 s add up into one label, which bumps when it grows. At most 3 stack per target.
   */
  drawLabels(hits: HitRec[], now: number, zoom: number, visible: (h: HitRec) => boolean, colourOf: (h: HitRec) => { col: number; own: boolean }): void {
    const LIFE = 1.2;
    type M = { h: HitRec; land: number; a: number; last: number };
    const merged = new Map<string, M>();
    for (let i = hits.length - 1; i >= 0; i--) {
      const h = hits[i]!;
      if (now - h.t > LIFE + 1.5) break;
      const land = h.t + travel(h.form, h.type, Math.hypot(h.x - h.sx, h.y - h.sy));
      if (land > now || now - land >= LIFE || !visible(h)) continue;
      const key = `${h.target}|${h.group}|${h.type}|${Math.floor(land / 0.5)}`;
      const m = merged.get(key);
      if (m) {
        m.a += h.a;
        m.land = Math.min(m.land, land);
        m.last = Math.max(m.last, land);
      } else merged.set(key, { h, land, a: h.a, last: land });
    }
    const per = new Map<number, number>();
    const sc = (1 / Math.max(0.7, Math.min(2.2, zoom))) * 1.15;
    let k = 0;
    const placed: { x: number; y: number; w: number }[] = [];
    const H = 12 * sc;
    for (const m of [...merged.values()].sort((p, q) => p.land - q.land)) {
      if (k >= 40) break;
      const slot = per.get(m.h.target) ?? 0;
      if (slot >= 3) continue;
      per.set(m.h.target, slot + 1);
      let lab = this.pool[k];
      if (!lab) {
        lab = new DmgLabel();
        this.pool.push(lab);
        this.labels.addChild(lab);
      }
      const { col, own } = colourOf(m.h);
      lab.set(col, own, m.a >= 9.5 ? String(Math.round(m.a)) : m.a.toFixed(1), DMG_COL[m.h.type] ?? 0xffffff, m.h.mult);
      const age = (now - m.land) / LIFE;
      const bump = 1 + 0.3 * Math.max(0, 1 - (now - m.last) / 0.15);
      // place at the target, rising; step up past labels already placed so neighbours don't overlap
      const x = m.h.x * CELL;
      let y = m.h.y * CELL - CELL * 0.5 - Math.sqrt(age) * 12;
      const w = lab.w * sc;
      for (let tries = 0; tries < 6 && placed.some((q) => Math.abs(q.x - x) < (q.w + w) / 2 + 2 && Math.abs(q.y - y) < H); tries++) y -= H;
      placed.push({ x, y, w });
      lab.position.set(x, y);
      lab.alpha = age < 0.65 ? 1 : 1 - ((age - 0.65) / 0.35) ** 2;
      lab.scale.set(sc * bump);
      lab.visible = true;
      k++;
    }
    for (; k < this.pool.length; k++) this.pool[k]!.visible = false;
  }
}

const FONT = { fontFamily: 'Inter, Arial, sans-serif', fontWeight: '700' as const, fill: 0xffffff, stroke: { color: 0x000000, width: 5 } };

/** One label: swatch in the shooter's group colour, damage (tinted by type), armour multiplier (tinted by effect). */
class DmgLabel extends Container {
  private sw = new Graphics();
  // bitmap text: changing the number is cheap (plain Text re-renders a texture every change)
  private val = new BitmapText({ text: '', style: { ...FONT, fontSize: 22 } });
  private eff = new BitmapText({ text: '', style: { ...FONT, fontSize: 18 } });
  private key = '';
  /** Unscaled width, for overlap checks. */
  w = 0;
  constructor() {
    super();
    this.val.scale.set(0.5);
    this.eff.scale.set(0.5);
    this.val.anchor.set(0, 1);
    this.eff.anchor.set(0, 1);
    this.addChild(this.sw, this.val, this.eff);
  }
  set(gcol: number, own: boolean, v: string, vcol: number, mult: number): void {
    const m = mult.toFixed(2).replace(/0$/, '');
    const key = `${gcol}|${own}|${v}|${vcol}|${m}`;
    if (key === this.key) return;
    this.key = key;
    this.val.text = v;
    this.val.tint = vcol;
    this.eff.text = '×' + m;
    this.eff.tint = mult >= 1.05 ? 0x7dff8a : mult <= 0.95 ? 0xff7b7b : 0xb8c4c6;
    const S = 7;
    const w = S + 3 + this.val.width + 2 + this.eff.width;
    this.w = w;
    const x0 = -w / 2;
    this.sw.clear();
    if (own) this.sw.rect(x0, -S - 3, S, S).fill(gcol).stroke({ width: 1.5, color: 0x000000 });
    else this.sw.rect(x0 - 0.5, -S - 3.5, S + 1, S + 1).stroke({ width: 3.5, color: 0x000000 }).rect(x0 + 0.5, -S - 2.5, S - 1, S - 1).stroke({ width: 1.6, color: gcol });
    this.val.x = x0 + S + 3;
    this.eff.x = this.val.x + this.val.width + 2;
    this.eff.y = -1;
  }
}
