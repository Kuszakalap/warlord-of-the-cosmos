/**
 * PixiJS view of an HQ battle. Reads the simulation, never changes it.
 * Fog of war follows the viewing side (D46, D47); enemies show only when seen (D48),
 * with last known positions, comms blips (D83) and alarms.
 */
import { Application, BitmapText, BlurFilter, Container, Graphics, GraphicsContext, Text } from 'pixi.js';
import { mk, MOD_COLOUR } from '@/shared/draw';
import { pixiPath } from '@/shared/draw/pixi';
import { K, dx, dy } from '@/data/hq';
import { FX_ART, drawBlock, drawDoor, drawToppled, CELL } from './art/hqArt';
import { drawSoldier } from './art/soldierArt';
import { MARGIN } from '@/sim/map';
import type { Battle, Unit } from '@/sim/battle';
import type { Side } from '@/sim/roster';
import { ShotLayer, DMG_COL } from './shotFx';
import { TICK, LOCKDOWN_TIME } from '@/sim/battle';

export const SIDE_COL: Record<Side, number> = { att: 0xff6b57, def: 0x3fe0b0 };
/** Soldier art scale: a soldier is about 0.7 of a cell wide (smaller than v1.2, user 2026-12-05). */
const UNIT_SCALE = CELL / 32;
const RING = CELL * 0.42;
/** Special rooms (2026-12-06): outlined and named for both sides. */
export const SPECIAL_COL = 0xc39bff;
const SPECIAL_ICON: Record<string, string> = { core: '★', generator: '↯', security: '◉', lifesupport: '✚' };
/** Cell-edge segment (cell units) of cell c on side d (0 up, 1 right, 2 down, 3 left). */
export function edgeSeg(W: number, c: number, d: number): [number, number, number, number] {
  const x = c % W;
  const y = Math.floor(c / W);
  return d === 0 ? [x, y, x + 1, y] : d === 1 ? [x + 1, y, x + 1, y + 1] : d === 2 ? [x, y + 1, x + 1, y + 1] : [x, y, x, y + 1];
}

export interface ViewState {
  x: number;
  y: number;
  s: number;
}

export class BattleView {
  app!: Application;
  world = new Container();
  private staticL = new Container();
  private glowL = new Container();
  private unitL = new Container();
  /** Blurred, additive copy of the units: makes their colours glow (user 2026-12-05). */
  private unitGlowL = new Container();
  private unitGlow = new Map<number, Graphics>();
  private over = new Graphics();
  private labelL = new Container();
  private unitGfx = new Map<number, Graphics>();
  private ctxCache = new Map<string, GraphicsContext>();
  private version = '';
  view: ViewState = { x: 0, y: 0, s: 2 };
  prev = new Map<number, { x: number; y: number }>();
  /** Selected group id (player's), hovered room. */
  selected = -1;
  hoverRoom = -1;
  /** Door highlighted while a group icon is dragged over it. */
  hoverDoor = -1;
  /** Rooms offered while picking the room to set up against (2026-12-06). */
  pickRooms: number[] = [];
  /** Lockdown pick (2026-12-06): doors that can be sealed pulse while the player chooses one. */
  lockPick = false;
  /** Breach charge pick: the wall section under the cursor and whether it can be blown. */
  chargePick: { cells: [number, number]; d: number; ok: boolean } | null = null;
  /** Debug overlay (D109): each soldier's behaviour and the reason. */
  why = false;
  private whyL = new Container();
  private whyPool: BitmapText[] = [];
  glow = true;
  names = true;
  /** Replays: show everything, ignoring fog of war. */
  reveal = false;
  private shotFx = new ShotLayer();
  private shotGlowL = new Container();
  /** Group colours (#rrggbb) by group id; UI only. */
  groupColour(gid: number): number {
    const c = this.b.groups[gid]?.color ?? '#ffffff';
    return parseInt(c.slice(1), 16);
  }

  constructor(
    public b: Battle,
    readonly side: Side,
  ) {}

  async init(el: HTMLElement): Promise<void> {
    this.app = new Application();
    await this.app.init({ resizeTo: el, backgroundAlpha: 0, antialias: true, resolution: Math.min(2, window.devicePixelRatio || 1), autoDensity: true });
    el.prepend(this.app.canvas);
    this.app.stage.addChild(this.world);
    const blur = new BlurFilter({ strength: 5, quality: 2 });
    this.glowL.filters = [blur];
    this.glowL.blendMode = 'add';
    this.glowL.alpha = 0.6;
    const ublur = new BlurFilter({ strength: 3, quality: 2 });
    this.unitGlowL.filters = [ublur];
    this.unitGlowL.blendMode = 'add';
    this.unitGlowL.alpha = 0.9;
    // no blur filter here: soft wide strokes are enough and much cheaper than a second filter pass
    this.shotGlowL.blendMode = 'add';
    this.shotGlowL.alpha = 0.55;
    this.shotGlowL.addChild(this.shotFx.glow);
    this.world.addChild(this.staticL, this.glowL, this.labelL, this.unitGlowL, this.unitL, this.over, this.shotGlowL, this.shotFx.core, this.shotFx.labels, this.whyL);
    this.fitHQ();
  }

  fitHQ(): void {
    const M = this.b.map;
    let x0 = 1e9;
    let y0 = 1e9;
    let x1 = -1e9;
    let y1 = -1e9;
    for (const r of M.rooms)
      for (const c of r.cells) {
        x0 = Math.min(x0, M.cx(c));
        y0 = Math.min(y0, M.cy(c));
        x1 = Math.max(x1, M.cx(c));
        y1 = Math.max(y1, M.cy(c));
      }
    const W = this.app.renderer.width / this.app.renderer.resolution;
    const H = this.app.renderer.height / this.app.renderer.resolution;
    const s = Math.max(0.6, Math.min(2, Math.min(W / ((x1 - x0 + 8) * CELL), H / ((y1 - y0 + 8) * CELL))));
    this.view.s = s;
    this.view.x = W / 2 - ((x0 + x1) / 2) * CELL * s;
    this.view.y = H / 2 - ((y0 + y1) / 2) * CELL * s;
    this.apply();
  }
  /** Centre on a point (cell units) at the battle zoom (~2× the builder, spec/03 §4.11). */
  focus(x: number, y: number, s = 2): void {
    const W = this.app.renderer.width / this.app.renderer.resolution;
    const H = this.app.renderer.height / this.app.renderer.resolution;
    this.view.s = s;
    this.view.x = W / 2 - x * CELL * s;
    this.view.y = H / 2 - y * CELL * s;
    this.apply();
  }
  apply(): void {
    this.world.position.set(this.view.x, this.view.y);
    this.world.scale.set(this.view.s);
  }
  /** Screen → cell coordinates. */
  toCell(sx: number, sy: number): { x: number; y: number } {
    return { x: (sx - this.view.x) / this.view.s / CELL, y: (sy - this.view.y) / this.view.s / CELL };
  }

  /** Swap in another battle on the same HQ (replay seeking). */
  setBattle(b: Battle): void {
    this.b = b;
    for (const l of [this.unitL, this.unitGlowL]) l.removeChildren().forEach((o) => o.destroy());
    this.unitGfx.clear();
    this.unitGlow.clear();
    this.prev.clear();
    this.shotFx.reset();
    this.version = '';
  }
  /** Call right before each simulation step, for smooth movement between ticks. */
  snapshot(): void {
    for (const u of this.b.units) this.prev.set(u.id, { x: u.x, y: u.y });
  }

  private roomVisible(r: number): 'full' | 'shape' | 'none' {
    if (this.side === 'def' || this.reveal) return 'full';
    if (this.b.discovered[r]) return 'full';
    return this.b.knownShape[r] ? 'shape' : 'none';
  }

  /** Redraws the HQ when doors, fixtures, power or discovery change. */
  private drawStatic(): void {
    const b = this.b;
    const M = b.map;
    const ver = [
      b.power ? 1 : 0,
      M.doors.map((d) => d.state.charAt(0) + (d.ajar ? 1 : 0)).join(''),
      M.fixtures.map((f) => (f.toppled ? 't' : f.destroyed ? 'd' : '.')).join(''),
      this.side === 'att' && !this.reveal ? [...b.discovered].join('') + [...b.knownShape].join('') : '',
      this.names ? 1 : 0,
      this.glow ? 1 : 0,
      M.keySide,
    ].join('|');
    if (ver === this.version) return;
    this.version = ver;
    for (const l of [this.staticL, this.glowL, this.labelL]) l.removeChildren().forEach((o) => o.destroy());
    const col = SIDE_COL.def;
    // ground
    const ground = new Graphics();
    ground.rect(-20 * CELL, -20 * CELL, (M.W + 40) * CELL, (M.H + 40) * CELL).fill({ color: 0x000000, alpha: 0.3 });
    ground.rect(MARGIN * CELL, MARGIN * CELL, (M.W - 2 * MARGIN) * CELL, (M.H - 2 * MARGIN) * CELL).fill({ color: 0x0a1a20, alpha: 0.8 });
    for (let i = 0; i <= M.W; i++) ground.moveTo(i * CELL, 0).lineTo(i * CELL, M.H * CELL);
    for (let i = 0; i <= M.H; i++) ground.moveTo(0, i * CELL).lineTo(M.W * CELL, i * CELL);
    ground.stroke({ width: 1, color: 0x3fe0b0, alpha: 0.05 });
    this.staticL.addChild(ground);
    // door cuts per block
    const cutBy = new Map<string, Set<string>>();
    const add = (id: string, k: string) => {
      let s = cutBy.get(id);
      if (!s) cutBy.set(id, (s = new Set()));
      s.add(k);
    };
    for (const d of M.doors) {
      if (d.gate && !d.hole) continue;
      const ra = M.rooms[d.a]!;
      const rb = d.b >= 0 ? M.rooms[d.b]! : null;
      d.cellsA.forEach((c, i) => {
        const x = c % M.W;
        const y = Math.floor(c / M.W);
        add(ra.id, K(x - MARGIN, y - MARGIN) + ':' + d.d);
        const c2 = d.cellsB[i]!;
        if (rb) add(rb.id, K((c2 % M.W) - MARGIN, Math.floor(c2 / M.W) - MARGIN) + ':' + ((d.d + 2) % 4));
      });
    }
    const hq = b.map.hq;
    const ctx = new GraphicsContext();
    const ghost = new GraphicsContext();
    const c = mk(pixiPath(ctx), col);
    const cg = mk(pixiPath(ghost), col, 0.28);
    const dynFx = new Set(['table', 'planter', 'turret']);
    for (const r of M.rooms) {
      const vis = this.roomVisible(r.idx);
      if (vis === 'none') continue;
      const pl = hq.placed.get(r.id)!;
      const blk = hq.byId.get(r.id)!;
      const hide = new Set<number>();
      r.fixtures.forEach((fi) => {
        const f = M.fixtures[fi]!;
        if (dynFx.has(f.k) || f.destroyed) hide.add(f.fxIdx);
      });
      const unp = !b.power;
      if (vis === 'full') {
        drawBlock(c, blk, pl.rot, {
          ox: pl.ox + MARGIN,
          oy: pl.oy + MARGIN,
          cut: shift(cutBy.get(r.id) ?? new Set()),
          skip: (x, y, d) => {
            const j = M.idx(x + dx(d), y + dy(d));
            const o = M.room[j]!;
            return o >= 0 && o > r.idx && this.roomVisible(o) === 'full';
          },
          hideFx: hide,
          unpowered: unp,
        });
        for (const fi of r.fixtures) {
          const f = M.fixtures[fi]!;
          if (!dynFx.has(f.k) || f.destroyed) continue;
          c.push(f.x * CELL, f.y * CELL, f.a, CELL / 10.5, CELL / 10.5);
          const keep = c.alpha;
          if (unp && f.k === 'turret') c.alpha *= 0.45;
          if (f.toppled) drawToppled(c);
          else FX_ART[f.k](c);
          c.alpha = keep;
          c.pop();
        }
        if (this.names && !b.isSpecial(r.idx)) {
          const t = new Text({ text: r.name, style: { fontFamily: 'Inter, sans-serif', fontSize: 10, fill: 0xd3e6e8, align: 'center' } });
          t.anchor.set(0.5, 0.5);
          t.position.set(r.cx * CELL, r.cy * CELL + 8);
          t.alpha = 0.55;
          t.resolution = 3;
          this.labelL.addChild(t);
        }
      } else {
        drawBlock(cg, { ...blk, fx: [], mods: [], _rot: [] }, pl.rot, { ox: pl.ox + MARGIN, oy: pl.oy + MARGIN, cut: shift(cutBy.get(r.id) ?? new Set()) });
      }
    }
    // doors by state (D92): locked = closed leaves, sealed = closed + bar, breached = swung open, destroyed = gap with debris
    for (const d of M.doors) {
      const visA = this.roomVisible(d.a) === 'full';
      const visB = d.b >= 0 && this.roomVisible(d.b) === 'full';
      const holeSeen = !!d.hole && (this.roomVisible(d.a) !== 'none' || (d.b >= 0 && this.roomVisible(d.b) !== 'none'));
      if (!visA && !visB && !(d.gate && this.side === 'att') && !holeSeen) continue;
      const mx = ((d.p0[0] + d.p1[0]) / 2) * CELL;
      const my = ((d.p0[1] + d.p1[1]) / 2) * CELL;
      if (d.hole) {
        // a blown wall section (breach charge): broken ends and rubble across the gap
        const ux = d.p1[0] - d.p0[0];
        const uy = d.p1[1] - d.p0[1];
        const L = Math.hypot(ux, uy) || 1;
        const nx = (-uy / L) * CELL * 0.35;
        const ny = (ux / L) * CELL * 0.35;
        for (const e of [d.p0, d.p1]) c.line(e[0] * CELL - nx, e[1] * CELL - ny, e[0] * CELL + nx, e[1] * CELL + ny, { mod: 1, w: 2 });
        for (const k of [0.15, 0.35, 0.5, 0.68, 0.85]) c.dot((d.p0[0] + ux * k) * CELL + ((k * 37) % 1 - 0.5) * 6, (d.p0[1] + uy * k) * CELL + ((k * 53) % 1 - 0.5) * 6, 1.6, { mod: 1 });
        continue;
      }
      if (d.state === 'destroyed') {
        for (const k of [-0.6, -0.2, 0.25, 0.55]) c.dot(mx + (d.p1[0] - d.p0[0]) * CELL * k * 0.5 + k * 3, my + (d.p1[1] - d.p0[1]) * CELL * k * 0.5 - k * 3, 1.3, { dim: 1 });
        continue;
      }
      const lockMark = () => {
        // closed door: white bar across the opening and a small lock block in the middle (D92)
        c.line(d.p0[0] * CELL, d.p0[1] * CELL, d.p1[0] * CELL, d.p1[1] * CELL, { mod: 1, w: d.state === 'sealed' ? 3.4 : 2.2 });
        c.rect(mx, my, 6, 6, { mod: 1, fill: d.state === 'sealed' ? 1 : 0.5, w: 1.2 });
        if (d.state === 'sealed') c.rect(mx, my, 10, 10, { mod: 1, w: 1 });
      };
      if (d.ajar) {
        // someone is in the doorway: drawn open
        if (!d.gate) drawDoor(c, { p0: d.p0, p1: d.p1, d: d.d, open: true, opt: false }, CELL, false);
        continue;
      }
      if (d.state === 'breached') {
        // lock broken: the door is shut but anyone can open it
        if (d.gate) c.line(d.p0[0] * CELL, d.p0[1] * CELL, d.p1[0] * CELL, d.p1[1] * CELL, { mod: 1, w: 1.2, dash: [3, 3] });
        else drawDoor(c, { p0: d.p0, p1: d.p1, d: d.d, open: false, opt: false }, CELL, false);
        continue;
      }
      lockMark();
    }
    this.staticL.addChild(new Graphics(ghost), new Graphics(ctx));
    if (this.glow) this.glowL.addChild(new Graphics(ctx));
    // special rooms (2026-12-06): outline, faint tint and an icon + name, for both sides from the start
    const sp = new Graphics();
    for (const r of M.rooms) {
      if (!b.isSpecial(r.idx) || this.roomVisible(r.idx) === 'none') continue;
      const own = new Set(r.cells);
      for (const cc of r.cells) sp.rect((cc % M.W) * CELL, Math.floor(cc / M.W) * CELL, CELL, CELL);
      sp.fill({ color: SPECIAL_COL, alpha: 0.05 });
      for (const cc of r.cells)
        for (let d = 0; d < 4; d++) {
          const j = M.step(cc, d);
          if ((j >= 0 && own.has(j)) || M.edge[cc * 4 + d] !== 1) continue; // gaps at doors and blown holes
          const [x0, y0, x1, y1] = edgeSeg(M.W, cc, d);
          sp.moveTo(x0 * CELL, y0 * CELL).lineTo(x1 * CELL, y1 * CELL);
        }
      sp.stroke({ width: 2, color: SPECIAL_COL, alpha: 0.85 });
      const key = r.t === 'core' ? 'core' : r.fn;
      const t = new Text({ text: `${SPECIAL_ICON[key] ?? '◆'} ${r.name}`, style: { fontFamily: 'Inter, sans-serif', fontSize: 11, fontWeight: '600', fill: SPECIAL_COL, align: 'center', stroke: { color: 0x000000, width: 3 } } });
      t.anchor.set(0.5, 0.5);
      t.position.set(r.cx * CELL, r.cy * CELL + 8);
      t.resolution = 3;
      this.labelL.addChild(t);
    }
    this.staticL.addChild(sp);
    if (this.glow) this.glowL.addChild(new Graphics(sp.context));
    function shift(s: Set<string>): Set<string> {
      const out = new Set<string>();
      for (const k of s) {
        const [xy, d] = k.split(':') as [string, string];
        const [x, y] = xy.split(',').map(Number) as [number, number];
        out.add(K(x + MARGIN, y + MARGIN) + ':' + d);
      }
      return out;
    }
  }

  private soldierCtx(u: Unit): GraphicsContext {
    const hand = u.weapons[u.wi]?.hand ?? 'R';
    const key = `${u.side}|${u.typeId}|${hand}`;
    let ctx = this.ctxCache.get(key);
    if (!ctx) {
      ctx = new GraphicsContext();
      const sc = UNIT_SCALE;
      const c = mk(pixiPath(ctx), SIDE_COL[u.side], 1, 1 / Math.max(0.6, sc * 2));
      c.push(0, 0, 0, sc, sc);
      drawSoldier(c, u.lo, hand, true);
      c.pop();
      this.ctxCache.set(key, ctx);
    }
    return ctx;
  }
  /** Placed cameras (hidden ones drawn faint, only their owner sees them) and the anti-warp device (2026-12-06). */
  private objectCtx(u: Unit): GraphicsContext {
    const key = `${u.kind}|${u.side}|${u.hidden ? 1 : 0}`;
    let ctx = this.ctxCache.get(key);
    if (!ctx) {
      ctx = new GraphicsContext();
      const col = SIDE_COL[u.side];
      const g = new Graphics(ctx);
      if (u.kind === 'camera') {
        const a = u.hidden ? 0.45 : 1;
        g.roundRect(-5, -4, 10, 8, 2).fill({ color: 0x0b1418, alpha: a }).stroke({ width: 1.4, color: col, alpha: a });
        g.circle(0, 0, 2.2).fill({ color: col, alpha: a });
        if (u.hidden) g.circle(0, 0, 7).stroke({ width: 1, color: col, alpha: 0.4 });
      } else {
        g.poly([0, -9, 9, 0, 0, 9, -9, 0]).fill({ color: 0x0b1418 }).stroke({ width: 1.8, color: col });
        g.circle(0, 0, 3.5).fill({ color: 0xffffff });
        g.circle(0, 0, 12).stroke({ width: 1, color: col, alpha: 0.5 });
      }
      this.ctxCache.set(key, ctx);
    }
    return ctx;
  }
  private turretCtx(u: Unit): GraphicsContext {
    const key = `turret|${this.b.power ? 1 : 0}|${u.side}`;
    let ctx = this.ctxCache.get(key);
    if (!ctx) {
      ctx = new GraphicsContext();
      const c = mk(pixiPath(ctx), SIDE_COL[u.side], this.b.power ? 1 : 0.45);
      c.push(0, 0, 0, CELL / 10.5, CELL / 10.5);
      FX_ART.turret(c);
      c.pop();
      this.ctxCache.set(key, ctx);
    }
    void u;
    return ctx;
  }

  /** Draw one frame. `alpha` = fraction of the way to the next tick (0–1). */
  render(alpha: number, t: number): void {
    const b = this.b;
    const M = b.map;
    this.drawStatic();
    const enemy = this.side === 'att' ? 'def' : 'att';
    // units
    const live = new Set<number>();
    for (const u of b.units) {
      const show = u.alive && !u.retreated && (this.reveal || u.side === this.side || b.seen[this.side].has(u.id));
      let g = this.unitGfx.get(u.id);
      let gl = this.unitGlow.get(u.id);
      if (!show) {
        if (g) g.visible = false;
        if (gl) gl.visible = false;
        continue;
      }
      live.add(u.id);
      const ctx = u.kind === 'turret' ? this.turretCtx(u) : u.kind === 'soldier' ? this.soldierCtx(u) : this.objectCtx(u);
      if (!g) {
        g = new Graphics(ctx);
        this.unitGfx.set(u.id, g);
        this.unitL.addChild(g);
      } else if (g.context !== ctx) g.context = ctx;
      if (!gl) {
        gl = new Graphics(ctx);
        this.unitGlow.set(u.id, gl);
        this.unitGlowL.addChild(gl);
      } else if (gl.context !== ctx) gl.context = ctx;
      g.visible = gl.visible = true;
      const p = this.prev.get(u.id) ?? u;
      const x = p.x + (u.x - p.x) * alpha;
      const y = p.y + (u.y - p.y) * alpha;
      g.position.set(x * CELL, y * CELL);
      g.rotation = u.kind === 'camera' || u.kind === 'device' ? 0 : u.face + Math.PI / 2;
      if (u.kind === 'device') g.scale.set(1 + 0.08 * Math.sin(t * 4));
      g.alpha = u.stun > 0 ? 0.5 + 0.3 * Math.sin(t * 20) : 1;
      gl.position.copyFrom(g.position);
      gl.rotation = g.rotation;
      gl.alpha = g.alpha;
    }
    this.unitGlowL.visible = this.glow;
    // overlays: health, selection, channels, order lines
    const o = this.over;
    o.clear();
    // alarms and room hover
    for (const a of b.alarms) {
      const r = M.rooms[a.room]!;
      for (const c of r.cells) o.rect((c % M.W) * CELL, Math.floor(c / M.W) * CELL, CELL, CELL);
      o.fill({ color: MOD_COLOUR, alpha: 0.08 * (1 - (b.t - a.t) / 4) * (Math.sin(t * 10) > 0 ? 1 : 0.4) });
    }
    if (this.hoverRoom >= 0 && this.roomVisible(this.hoverRoom) !== 'none') {
      for (const c of M.rooms[this.hoverRoom]!.cells) o.rect((c % M.W) * CELL, Math.floor(c / M.W) * CELL, CELL, CELL);
      o.fill({ color: MOD_COLOUR, alpha: 0.05 });
    }
    for (const r of this.pickRooms) {
      const room = M.rooms[r];
      if (!room) continue;
      const pulse = 0.5 + 0.5 * Math.sin(t * 6);
      for (const c of room.cells) o.rect((c % M.W) * CELL, Math.floor(c / M.W) * CELL, CELL, CELL);
      o.fill({ color: 0xffd166, alpha: 0.06 + 0.06 * pulse });
    }
    // locks the attackers took over (Reprogram defences): an attacker-coloured mark on each closed door
    if (M.keySide === 'att')
      for (const d of M.doors) {
        if (d.state !== 'locked' && d.state !== 'sealed') continue;
        if (this.side === 'att' && !d.gate && !b.discovered[d.a] && !(d.b >= 0 && b.discovered[d.b])) continue;
        o.circle(((d.p0[0] + d.p1[0]) / 2) * CELL, ((d.p0[1] + d.p1[1]) / 2) * CELL, 4).fill({ color: SIDE_COL.att, alpha: 0.9 });
      }
    // own set-ups: a bracket on each watched door in the group's colour
    for (const g of b.groups) {
      if (g.side !== this.side || !g.setup || g.order?.kind !== 'setup' || !b.members(g).length) continue;
      const gc = this.groupColour(g.id);
      for (const di of g.setup.doors) {
        const D = M.doors[di];
        if (!D) continue;
        const mx = ((D.p0[0] + D.p1[0]) / 2) * CELL;
        const my = ((D.p0[1] + D.p1[1]) / 2) * CELL;
        const room = M.rooms[g.setup.room]!;
        const a = Math.atan2(room.cy * CELL - my, room.cx * CELL - mx);
        o.moveTo(mx + Math.cos(a - 1.2) * CELL * 0.9, my + Math.sin(a - 1.2) * CELL * 0.9)
          .arc(mx, my, CELL * 0.9, a - 1.2, a + 1.2)
          .stroke({ width: 2, color: gc, alpha: 0.75 });
      }
    }
    if (this.hoverDoor >= 0) {
      const D = M.doors[this.hoverDoor];
      if (D) {
        const pulse = 0.5 + 0.5 * Math.sin(t * 8);
        o.moveTo(D.p0[0] * CELL, D.p0[1] * CELL).lineTo(D.p1[0] * CELL, D.p1[1] * CELL).stroke({ width: 7, color: 0xffd166, alpha: 0.35 + 0.35 * pulse });
        o.circle(((D.p0[0] + D.p1[0]) / 2) * CELL, ((D.p0[1] + D.p1[1]) / 2) * CELL, CELL * 0.9).stroke({ width: 1.5, color: 0xffd166, alpha: 0.8 });
      }
    }
    // lockdown (2026-12-06): sealed doors in the defenders' colour with a countdown ring
    for (const D of M.doors) {
      if (!((D.lockT ?? 0) > 0)) continue;
      if (this.side === 'att' && !this.reveal && !D.gate && !b.discovered[D.a] && !(D.b >= 0 && b.discovered[D.b])) continue;
      const mx = ((D.p0[0] + D.p1[0]) / 2) * CELL;
      const my = ((D.p0[1] + D.p1[1]) / 2) * CELL;
      o.moveTo(D.p0[0] * CELL, D.p0[1] * CELL).lineTo(D.p1[0] * CELL, D.p1[1] * CELL).stroke({ width: 5, color: SIDE_COL.def, alpha: 0.9 });
      const f = (D.lockT ?? 0) / LOCKDOWN_TIME;
      o.moveTo(mx, my - CELL * 0.85).arc(mx, my, CELL * 0.85, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f).stroke({ width: 2, color: SIDE_COL.def, alpha: 0.85 });
    }
    if (this.lockPick) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 6);
      for (const D of M.doors) {
        if (D.hole || D.state === 'destroyed' || (D.lockT ?? 0) > 0) continue;
        o.circle(((D.p0[0] + D.p1[0]) / 2) * CELL, ((D.p0[1] + D.p1[1]) / 2) * CELL, CELL * 0.55).stroke({ width: 1.5, color: SIDE_COL.def, alpha: 0.35 + 0.4 * pulse });
      }
    }
    if (this.chargePick) {
      const cp = this.chargePick;
      const col = cp.ok ? 0xffd166 : 0xff4d4d;
      const pulse = 0.5 + 0.5 * Math.sin(t * 8);
      for (const cc of cp.cells) {
        const [x0, y0, x1, y1] = edgeSeg(M.W, cc, cp.d);
        o.moveTo(x0 * CELL, y0 * CELL).lineTo(x1 * CELL, y1 * CELL);
      }
      o.stroke({ width: 7, color: col, alpha: 0.4 + 0.4 * pulse });
    }
    // engineers scanning (2026-12-06): a sweeping ring; the enemy sees them while they scan
    for (const u of b.units) {
      if (u.channel?.action !== 'scan' || !u.alive) continue;
      if (!(this.reveal || u.side === this.side || b.seen[this.side].has(u.id))) continue;
      const k = (t * 0.8) % 1;
      o.circle(u.x * CELL, u.y * CELL, CELL * (0.6 + 2.4 * k)).stroke({ width: 1.5, color: SIDE_COL[u.side], alpha: 0.7 * (1 - k) });
    }
    // capture ring in the command room
    if (b.capture > 0 && (this.side === 'def' || b.discovered[M.coreRoom])) {
      const r = M.rooms[M.coreRoom]!;
      o.circle(r.cx * CELL, r.cy * CELL, CELL * 1.6).stroke({ width: 3, color: SIDE_COL.att, alpha: 0.25 });
      o.moveTo(r.cx * CELL, r.cy * CELL - CELL * 1.6).arc(r.cx * CELL, r.cy * CELL, CELL * 1.6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * b.capture).stroke({ width: 3, color: SIDE_COL.att, alpha: 0.9 });
    }
    // breach progress on doors
    for (const d of M.doors) {
      if (d.breach <= 0 || d.breach >= 1 || d.state === 'breached' || d.state === 'destroyed') continue;
      if (!(this.side === 'att' || this.roomVisible(d.a) === 'full')) continue;
      const mx = ((d.p0[0] + d.p1[0]) / 2) * CELL;
      const my = ((d.p0[1] + d.p1[1]) / 2) * CELL;
      o.circle(mx, my, CELL * 0.8).stroke({ width: 3, color: MOD_COLOUR, alpha: 0.2 });
      o.moveTo(mx, my - CELL * 0.8).arc(mx, my, CELL * 0.8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * d.breach).stroke({ width: 3, color: MOD_COLOUR, alpha: 0.95 });
      for (let k = 0; k < 3; k++) {
        const a = t * 9 + k * 2.1;
        o.moveTo(mx, my).lineTo(mx + Math.cos(a) * 7, my + Math.sin(a) * 7).stroke({ width: 1.2, color: 0xffe08a, alpha: 0.8 });
      }
    }
    // comms blips and last known positions of enemy groups
    for (const [r, n] of b.blips[this.side]) {
      const room = M.rooms[r]!;
      const pulse = 0.5 + 0.5 * Math.sin(t * 4 + r);
      o.circle(room.cx * CELL, room.cy * CELL, CELL * (0.8 + 0.3 * pulse)).stroke({ width: 1.2, color: SIDE_COL[enemy], alpha: 0.5 });
      for (let i = 0; i < Math.min(n, 6); i++) o.circle(room.cx * CELL + (i - Math.min(n, 6) / 2 + 0.5) * 6, room.cy * CELL - CELL * 1.2, 1.8).fill({ color: SIDE_COL[enemy], alpha: 0.7 });
    }
    for (const [, p] of b.lastKnown[this.side]) {
      if (b.t - p.t < 0.3) continue;
      const a = Math.max(0, 1 - (b.t - p.t) / 15);
      o.circle(p.x * CELL, p.y * CELL, CELL * 1.2).stroke({ width: 1.2, color: SIDE_COL[enemy], alpha: 0.6 * a });
      o.moveTo(p.x * CELL - 5, p.y * CELL - 5).lineTo(p.x * CELL + 5, p.y * CELL + 5).moveTo(p.x * CELL + 5, p.y * CELL - 5).lineTo(p.x * CELL - 5, p.y * CELL + 5).stroke({ width: 1.2, color: SIDE_COL[enemy], alpha: 0.6 * a });
    }
    for (const u of b.units) {
      if (!live.has(u.id)) continue;
      const g = this.unitGfx.get(u.id)!;
      const x = g.position.x;
      const y = g.position.y;
      const own = u.side === this.side && u.group >= 0;
      const sel = own && u.group === this.selected;
      if (own) {
        const gc = this.groupColour(u.group);
        o.circle(x, y, RING).stroke({ width: sel ? 2 : 1.2, color: gc, alpha: 0.85 });
      }
      // health (and shield)
      const w = CELL * 0.6;
      const frac = u.hp / u.maxHp;
      if (frac < 0.999 || sel) {
        o.rect(x - w / 2, y + RING + 2, w, 2.4).fill({ color: 0x000000, alpha: 0.6 });
        o.rect(x - w / 2, y + RING + 2, w * frac, 2.4).fill({ color: frac > 0.5 ? SIDE_COL[u.side] : frac > 0.25 ? 0xffd37a : 0xff4d4d, alpha: 0.95 });
      }
      if (u.shield > 0) o.rect(x - w / 2, y + RING - 1, (w * u.shield) / 40, 1.6).fill({ color: 0x7fd0ff, alpha: 0.9 });
      if (u.channel && u.channel.kind !== 'heal') {
        const f = Math.min(1, u.channel.prog / u.channel.need);
        o.moveTo(x, y - CELL * 0.75).arc(x, y, CELL * 0.75, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f).stroke({ width: 2, color: MOD_COLOUR, alpha: 0.9 });
      }
      if (u.channel?.kind === 'heal') {
        o.moveTo(x - 3, y - CELL * 0.75).lineTo(x + 3, y - CELL * 0.75).moveTo(x, y - CELL * 0.75 - 3).lineTo(x, y - CELL * 0.75 + 3).stroke({ width: 1.4, color: MOD_COLOUR, alpha: 0.9 });
      }
      if (u.burnT > 0) o.circle(x, y, CELL * 0.4).stroke({ width: 1, color: 0xffb36b, alpha: 0.5 + 0.4 * Math.sin(t * 15) });
    }
    // every own group's order line(s), in the group colour
    for (const g of b.groups) {
      if (g.side !== this.side || !b.members(g).length) continue;
      const gc = this.groupColour(g.id);
      const c0 = b.groupCentre(g);
      const lines: { x: number; y: number }[] = [];
      const targetOf = (ord: { kind: string; room?: number; group?: number } | null, fallbackRoom: number) => {
        if (!ord) return null;
        if (ord.group !== undefined && ord.group >= 0) {
          const tg = b.groups[ord.group];
          if (tg) {
            if (tg.side === this.side) return b.groupCentre(tg);
            const lk = b.lastKnown[this.side].get(tg.id);
            if (lk) return lk;
          }
          return null;
        }
        if (ord.kind === 'stop' || ord.kind === 'hold' && ord.room === undefined) return null;
        const r = ord.room ?? fallbackRoom;
        const room = M.rooms[r];
        return room ? { x: room.cx, y: room.cy } : null;
      };
      const first = targetOf(g.pending?.order ?? g.order, g.room);
      if (first && Math.hypot(first.x - c0.x, first.y - c0.y) > 1.5) lines.push(first);
      for (const q of g.queue) {
        const p = targetOf(q, -1);
        if (p) lines.push(p);
      }
      let px = c0.x;
      let py = c0.y;
      lines.forEach((p, i) => {
        o.moveTo(px * CELL, py * CELL).lineTo(p.x * CELL, p.y * CELL).stroke({ width: i ? 1 : 1.6, color: gc, alpha: i ? 0.35 : 0.6 });
        o.circle(p.x * CELL, p.y * CELL, 4).stroke({ width: 1.2, color: gc, alpha: i ? 0.35 : 0.8 });
        px = p.x;
        py = p.y;
      });
    }
    // shots, impacts and damage labels (v1.7), on the same smooth clock as the units (one tick behind the sim)
    const vt = b.t - TICK * (1 - alpha);
    this.shotFx.ingest(b.shots);
    this.shotFx.draw(vt, this.view.s);
    this.shotGlowL.visible = this.glow;
    this.shotFx.drawLabels(
      b.hits,
      vt,
      this.view.s,
      (h) => {
        const tu = b.units[h.target];
        return !!tu && (this.reveal || tu.side === this.side || b.seen[this.side].has(tu.id) || !tu.alive);
      },
      (h) => {
        const own = !!b.groups[h.group] && h.side === this.side;
        return { col: own ? this.groupColour(h.group) : SIDE_COL[h.side], own };
      },
    );
    // debug overlay (D109): what each soldier is doing and why; only the selected group's when one is selected
    let wk = 0;
    if (this.why) {
      const sc = (1 / Math.max(0.7, Math.min(2.2, this.view.s))) * 1.05;
      for (const u of b.units) {
        if (u.kind !== 'soldier' || !u.why || !this.unitGfx.get(u.id)?.visible) continue;
        if (!(u.side === this.side || this.reveal)) continue;
        if (this.selected >= 0 && u.group !== this.selected) continue;
        let tx = this.whyPool[wk];
        if (!tx) {
          tx = new BitmapText({ text: '', style: { fontFamily: 'Inter, Arial, sans-serif', fontSize: 18, fill: 0xffffff, stroke: { color: 0x000000, width: 4 } } });
          tx.anchor.set(0.5, 0);
          this.whyPool.push(tx);
          this.whyL.addChild(tx);
        }
        if (tx.text !== u.why) tx.text = u.why;
        tx.tint = u.side === this.side && u.group >= 0 ? this.groupColour(u.group) : SIDE_COL[u.side];
        const g = this.unitGfx.get(u.id)!;
        tx.position.set(g.position.x, g.position.y + RING + 5);
        tx.scale.set(sc * 0.5);
        tx.visible = true;
        wk++;
      }
    }
    for (; wk < this.whyPool.length; wk++) this.whyPool[wk]!.visible = false;
  }
}
