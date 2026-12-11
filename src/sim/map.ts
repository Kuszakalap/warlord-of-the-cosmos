/**
 * Battle map built from an HQ layout (`spec/05` §4.4, §4.9): a cell grid with walls on cell edges,
 * doors, entry gates, rooms, fixtures with cover (§4.3 C), line of sight and pathfinding.
 * Pure logic, no rendering.
 */
import { DX, DY, K, RULES, blockOf, doors as hqDoors, fn, rotData, FX_META, type FxKey, type HQState, type ModKey, type StructType } from '@/data/hq';

/** Cells of open ground around the HQ plot, where attackers stage. */
export const MARGIN = 6;

export type CoverLevel = 0 | 1 | 2;
export interface Room {
  idx: number;
  /** HQ block id. */
  id: string;
  fn: string;
  t: StructType;
  name: string;
  cells: number[];
  /** Mean cell position (cell units, centre = +0.5). */
  cx: number;
  cy: number;
  mods: ModKey[];
  doors: number[];
  nbrs: number[];
  fixtures: number[];
  /** Entries only: outside cells right in front of the gate. */
  gateOut: number[];
  /** Entries only: index of the gate door. */
  gate: number;
}
/**
 * Door states (D92): every door starts **locked**. Defenders pass locked doors; attackers must breach them.
 * Breaching with a breaching tool **destroys** the door (a permanent opening); otherwise its lock is broken
 * (**breached**): it still swings shut, anyone may pass, and the defender can relock it from the security
 * office. **Sealed** = lockdown (blast doors): nobody passes. Doors close behind units (v1.4): sight passes a
 * door only while it is destroyed or someone stands in the doorway (`ajar`).
 */
export type DoorState = 'locked' | 'sealed' | 'breached' | 'destroyed';
/** Free passage for everyone (no breaching needed). */
export const doorOpen = (s: DoorState): boolean => s === 'breached' || s === 'destroyed';
export interface BDoor {
  idx: number;
  a: number;
  /** Room on the other side; -1 for an entry gate (outside). */
  b: number;
  gate: boolean;
  /** Cells on side a and side b touching the opening. */
  cellsA: number[];
  cellsB: number[];
  /** Opening end points (cell units) and direction from a. */
  p0: [number, number];
  p1: [number, number];
  d: number;
  state: DoorState;
  /** Breach progress 0–1 while being forced. */
  breach: number;
  /** Unit currently breaching it, or -1. */
  breaker: number;
  /** Held open this tick by someone in the doorway (sight passes). */
  ajar: boolean;
  /** A doorless opening blown by a breach charge (2026-12-06): always open. */
  hole?: boolean;
  /** Seconds left of a defender lockdown (2026-12-06): sealed and can't be breached meanwhile. */
  lockT?: number;
}
export interface BFixture {
  idx: number;
  k: FxKey;
  room: number;
  /** Index within the block's fixture list (for the renderer). */
  fxIdx: number;
  x: number;
  y: number;
  a: number;
  cell: number;
  cover: CoverLevel;
  /** Flipped tables / toppled planters. */
  toppled: boolean;
  destroyed: boolean;
}

export class BattleMap {
  readonly W: number;
  readonly H: number;
  /** Room index per cell, -1 = outside. */
  readonly room: Int16Array;
  /** Edge state per cell and direction (0 up, 1 right, 2 down, 3 left): 0 open, 1 wall, ≥2 door index + 2. */
  readonly edge: Int16Array;
  readonly cover: Uint8Array;
  readonly blocked: Uint8Array;
  readonly sightBlk: Uint8Array;
  /** Outside cells reachable from the map edge (not courtyards). */
  readonly exterior: Uint8Array;
  readonly rooms: Room[] = [];
  readonly doors: BDoor[] = [];
  readonly fixtures: BFixture[] = [];
  readonly coreRoom: number;
  /** Rooms attackers can enter from outside: entries, plus rooms with a breach-charge hole in an outer wall. */
  entryRooms: number[];
  /** Room-graph distance (doors) from each room to the command room. */
  coreDist: number[];

  constructor(readonly hq: HQState) {
    const M = MARGIN;
    this.W = RULES.PLOT.w + 2 * M;
    this.H = RULES.PLOT.h + 2 * M;
    const N = this.W * this.H;
    this.room = new Int16Array(N).fill(-1);
    this.edge = new Int16Array(N * 4);
    this.cover = new Uint8Array(N);
    this.blocked = new Uint8Array(N);
    this.sightBlk = new Uint8Array(N);
    this.exterior = new Uint8Array(N);
    const byId = new Map<string, number>();
    for (const [id, pl] of hq.placed) {
      const b = blockOf(hq, id);
      const F = fn(b.fn);
      const R = rotData(b, pl.rot);
      const r: Room = { idx: this.rooms.length, id, fn: b.fn, t: F.t, name: F.n, cells: [], cx: 0, cy: 0, mods: b.mods, doors: [], nbrs: [], fixtures: [], gateOut: [], gate: -1 };
      for (const [x, y] of R.cells) {
        const i = this.idx(x + pl.ox + M, y + pl.oy + M);
        this.room[i] = r.idx;
        r.cells.push(i);
      }
      r.cx = r.cells.reduce((s, i) => s + (i % this.W) + 0.5, 0) / r.cells.length;
      r.cy = r.cells.reduce((s, i) => s + Math.floor(i / this.W) + 0.5, 0) / r.cells.length;
      byId.set(id, r.idx);
      this.rooms.push(r);
    }
    // walls between different regions
    for (let i = 0; i < N; i++)
      for (let d = 0; d < 4; d++) {
        const j = this.step(i, d);
        this.edge[i * 4 + d] = j < 0 ? 1 : this.room[j] === this.room[i] ? 0 : 1;
      }
    // gates: doors to the outside (locked like every door, D92)
    for (const [id, pl] of hq.placed) {
      const b = blockOf(hq, id);
      const r = this.rooms[byId.get(id)!]!;
      const gate = rotData(b, pl.rot).gate;
      if (!gate.length) continue;
      const gd: BDoor = { idx: this.doors.length, a: r.idx, b: -1, gate: true, cellsA: [], cellsB: [], p0: [0, 0], p1: [0, 0], d: gate[0]!.d, state: 'locked', breach: 0, breaker: -1, ajar: false };
      const pts: [number, number][] = [];
      for (const e of gate) {
        const i = this.idx(e.x + pl.ox + M, e.y + pl.oy + M);
        const j = this.step(i, e.d);
        if (j < 0) continue;
        this.edge[i * 4 + e.d] = gd.idx + 2;
        this.edge[j * 4 + ((e.d + 2) % 4)] = gd.idx + 2;
        r.gateOut.push(j);
        gd.cellsA.push(i);
        gd.cellsB.push(j);
        const x = e.x + pl.ox + M;
        const y = e.y + pl.oy + M;
        const seg: [number, number][][] = [
          [[x, y], [x + 1, y]],
          [[x + 1, y], [x + 1, y + 1]],
          [[x, y + 1], [x + 1, y + 1]],
          [[x, y], [x, y + 1]],
        ];
        pts.push(...seg[e.d]!);
      }
      pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
      gd.p0 = pts[0]!;
      gd.p1 = pts[pts.length - 1]!;
      this.doors.push(gd);
      r.gate = gd.idx;
    }
    // doors (builder-closed optional doors stay walls, D24)
    for (const d of hqDoors(hq)) {
      if (!d.open) continue;
      const a = byId.get(d.a)!;
      const b = byId.get(d.b)!;
      const bd: BDoor = { idx: this.doors.length, a, b, gate: false, cellsA: [], cellsB: [], p0: [d.p0[0] + M, d.p0[1] + M], p1: [d.p1[0] + M, d.p1[1] + M], d: d.d, state: 'locked', breach: 0, breaker: -1, ajar: false };
      for (const e of d.edges) {
        const i = this.idx(e.x + M, e.y + M);
        const j = this.step(i, e.d);
        this.edge[i * 4 + e.d] = bd.idx + 2;
        this.edge[j * 4 + ((e.d + 2) % 4)] = bd.idx + 2;
        bd.cellsA.push(i);
        bd.cellsB.push(j);
      }
      this.doors.push(bd);
      this.rooms[a]!.doors.push(bd.idx);
      this.rooms[b]!.doors.push(bd.idx);
      this.rooms[a]!.nbrs.push(b);
      this.rooms[b]!.nbrs.push(a);
    }
    // fixtures
    const protectedCells = new Set<number>();
    for (const d of this.doors) for (const c of [...d.cellsA, ...d.cellsB]) protectedCells.add(c);
    for (const r of this.rooms) for (const g of r.gateOut) for (let d = 0; d < 4; d++) {
      const j = this.step(g, d);
      if (j >= 0 && this.room[j] === r.idx) protectedCells.add(j);
    }
    for (const [id, pl] of hq.placed) {
      const b = blockOf(hq, id);
      const r = this.rooms[byId.get(id)!]!;
      rotData(b, pl.rot).fx.forEach((f, fxIdx) => {
        const x = f.x + pl.ox + M;
        const y = f.y + pl.oy + M;
        const cell = this.idx(Math.floor(x), Math.floor(y));
        const meta = FX_META[f.k] as { cover?: 'hard' | 'soft'; sight?: boolean };
        const cover: CoverLevel = meta.cover === 'hard' ? 2 : meta.cover === 'soft' ? 1 : 0;
        const bf: BFixture = { idx: this.fixtures.length, k: f.k, room: r.idx, fxIdx, x, y, a: f.a, cell, cover, toppled: false, destroyed: false };
        this.fixtures.push(bf);
        r.fixtures.push(bf.idx);
        if (cover > this.cover[cell]!) this.cover[cell] = cover;
        if (meta.sight) this.sightBlk[cell] = 1;
        if (cover === 2 && !protectedCells.has(cell)) this.blocked[cell] = 1;
      });
    }
    // connectivity repair: every free cell of a room must be reachable from its doors/gates
    for (const r of this.rooms) this.repairRoom(r);
    this.coreRoom = this.rooms.find((r) => r.t === 'core')?.idx ?? 0;
    this.entryRooms = this.rooms.filter((r) => r.t === 'entry').map((r) => r.idx);
    this.coreDist = this.roomDist([this.coreRoom]);
    // exterior: outside cells connected to the map border
    const q: number[] = [];
    for (let x = 0; x < this.W; x++)
      for (const y of [0, this.H - 1]) {
        const i = this.idx(x, y);
        if (!this.exterior[i]) {
          this.exterior[i] = 1;
          q.push(i);
        }
      }
    for (let y = 0; y < this.H; y++)
      for (const x of [0, this.W - 1]) {
        const i = this.idx(x, y);
        if (!this.exterior[i]) {
          this.exterior[i] = 1;
          q.push(i);
        }
      }
    while (q.length) {
      const i = q.pop()!;
      for (let d = 0; d < 4; d++) {
        const j = this.step(i, d);
        if (j >= 0 && !this.exterior[j] && this.room[j] === -1) {
          this.exterior[j] = 1;
          q.push(j);
        }
      }
    }
  }

  idx(x: number, y: number): number {
    return y * this.W + x;
  }
  cx(i: number): number {
    return (i % this.W) + 0.5;
  }
  cy(i: number): number {
    return Math.floor(i / this.W) + 0.5;
  }
  cellAt(x: number, y: number): number {
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    if (cx < 0 || cy < 0 || cx >= this.W || cy >= this.H) return -1;
    return cy * this.W + cx;
  }
  /** Neighbour in an orthogonal direction, or -1 off the map. */
  step(i: number, d: number): number {
    const x = (i % this.W) + DX[d as 0]!;
    const y = Math.floor(i / this.W) + DY[d as 0]!;
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return -1;
    return y * this.W + x;
  }
  /** Whether sight crosses edge (i, d): no wall, or a destroyed door, or a door held open by someone in it. */
  passEdge(i: number, d: number): boolean {
    const e = this.edge[i * 4 + d]!;
    if (e === 0) return true;
    if (e === 1) return false;
    const D = this.doors[e - 2]!;
    return D.state === 'destroyed' || D.ajar;
  }
  /**
   * Movement across edge (i, d) for a side: 0 = free, >0 = extra cost (attackers breaching a door), -1 = blocked.
   * Defenders pass locked doors (D92); nobody passes sealed ones; attackers must breach closed doors first (D105).
   */
  moveCost(i: number, d: number, side: 'att' | 'def' | null): number {
    const e = this.edge[i * 4 + d]!;
    if (e === 0) return 0;
    if (e === 1) return -1;
    const s = this.doors[e - 2]!.state;
    if (doorOpen(s)) return 0;
    // the side the locks answer to walks through locked doors (defenders, or attackers after Reprogram)
    if (side === this.keySide) return s === 'locked' ? 0.3 : -1;
    // defenders locked out by a reprogrammed HQ force doors on their own, faster than attackers (2026-12-06)
    if (side === 'def') return s === 'locked' ? 3 : -1;
    // attackers never path through a closed door: they breach only when ordered to (D105)
    return -1;
  }
  /**
   * A door-sized (2-cell) wall section at cell i, side d, that a breach charge could open, or null (2026-12-06).
   * Never next to an existing opening, never in a Reinforced room's walls, outer walls only facing open ground.
   */
  wallAt(i: number, d: number): { cells: [number, number]; d: number } | null {
    if (i < 0 || d < 0 || d > 3) return null;
    const j = this.step(i, d);
    if (j < 0 || this.edge[i * 4 + d] !== 1) return null;
    const ra = this.room[i]!;
    const rb = this.room[j]!;
    if (ra < 0 && rb < 0) return null;
    // work from the inside cell
    if (ra < 0) return this.wallAt(j, (d + 2) % 4);
    if (rb === ra) return null;
    if (rb < 0 && !this.exterior[j]) return null;
    if (this.rooms[ra]!.mods.includes('reinforced') || (rb >= 0 && this.rooms[rb]!.mods.includes('reinforced'))) return null;
    // the command room can never be breached through a wall (2026-12-11)
    if (ra === this.coreRoom || rb === this.coreRoom) return null;
    const along = d === 0 || d === 2 ? [1, -1] : [this.W, -this.W];
    for (const s of along) {
      const k = i + s;
      const k2 = this.step(k, d);
      if (k < 0 || k2 < 0 || this.room[k] !== ra || this.room[k2] !== rb || this.edge[k * 4 + d] !== 1) continue;
      if (rb < 0 && !this.exterior[k2]) continue;
      return { cells: s > 0 ? [i, k] : [k, i], d };
    }
    return null;
  }
  /** Blows the wall section open: a permanent doorless opening (breach charge, 2026-12-06). Returns the new door's index. */
  blastWall(i: number, d: number): number {
    const w = this.wallAt(i, d);
    if (!w) return -1;
    const [c0, c1] = w.cells;
    const a = this.room[c0]!;
    const o0 = this.step(c0, w.d);
    const o1 = this.step(c1, w.d);
    const b = this.room[o0]!;
    const x0 = c0 % this.W;
    const y0 = Math.floor(c0 / this.W);
    const x1 = c1 % this.W;
    const y1 = Math.floor(c1 / this.W);
    // the opening's end points on the shared edge
    const edgePts = (x: number, y: number): [number, number][] =>
      [
        [[x, y], [x + 1, y]],
        [[x + 1, y], [x + 1, y + 1]],
        [[x, y + 1], [x + 1, y + 1]],
        [[x, y], [x, y + 1]],
      ][w.d] as [number, number][];
    const pts = [...edgePts(x0, y0), ...edgePts(x1, y1)].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const door: BDoor = { idx: this.doors.length, a, b, gate: b < 0, cellsA: [c0, c1], cellsB: [o0, o1], p0: pts[0]!, p1: pts[pts.length - 1]!, d: w.d, state: 'destroyed', breach: 0, breaker: -1, ajar: false, hole: true };
    for (const [p, q] of [
      [c0, o0],
      [c1, o1],
    ] as const) {
      this.edge[p * 4 + w.d] = door.idx + 2;
      this.edge[q * 4 + ((w.d + 2) % 4)] = door.idx + 2;
      this.blocked[p] = 0;
      this.blocked[q] = 0;
    }
    this.doors.push(door);
    const ra = this.rooms[a]!;
    if (b >= 0) {
      const rb = this.rooms[b]!;
      ra.doors.push(door.idx);
      rb.doors.push(door.idx);
      if (!ra.nbrs.includes(b)) ra.nbrs.push(b);
      if (!rb.nbrs.includes(a)) rb.nbrs.push(a);
      this.coreDist = this.roomDist([this.coreRoom]);
    } else {
      // a new way in from outside
      ra.gateOut.push(o0, o1);
      if (ra.gate < 0) ra.gate = door.idx;
      if (!this.entryRooms.includes(a)) this.entryRooms = [...this.entryRooms, a];
    }
    return door.idx;
  }

  /** Which side the HQ's locks answer to: defenders, or attackers after Reprogram defences (2026-12-06). */
  keySide: 'att' | 'def' = 'def';
  /** Door index on edge (i, d), or -1. */
  doorOn(i: number, d: number): number {
    const e = this.edge[i * 4 + d]!;
    return e >= 2 ? e - 2 : -1;
  }

  private repairRoom(r: Room): void {
    const entrances = new Set<number>();
    for (const d of r.doors) {
      const D = this.doors[d]!;
      for (const c of D.a === r.idx ? D.cellsA : D.cellsB) entrances.add(c);
    }
    for (const g of r.gateOut)
      for (let d = 0; d < 4; d++) {
        const j = this.step(g, d);
        if (j >= 0 && this.room[j] === r.idx) entrances.add(j);
      }
    const reach = (): Set<number> => {
      const seen = new Set<number>();
      const q = [...entrances].filter((c) => !this.blocked[c]);
      q.forEach((c) => seen.add(c));
      while (q.length) {
        const i = q.pop()!;
        for (let d = 0; d < 4; d++) {
          const j = this.step(i, d);
          if (j < 0 || seen.has(j) || this.room[j] !== r.idx || this.blocked[j] || this.edge[i * 4 + d] !== 0) continue;
          seen.add(j);
          q.push(j);
        }
      }
      return seen;
    };
    for (let guard = 0; guard < 20; guard++) {
      const seen = reach();
      const lost = r.cells.filter((c) => !this.blocked[c] && !seen.has(c));
      if (!lost.length) return;
      // unblock the blocked cell that touches both regions (or any blocked cell next to a lost cell)
      let fixed = false;
      for (const c of r.cells) {
        if (!this.blocked[c]) continue;
        let toLost = false;
        let toSeen = false;
        for (let d = 0; d < 4; d++) {
          const j = this.step(c, d);
          if (j < 0 || this.room[j] !== r.idx) continue;
          if (seen.has(j)) toSeen = true;
          if (lost.includes(j)) toLost = true;
        }
        if (toLost && toSeen) {
          this.blocked[c] = 0;
          fixed = true;
          break;
        }
      }
      if (!fixed) {
        for (const c of r.cells) this.blocked[c] = 0;
        return;
      }
    }
  }

  /** Room-graph BFS distance (through open doors) from a set of rooms. */
  roomDist(from: number[], openOnly = false): number[] {
    const dist = new Array<number>(this.rooms.length).fill(Infinity);
    const q = [...from];
    for (const f of from) dist[f] = 0;
    while (q.length) {
      const u = q.shift()!;
      for (const di of this.rooms[u]!.doors) {
        const D = this.doors[di]!;
        if (openOnly && !doorOpen(D.state)) continue;
        const v = D.a === u ? D.b : D.a;
        if (v < 0) continue;
        if (dist[v]! > dist[u]! + 1) {
          dist[v] = dist[u]! + 1;
          q.push(v);
        }
      }
    }
    return dist;
  }

  /**
   * Line of sight between two points (cell units). Walls, sealed doors and sight-blocking fixtures
   * (shelving, stalls, server racks) block it; fixtures in the end cells don't.
   */
  los(x0: number, y0: number, x1: number, y1: number): boolean {
    let cx = Math.floor(x0);
    let cy = Math.floor(y0);
    const tx = Math.floor(x1);
    const ty = Math.floor(y1);
    const ddx = x1 - x0;
    const ddy = y1 - y0;
    const sx = ddx > 0 ? 1 : -1;
    const sy = ddy > 0 ? 1 : -1;
    const tdx = ddx !== 0 ? Math.abs(1 / ddx) : Infinity;
    const tdy = ddy !== 0 ? Math.abs(1 / ddy) : Infinity;
    let tmx = ddx !== 0 ? (sx > 0 ? cx + 1 - x0 : x0 - cx) * tdx : Infinity;
    let tmy = ddy !== 0 ? (sy > 0 ? cy + 1 - y0 : y0 - cy) * tdy : Infinity;
    let guard = 0;
    while ((cx !== tx || cy !== ty) && guard++ < 200) {
      const i = cy * this.W + cx;
      let d: number;
      if (tmx < tmy) {
        d = sx > 0 ? 1 : 3;
        cx += sx;
        tmx += tdx;
      } else {
        d = sy > 0 ? 2 : 0;
        cy += sy;
        tmy += tdy;
      }
      if (cx < 0 || cy < 0 || cx >= this.W || cy >= this.H) return false;
      if (!this.passEdge(i, d)) return false;
      if ((cx !== tx || cy !== ty) && this.sightBlk[cy * this.W + cx]) return false;
    }
    return true;
  }

  /**
   * Cover the target at (x1, y1) gets against a shot from (x0, y0): the best cover among the target's
   * own cell and the cells next to it on the shooter's side. 2 = hard, 1 = soft.
   */
  coverAgainst(x0: number, y0: number, x1: number, y1: number): CoverLevel {
    const ti = this.cellAt(x1, y1);
    if (ti < 0) return 0;
    let best: CoverLevel = this.cover[ti]! >= 1 ? 1 : 0;
    const ang = Math.atan2(y0 - y1, x0 - x1);
    const tcx = Math.floor(x1);
    const tcy = Math.floor(y1);
    for (const off of [-0.6, 0, 0.6]) {
      const a = ang + off;
      const nx = Math.round(Math.cos(a));
      const ny = Math.round(Math.sin(a));
      if (nx === 0 && ny === 0) continue;
      const x = tcx + nx;
      const y = tcy + ny;
      if (x < 0 || y < 0 || x >= this.W || y >= this.H) continue;
      const c = this.cover[y * this.W + x]! as CoverLevel;
      if (c > best) best = c;
    }
    // a wall edge right next to the target toward the shooter (shooting through a door at an angle) counts as hard
    return best;
  }

  /**
   * A* path over cells (8 directions, no corner cutting).
   * @param allowed optional filter on cells the path may enter (fog of war, order area)
   * @param costAt optional extra cost per cell (crowding)
   */
  path(from: number, to: number, allowed?: (i: number) => boolean, costAt?: (i: number) => number, maxNodes = 6000, side: 'att' | 'def' | null = null): number[] | null {
    if (from === to) return [to];
    const mc = (i: number, d: number) => this.moveCost(i, d, side);
    const W = this.W;
    const g = new Map<number, number>();
    const came = new Map<number, number>();
    const heap: [number, number][] = [];
    const push = (f: number, i: number) => {
      heap.push([f, i]);
      let k = heap.length - 1;
      while (k > 0) {
        const p = (k - 1) >> 1;
        if (heap[p]![0] <= heap[k]![0]) break;
        [heap[p], heap[k]] = [heap[k]!, heap[p]!];
        k = p;
      }
    };
    const pop = (): [number, number] => {
      const top = heap[0]!;
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        let k = 0;
        for (;;) {
          const l = 2 * k + 1;
          const r = l + 1;
          let m = k;
          if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l;
          if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r;
          if (m === k) break;
          [heap[m], heap[k]] = [heap[k]!, heap[m]!];
          k = m;
        }
      }
      return top;
    };
    const tx = to % W;
    const ty = Math.floor(to / W);
    const h = (i: number) => {
      const ax = Math.abs((i % W) - tx);
      const ay = Math.abs(Math.floor(i / W) - ty);
      return Math.max(ax, ay) + 0.41 * Math.min(ax, ay);
    };
    g.set(from, 0);
    push(h(from), from);
    let n = 0;
    const ok = (j: number) => j >= 0 && !this.blocked[j] && (j === to || !allowed || allowed(j));
    while (heap.length && n++ < maxNodes) {
      const [, i] = pop();
      if (i === to) {
        const out = [i];
        let c = i;
        while (came.has(c)) {
          c = came.get(c)!;
          out.push(c);
        }
        return out.reverse();
      }
      const gi = g.get(i)!;
      // orthogonal
      for (let d = 0; d < 4; d++) {
        const j = this.step(i, d);
        if (!ok(j)) continue;
        const c = mc(i, d);
        if (c < 0) continue;
        const ng = gi + 1 + c + (this.cover[j] === 1 ? 0.4 : 0) + (costAt ? costAt(j) : 0);
        if (ng < (g.get(j) ?? Infinity)) {
          g.set(j, ng);
          came.set(j, i);
          push(ng + h(j), j);
        }
      }
      // diagonal: both orthogonal routes must be open
      for (let d = 0; d < 4; d++) {
        const d2 = (d + 1) % 4;
        const a = this.step(i, d);
        const b = this.step(i, d2);
        if (!ok(a) || !ok(b)) continue;
        if (!this.passEdge(i, d) || !this.passEdge(i, d2)) continue;
        const j = this.step(a, d2);
        if (!ok(j) || !this.passEdge(a, d2) || !this.passEdge(b, d)) continue;
        const ng = gi + 1.414 + (this.cover[j] === 1 ? 0.4 : 0) + (costAt ? costAt(j) : 0);
        if (ng < (g.get(j) ?? Infinity)) {
          g.set(j, ng);
          came.set(j, i);
          push(ng + h(j), j);
        }
      }
    }
    return null;
  }

  /** Open floor cells of a room (not blocked by fixtures). */
  freeCells(r: number): number[] {
    return this.rooms[r]!.cells.filter((c) => !this.blocked[c]);
  }
  key(i: number): string {
    return K(i % this.W, Math.floor(i / this.W));
  }
}
