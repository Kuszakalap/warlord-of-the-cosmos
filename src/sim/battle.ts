/**
 * HQ battle simulation (L5 Prototype 1). Pure, deterministic, fixed tick.
 *
 * Implements: deployment from rosters and groups (D84–D90), vision and discovery (D46–D49, §4.9),
 * comms listening post (D83), the hit model with cover and damage types (`spec/03` §4.2–4.3),
 * behaviour plans with phases (`spec/04` §4.1–4.8), the order list with queue and 1 s reaction
 * (`spec/04` §4.10–4.14, D76–D82), starter room actions (`spec/05` §4.14), power, turrets,
 * cameras, capture bar, retreat and the timer (D13, D14).
 */
import { rng, type Rng } from '@/shared/rng';
import {
  BODIES,
  COVER,
  DMG_INFO,
  FORMS,
  dps as formDps,
  hitChance,
  thru,
  toolOf,
  weaponsOf,
  type DmgType,
  type Form,
  type FormKey,
  type Loadout,
  type ToolKey,
} from '@/data/units';
import { BattleMap, doorOpen, type Room } from './map';
import { AUTO, BANDS, PRESETS, autoFallback, autoPlan, bandOf, roleOf, type Plan, type Settings, type Trigger } from './plans';
import { type GroupSpec, type Roster, type Side } from './roster';
import type { HQState } from '@/data/hq';

/** Prototype version of the simulation; the app shows it so mismatched files are easy to spot. */
export const SIM_VERSION = '1.8';
export const TICK = 0.1;
export const REACTION = 1.0; // D81
export const HOLD_TIME = 60; // D14
export const TIMER = 15 * 60; // D14 standalone test value
export const other = (s: Side): Side => (s === 'att' ? 'def' : 'att');

export type OrderKind =
  | 'move'
  | 'clear'
  | 'hold'
  | 'discover'
  | 'patrol'
  | 'action'
  | 'attack'
  | 'shadow'
  | 'escort'
  | 'push'
  | 'seize'
  | 'defend'
  | 'retreat'
  | 'fallback'
  | 'regroup'
  | 'stop'
  | 'breach';
export interface Order {
  kind: OrderKind;
  room?: number;
  rooms?: number[];
  group?: number;
  action?: ActionKey;
  /** Breach orders: the door to force (D105). */
  door?: number;
}
export const ORDER_NAME: Record<OrderKind, string> = {
  move: 'Move to',
  clear: 'Clear',
  hold: 'Hold',
  discover: 'Discover',
  patrol: 'Patrol',
  action: 'Room action',
  attack: 'Attack',
  shadow: 'Shadow',
  escort: 'Escort',
  push: 'Push to command room',
  seize: 'Seize',
  defend: 'Defend command room',
  retreat: 'Retreat',
  fallback: 'Fall back',
  regroup: 'Regroup',
  stop: 'Stop',
  breach: 'Breach door',
};
export type GroupState = 'idle' | 'moving' | 'fighting' | 'channelling' | 'holding' | 'done' | 'blocked';

/* ---------- room actions (starter set, spec/05 §4.14) ---------- */
export type ActionKey = 'flip' | 'topple' | 'patch' | 'seal' | 'relock' | 'sabotage' | 'restart' | 'hack';
export interface ActionDef {
  n: string;
  fns: string[];
  side: Side | 'both';
  time: number;
  tool?: ToolKey;
  /** Quick action a unit may do on its own (D74). */
  quick?: boolean;
}
export const ACTIONS: Record<ActionKey, ActionDef> = {
  flip: { n: 'Flip tables', fns: ['dining'], side: 'both', time: 3, quick: true },
  topple: { n: 'Topple planters', fns: ['atrium'], side: 'both', time: 3, quick: true },
  patch: { n: 'Patch up', fns: ['washroom'], side: 'both', time: 4 },
  seal: { n: 'Seal blast doors', fns: ['vestibule'], side: 'def', time: 2 },
  relock: { n: 'Relock doors', fns: ['security'], side: 'def', time: 4 },
  sabotage: { n: 'Sabotage generator', fns: ['generator'], side: 'att', time: 6 },
  restart: { n: 'Restart generator', fns: ['generator'], side: 'def', time: 8 },
  hack: { n: 'Hack feed', fns: ['security'], side: 'att', time: 6, tool: 'hacker' },
};

/* ---------- entities ---------- */
export interface Weapon {
  k: FormKey;
  dmg: DmgType;
  hand: 'R' | 'L';
}
export interface Channel {
  kind: 'action' | 'breach' | 'heal';
  action?: ActionKey;
  door?: number;
  target?: number;
  prog: number;
  need: number;
}
export interface Unit {
  id: number;
  side: Side;
  kind: 'soldier' | 'turret';
  group: number;
  typeId: number;
  lo: Loadout;
  name: string;
  plan: Plan;
  x: number;
  y: number;
  face: number;
  hp: number;
  maxHp: number;
  shield: number;
  shieldMax: number;
  alive: boolean;
  retreated: boolean;
  weapons: Weapon[];
  wi: number;
  swapT: number;
  cd: number;
  aimT: number;
  target: number;
  phase: number;
  phaseT: number;
  noContactT: number;
  goal: number;
  path: number[];
  pathI: number;
  thinkT: number;
  posT: number;
  stun: number;
  slow: number;
  burnT: number;
  burnDps: number;
  ionAcc: number;
  revealT: number;
  lastHitT: number;
  channel: Channel | null;
  fallingBack: boolean;
  /** Enemy unit ids this unit sees itself. */
  vis: number[];
  moving: boolean;
  waitT: number;
  /** Seconds without moving (dug-in bonus, v1.4). */
  stillT: number;
  /** Resolved settings cache (for Inspect). */
  s: Settings;
  /** Turret fixture index. */
  fx: number;
}
export interface Group {
  id: number;
  side: Side;
  name: string;
  planName: string;
  units: number[];
  order: Order | null;
  queue: Order[];
  pending: { order: Order; at: number } | null;
  state: GroupState;
  reason: string;
  focus: number;
  slots: Map<number, number>;
  slotRoom: number;
  patrolI: number;
  holdT: number;
  thinkT: number;
  /** Order target room resolved for the current order. */
  room: number;
  actor: number;
  quick: ActionKey | null;
  lastLostT: number;
  /** UI colour (GroupSpec.color). */
  color: string;
  /** Room actions: done automatically when needed, or only when ordered (D93). */
  acts: 'auto' | 'manual';
}
export interface OrderLogEntry {
  /** Step number (Battle.tickN) at which the order was given. */
  n: number;
  gid: number;
  o: Order;
  queue: boolean;
  /** When it takes effect (1 s reaction). */
  at: number;
}
export interface ShotFx {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  t: number;
  type: DmgType;
  hit: boolean;
  splash: number;
  side: Side;
  /** Weapon form key ('turret' for turrets); the view draws the projectile from it. */
  form: string;
}
export interface BattleEvent {
  t: number;
  text: string;
  /** Which side gets to see it. */
  side: Side | 'both';
}
export interface SideCfg {
  roster: Roster;
  groups: GroupSpec[];
}
export interface BattleSetup {
  hq: HQState;
  seed: number;
  att: SideCfg;
  def: SideCfg;
  timer?: number;
  /** Prototype tuning knob (playtest, D69): multiplies movement speed and damage. 1 = spec/03 numbers. */
  pace?: number;
}
export type Outcome = 'captured' | 'repelled' | 'timer_expired' | null;

const TURRET_FORM: Form = { n: 'Turret', hands: 1, dmg: 7, rate: 2.5, opt: 10, max: 16, acc: 0.8, note: '' };
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

export class Battle {
  readonly map: BattleMap;
  readonly rng: Rng;
  t = 0;
  units: Unit[] = [];
  groups: Group[] = [];
  /** Attackers' knowledge of rooms (D46, D49). */
  discovered: Uint8Array;
  knownShape: Uint8Array;
  power = true;
  hackT = 0;
  capture = 0;
  outcome: Outcome = null;
  timerMax: number;
  readonly pace: number;
  events: BattleEvent[] = [];
  shots: ShotFx[] = [];
  /** Enemy unit ids each side can see (D48). */
  seen: Record<Side, Set<number>> = { att: new Set(), def: new Set() };
  /** Rough comms blips per side: room → count (D83). */
  blips: Record<Side, Map<number, number>> = { att: new Map(), def: new Map() };
  /** Last known position of enemy groups per side (spec/05 §4.9). */
  lastKnown: Record<Side, Map<number, { x: number; y: number; t: number }>> = { att: new Map(), def: new Map() };
  alarms: { room: number; t: number }[] = [];
  patchUses = new Map<number, number>();
  /** Every order given, by anyone, for deterministic replays (v1.5). */
  orderLog: OrderLogEntry[] = [];
  /** When set, the battle replays these orders instead of running AI hooks. */
  replay: OrderLogEntry[] | null = null;
  /** Steps completed. */
  tickN = 0;
  /** Recent damage dealt, for floating numbers (v1.5): amount after armour and shields. */
  hits: { x: number; y: number; a: number; type: DmgType; t: number; side: Side; target: number; group: number; mult: number; sx: number; sy: number; form: string }[] = [];
  /** AI hooks called every tick for AI-controlled sides. */
  ai: Partial<Record<Side, (b: Battle) => void>> = {};
  private visT = 0;
  private sideRoomOf: Int16Array;

  constructor(readonly setup: BattleSetup) {
    this.map = new BattleMap(setup.hq);
    this.rng = rng(setup.seed);
    this.timerMax = setup.timer ?? TIMER;
    this.pace = setup.pace ?? 1;
    this.discovered = new Uint8Array(this.map.rooms.length);
    this.knownShape = new Uint8Array(this.map.rooms.length);
    for (const e of this.map.entryRooms) this.knownShape[e] = 1;
    this.sideRoomOf = new Int16Array(0);
    this.deploy('def', setup.def);
    this.deploy('att', setup.att);
    this.spawnTurrets();
    for (const g of this.groups) if (g.side === 'def') g.order = { kind: 'hold', room: g.room };
    this.vision();
  }

  /* ---------- deployment ---------- */
  private deploy(side: Side, cfg: SideCfg): void {
    const M = this.map;
    const taken = new Set<number>();
    cfg.groups.forEach((gs, gi) => {
      const g: Group = {
        id: this.groups.length,
        side,
        name: gs.name,
        planName: gs.plan === 'auto' ? 'Auto' : gs.plan,
        units: [],
        order: null,
        queue: [],
        pending: null,
        state: 'idle',
        reason: '',
        focus: -1,
        slots: new Map(),
        slotRoom: -1,
        patrolI: 0,
        holdT: 0,
        thinkT: (gi * 0.13) % 0.5,
        room: -1,
        actor: -1,
        quick: null,
        lastLostT: -99,
        color: gs.color ?? '#ffffff',
        acts: gs.acts ?? 'auto',
      };
      this.groups.push(g);
      // spawn cells
      let cells: number[];
      if (side === 'att') {
        const ents = M.entryRooms;
        const entry = gs.start >= 0 && ents.includes(gs.start) ? gs.start : ents[gi % ents.length]!;
        g.room = entry;
        cells = this.spreadFrom(M.rooms[entry]!.gateOut, (i) => M.room[i] === -1 && M.exterior[i] === 1, taken, 'att');
      } else {
        // defenders deploy only in barracks (D99); fallback for layouts without one: the command room
        const barracks = M.rooms.filter((r) => r.fn === 'barracks').map((r) => r.idx);
        const start = barracks.includes(gs.start) ? gs.start : (barracks[gi % Math.max(1, barracks.length)] ?? M.coreRoom);
        g.room = start;
        cells = this.spreadFrom(M.freeCells(start), (i) => M.room[i] !== -1, taken, 'def');
      }
      let ci = 0;
      gs.counts.forEach((n, ti) => {
        const type = cfg.roster.types[ti]!;
        for (let k = 0; k < n; k++) {
          const cell = cells[ci++] ?? cells[cells.length - 1]!;
          taken.add(cell);
          const u = this.makeUnit(side, g.id, type.id, type.loadout, type.name, gs.plan === 'auto' ? autoPlan(type.loadout) : (PRESETS[gs.plan] ?? autoPlan(type.loadout)), M.cx(cell), M.cy(cell));
          g.units.push(u.id);
        }
      });
    });
  }
  /** Fills cells outward from seeds (BFS over passable edges), skipping taken ones. */
  private spreadFrom(seeds: number[], ok: (i: number) => boolean, taken: Set<number>, side: Side, n = 60): number[] {
    const M = this.map;
    const out: number[] = [];
    const seen = new Set<number>(seeds);
    const q = [...seeds];
    while (q.length && out.length < n) {
      const i = q.shift()!;
      if (ok(i) && !M.blocked[i] && !taken.has(i)) out.push(i);
      for (let d = 0; d < 4; d++) {
        const j = M.step(i, d);
        if (j < 0 || seen.has(j) || M.moveCost(i, d, side) !== 0) continue;
        seen.add(j);
        q.push(j);
      }
    }
    return out;
  }
  /** Default defender start: core first, then rooms on the routes from the entries. */
  defaultDefRoom(gi: number): number {
    // concentrate (v1.4): the command room and the one room in front of it on the main entry route
    const order = this.defenceRooms().slice(0, 2);
    return order[gi % order.length]!;
  }
  /** Rooms worth holding, best first: command room, then rooms on the shortest entry→core routes. */
  defenceRooms(): number[] {
    const M = this.map;
    // rooms on the shortest routes from each entry to the core, nearest the core first: defenders concentrate
    const onRoute = new Map<number, number>();
    for (const e of M.entryRooms) {
      let cur = e;
      for (let k = 0; k < 20 && cur !== M.coreRoom; k++) {
        const nx = M.rooms[cur]!.nbrs.slice().sort((a, b) => M.coreDist[a]! - M.coreDist[b]!)[0];
        if (nx === undefined) break;
        if (nx !== M.coreRoom && M.rooms[nx]!.t !== 'entry') onRoute.set(nx, (onRoute.get(nx) ?? 0) + 1);
        cur = nx;
      }
    }
    const route = [...onRoute.keys()].sort((a, b) => M.coreDist[a]! - M.coreDist[b]! || onRoute.get(b)! - onRoute.get(a)!);
    const out = [M.coreRoom, ...route.filter((r) => M.coreDist[r]! <= 2)];
    for (const r of route) if (!out.includes(r)) out.push(r);
    for (const r of M.rooms.slice().sort((a, b) => M.coreDist[a.idx]! - M.coreDist[b.idx]!)) if (!out.includes(r.idx) && r.t !== 'entry') out.push(r.idx);
    return out;
  }
  private makeUnit(side: Side, group: number, typeId: number, lo: Loadout, name: string, plan: Plan, x: number, y: number): Unit {
    const B = BODIES[lo.body];
    const weapons: Weapon[] = weaponsOf(lo).map((w, i) => ({ k: w.k, dmg: w.dmg, hand: i === 0 ? 'R' : 'L' }));
    const u: Unit = {
      id: this.units.length,
      side,
      kind: 'soldier',
      group,
      typeId,
      lo,
      name,
      plan,
      x,
      y,
      face: side === 'att' ? Math.PI / 2 : -Math.PI / 2,
      hp: B.hp,
      maxHp: B.hp,
      shield: 0,
      shieldMax: 0,
      alive: true,
      retreated: false,
      weapons,
      wi: 0,
      swapT: 0,
      cd: 0,
      aimT: 0,
      target: -1,
      phase: 0,
      phaseT: 0,
      noContactT: 99,
      goal: -1,
      path: [],
      pathI: 0,
      thinkT: this.rng() * 0.3,
      posT: this.rng(),
      stun: 0,
      slow: 0,
      burnT: 0,
      burnDps: 0,
      ionAcc: 0,
      revealT: 0,
      lastHitT: -99,
      channel: null,
      fallingBack: false,
      vis: [],
      moving: false,
      waitT: 0,
      stillT: 0,
      s: { ...AUTO },
      fx: -1,
    };
    this.units.push(u);
    return u;
  }
  private spawnTurrets(): void {
    for (const f of this.map.fixtures) {
      if (f.k !== 'turret') continue;
      const lo: Loadout = { body: 'synth', armour: 'composite', R: { kind: 'form', k: 'rifle', dmg: 'kinetic' }, L: { kind: 'both' }, rear: 'comms', stealth: false };
      const u = this.makeUnit('def', -1, -1, lo, 'Turret', autoPlan(lo), f.x, f.y);
      u.kind = 'turret';
      u.hp = u.maxHp = 80;
      u.fx = f.idx;
      u.weapons = [{ k: 'rifle', dmg: 'kinetic', hand: 'R' }];
    }
  }

  /* ---------- queries ---------- */
  unit(id: number): Unit {
    return this.units[id]!;
  }
  roomOf(u: { x: number; y: number }): number {
    const c = this.map.cellAt(u.x, u.y);
    return c < 0 ? -1 : this.map.room[c]!;
  }
  members(g: Group): Unit[] {
    return g.units.map((i) => this.units[i]!).filter((u) => u.alive && !u.retreated);
  }
  groupCentre(g: Group): { x: number; y: number } {
    const m = this.members(g);
    if (!m.length) return { x: 0, y: 0 };
    return { x: m.reduce((s, u) => s + u.x, 0) / m.length, y: m.reduce((s, u) => s + u.y, 0) / m.length };
  }
  groupRoom(g: Group): number {
    const m = this.members(g);
    const cnt = new Map<number, number>();
    for (const u of m) {
      const r = this.roomOf(u);
      cnt.set(r, (cnt.get(r) ?? 0) + 1);
    }
    let best = -1;
    let bn = -1;
    for (const [r, n] of cnt) if (n > bn) [best, bn] = [r, n];
    return best;
  }
  /**
   * The room the group is heading into next on its way to its order's room (D110): the group's icon sits there
   * and jumps room by room as the group advances. A group with nowhere to go returns the room it is in.
   */
  stepRoom(g: Group): number {
    const M = this.map;
    const here = this.groupRoom(g);
    const dest = g.order ? g.room : -1;
    if (dest < 0 || dest === here) return here;
    const open = g.side === 'att';
    const dist = M.roomDist([dest], open);
    if (here < 0) {
      // outside: the entrance room on the way
      let best = -1;
      for (const r of M.rooms) if (r.gate >= 0 && (dist[r.idx] ?? Infinity) < (best < 0 ? Infinity : dist[best]!)) best = r.idx;
      return best >= 0 ? best : dest;
    }
    let best = here;
    for (const di of M.rooms[here]!.doors) {
      const D = M.doors[di]!;
      if (open && !doorOpen(D.state)) continue;
      if (D.state === 'sealed' && g.side === 'def') continue;
      const v = D.a === here ? D.b : D.a;
      if (v >= 0 && (dist[v] ?? Infinity) < (dist[best] ?? Infinity)) best = v;
    }
    return best;
  }
  /** Enemy groups this side can see (D48). */
  visibleGroups(side: Side): number[] {
    const out = new Set<number>();
    for (const id of this.seen[side]) {
      const u = this.units[id]!;
      if (u.group >= 0) out.add(u.group);
    }
    return [...out];
  }
  /** Rooms the side may route through. */
  canEnterRoom(side: Side, r: number): boolean {
    if (r === -1) return side === 'att';
    return side === 'def' || this.knownShape[r] === 1;
  }
  hasTool(g: Group, t: ToolKey): boolean {
    return this.members(g).some((u) => toolOf(u.lo) === t);
  }
  /** Room actions this group could be ordered to do in room r. */
  actionsFor(g: Group, r: number): ActionKey[] {
    const room = this.map.rooms[r];
    if (!room) return [];
    return (Object.keys(ACTIONS) as ActionKey[]).filter((k) => {
      const A = ACTIONS[k];
      if (!A.fns.includes(room.fn)) return false;
      if (A.side !== 'both' && A.side !== g.side) return false;
      if (A.tool && !this.hasTool(g, A.tool)) return false;
      return this.actionPossible(k, r);
    });
  }
  actionPossible(k: ActionKey, r: number): boolean {
    const room = this.map.rooms[r]!;
    const fx = room.fixtures.map((i) => this.map.fixtures[i]!);
    switch (k) {
      case 'flip':
        return fx.some((f) => f.k === 'table' && !f.toppled);
      case 'topple':
        return fx.some((f) => f.k === 'planter' && !f.toppled);
      case 'patch':
        return (this.patchUses.get(r) ?? 3) > 0;
      case 'seal':
        return this.power && room.doors.some((d) => ['locked', 'breached'].includes(this.map.doors[d]!.state));
      case 'relock':
        return this.power && this.map.doors.some((d) => d.state === 'breached');
      case 'sabotage':
        return this.power;
      case 'restart':
        return !this.power;
      case 'hack':
        return this.power && this.hackT <= 0;
    }
  }
  event(text: string, side: Side | 'both'): void {
    this.events.push({ t: this.t, text, side });
    if (this.events.length > 200) this.events.shift();
  }

  /* ---------- orders (spec/04 §4.10–4.14) ---------- */
  /** Give a group an order. `queue` adds it after the current one (max 3, D77). Takes effect after 1 s (D81). */
  issue(gid: number, o: Order, queue = false): void {
    if (this.replay) return;
    const g = this.groups[gid];
    if (!g || !this.members(g).length) return;
    this.orderLog.push({ n: this.tickN, gid, o: JSON.parse(JSON.stringify(o)) as Order, queue, at: this.t + REACTION });
    this.applyOrder(gid, o, queue, this.t + REACTION);
  }
  private applyOrder(gid: number, o: Order, queue: boolean, at: number): void {
    const g = this.groups[gid];
    if (!g || !this.members(g).length) return;
    if (queue && (g.order || g.pending)) {
      if (g.queue.length < 3) g.queue.push(o);
      return;
    }
    g.queue = [];
    g.pending = { order: o, at };
  }
  private startOrder(g: Group, o: Order): void {
    g.order = o;
    g.state = 'moving';
    g.reason = '';
    g.slots.clear();
    g.slotRoom = -1;
    g.holdT = 0;
    g.actor = -1;
    g.room = this.resolveRoom(g, o);
    for (const u of this.members(g)) {
      u.phase = 0;
      u.phaseT = 0;
      u.posT = 0;
      u.fallingBack = false;
      if (u.channel?.kind === 'action' || u.channel?.kind === 'breach') u.channel = null;
    }
  }
  private resolveRoom(g: Group, o: Order): number {
    const M = this.map;
    switch (o.kind) {
      case 'move':
      case 'clear':
      case 'hold':
      case 'discover':
      case 'action':
        return o.room ?? this.groupRoom(g);
      case 'patrol':
        return o.rooms?.[0] ?? this.groupRoom(g);
      case 'seize':
      case 'defend':
        return M.coreRoom;
      case 'push':
        return this.pushTarget(g);
      case 'fallback': {
        const cur = this.groupRoom(g);
        if (cur < 0) return M.coreRoom;
        const threat = new Set<number>();
        for (const id of this.seen[g.side]) threat.add(this.roomOf(this.units[id]!));
        const opts = M.rooms[cur]!.nbrs.filter((r) => !threat.has(r)).sort((a, b) => M.coreDist[a]! - M.coreDist[b]!);
        return opts[0] ?? cur;
      }
      case 'regroup':
      case 'stop':
        return this.groupRoom(g);
      case 'retreat':
        return o.room !== undefined && this.map.entryRooms.includes(o.room) ? o.room : this.nearestEntry(g);
      case 'breach':
        return this.breachSide(g, o.door ?? -1);
      default:
        return this.groupRoom(g);
    }
  }
  private nearestEntry(g: Group): number {
    const c = this.groupCentre(g);
    return this.map.entryRooms.slice().sort((a, b) => dist(c, { x: this.map.rooms[a]!.cx, y: this.map.rooms[a]!.cy }) - dist(c, { x: this.map.rooms[b]!.cx, y: this.map.rooms[b]!.cy }))[0]!;
  }
  /** Push: the command room if known, otherwise the most promising undiscovered room next to known ground. */
  pushTarget(g: Group): number {
    const M = this.map;
    const reach = this.reachableRooms(g);
    if (g.side === 'def' || (this.discovered[M.coreRoom] && reach.has(M.coreRoom))) return M.coreRoom;
    const fromEnt = M.roomDist(M.entryRooms);
    const c = this.groupCentre(g);
    let best = -1;
    let bs = -Infinity;
    for (const r of M.rooms) {
      if (this.discovered[r.idx] || !this.knownShape[r.idx] || !reach.has(r.idx)) continue;
      // deeper rooms first (further from the entries), then nearer to the group; corridors lead on
      const s = fromEnt[r.idx]! * 2 - dist(c, { x: r.cx, y: r.cy }) * 0.08 + (r.t === 'corridor' || r.t === 'connector' ? 0.6 : 0) + this.rng() * 0.2;
      if (s > bs) [best, bs] = [r.idx, s];
    }
    if (best < 0) g.reason = this.discovered[M.coreRoom] ? 'no open way to the command room' : 'no open way forward';
    return best >= 0 ? best : this.groupRoom(g);
  }
  /** The room on the group's side of a door (-1 = outside, for an entry gate). */
  breachSide(g: Group, door: number): number {
    const D = this.map.doors[door];
    if (!D) return this.groupRoom(g);
    const here = this.groupRoom(g);
    if (D.gate) return here < 0 ? -1 : D.a;
    const reach = this.reachableRooms(g);
    if (reach.has(D.a) && !reach.has(D.b)) return D.a;
    if (reach.has(D.b) && !reach.has(D.a)) return D.b;
    return here === D.b ? D.b : D.a;
  }
  /** The closed door a pushing group should breach next: from ground it can reach, into the deepest unknown or toward the core. */
  frontierDoor(g: Group, toward = -1): number {
    const M = this.map;
    const reach = this.reachableRooms(g);
    const outside = this.groupRoom(g) < 0;
    const fromEnt = M.roomDist(M.entryRooms);
    const c = this.groupCentre(g);
    let best = -1;
    let bs = -Infinity;
    for (const D of M.doors) {
      if (doorOpen(D.state)) continue;
      let from: number;
      let to: number;
      if (D.gate) {
        if (!outside) continue;
        from = -1;
        to = D.a;
      } else if (reach.has(D.a) && !reach.has(D.b)) [from, to] = [D.a, D.b];
      else if (reach.has(D.b) && !reach.has(D.a)) [from, to] = [D.b, D.a];
      else continue;
      if (!this.canEnterRoom(g.side, to)) continue;
      const mx = (D.p0[0] + D.p1[0]) / 2;
      const my = (D.p0[1] + D.p1[1]) / 2;
      let sc = -dist(c, { x: mx, y: my }) * 0.15 + (this.discovered[to] ? 0 : 2) + (fromEnt[to] ?? 0) * 1.5 + this.rng() * 0.2;
      if (toward >= 0) sc = -(M.roomDist([toward])[to] ?? 99) * 5 - dist(c, { x: mx, y: my }) * 0.1;
      else if (this.discovered[M.coreRoom]) sc -= (M.coreDist[to] ?? 9) * 3;
      if (D.state === 'sealed') sc -= 3;
      void from;
      if (sc > bs) [best, bs] = [D.idx, sc];
    }
    return best;
  }
  /** Rooms the group can walk to through doors it can pass (attackers: open doors only). */
  reachableRooms(g: Group): Set<number> {
    const M = this.map;
    const start = this.groupRoom(g);
    const out = new Set<number>();
    const q = start >= 0 ? [start] : M.entryRooms.filter((e) => g.side === 'att' && doorOpen(M.doors[M.rooms[e]!.gate]?.state ?? 'locked'));
    q.forEach((r) => out.add(r));
    while (q.length) {
      const r = q.shift()!;
      if (!this.canEnterRoom(g.side, r)) continue;
      for (const di of M.rooms[r]!.doors) {
        const D = M.doors[di]!;
        // attackers pass only open doors (they breach when ordered, D105); defenders pass locked ones but not sealed ones
        if (g.side === 'def' ? D.state === 'sealed' : !doorOpen(D.state)) continue;
        const n = D.a === r ? D.b : D.a;
        if (n < 0 || out.has(n) || !this.canEnterRoom(g.side, n)) continue;
        out.add(n);
        q.push(n);
      }
    }
    return out;
  }

  /* ---------- main loop ---------- */
  step(): void {
    if (this.outcome) return;
    const dt = TICK;
    this.t += dt;
    if (this.replay) {
      for (const e of this.replay) if (e.n === this.tickN) this.applyOrder(e.gid, e.o, e.queue, e.at);
    } else for (const side of ['att', 'def'] as Side[]) this.ai[side]?.(this);
    this.visT -= dt;
    if (this.visT <= 0) {
      this.visT = 0.2;
      this.vision();
    }
    for (const g of this.groups) this.groupTick(g, dt);
    for (const u of this.units) if (u.alive && !u.retreated) this.unitTick(u, dt);
    this.support(dt);
    this.shots = this.shots.filter((s) => this.t - s.t < 0.35);
    if (this.hackT > 0) this.hackT -= dt;
    this.alarms = this.alarms.filter((a) => this.t - a.t < 4);
    this.captureTick(dt);
    this.hits = this.hits.filter((h) => this.t - h.t < 1);
    this.tickN++;
  }

  /* ---------- vision, discovery, comms (D46–D49, D83) ---------- */
  sightOf(u: Unit, e: Unit): number {
    let s = u.kind === 'turret' ? 12 : BODIES[u.lo.body].sight;
    const dark = (r: number) => r >= 0 && (!this.power || this.map.rooms[r]!.mods.includes('dark'));
    if (dark(this.roomOf(u)) || dark(this.roomOf(e))) s *= 0.6;
    if (e.lo.stealth && e.kind === 'soldier' && e.revealT <= 0) {
      const scanner = this.units.some((o) => o.alive && o.side === u.side && toolOf(o.lo) === 'scanner' && dist(o, e) <= 8);
      const arch = this.power && this.roomOf(e) >= 0 && this.map.rooms[this.roomOf(e)]!.fn === 'checkpoint' && u.side === 'def';
      if (!scanner && !arch) s = Math.min(s, 3);
    }
    return s;
  }
  private vision(): void {
    const M = this.map;
    // doors swing shut unless someone stands in the doorway (v1.4)
    for (const D of M.doors) D.ajar = false;
    for (const u of this.units) {
      if (!u.alive || u.retreated || u.kind !== 'soldier') continue;
      const c = M.cellAt(u.x, u.y);
      for (const D of M.doors) if (D.state === 'breached' || (D.state === 'locked' && u.side === 'def')) if (D.cellsA.includes(c) || D.cellsB.includes(c)) D.ajar = true;
    }
    for (const side of ['att', 'def'] as Side[]) this.seen[side] = new Set();
    const live = this.units.filter((u) => u.alive && !u.retreated);
    for (const u of live) {
      u.vis = [];
      if (u.kind === 'turret' && (!this.power || u.stun > 0)) continue;
      for (const e of live) {
        if (e.side === u.side) continue;
        const d = dist(u, e);
        if (d > this.sightOf(u, e)) continue;
        if (!M.los(u.x, u.y, e.x, e.y)) continue;
        u.vis.push(e.id);
        this.seen[u.side].add(e.id);
      }
    }
    // cameras (security network; needs power): defenders, and attackers after Hack feed
    if (this.power)
      for (const f of M.fixtures) {
        if (f.k !== 'camera' || f.destroyed) continue;
        for (const e of live) {
          if (this.roomOf(e) !== f.room) continue;
          if (e.lo.stealth && e.revealT <= 0) continue;
          if (e.side === 'att') this.seen.def.add(e.id);
          else if (this.hackT > 0) this.seen.att.add(e.id);
        }
      }
    // discovery: entering a room reveals it (D49); its neighbours' shapes become known
    for (const u of live) {
      if (u.side !== 'att' || u.kind !== 'soldier') continue;
      const r = this.roomOf(u);
      if (r < 0 || this.discovered[r]) continue;
      this.discovered[r] = 1;
      this.knownShape[r] = 1;
      for (const n of M.rooms[r]!.nbrs) this.knownShape[n] = 1;
      this.event(`Discovered: ${M.rooms[r]!.name}`, 'att');
      const room = M.rooms[r]!;
      if (room.mods.includes('alarmed') && this.power) {
        this.alarms.push({ room: r, t: this.t });
        this.event(`Alarm: attackers entered ${room.name}`, 'def');
      }
    }
    // comms listening post, two-way (D83)
    for (const side of ['att', 'def'] as Side[]) this.blips[side] = new Map();
    for (const c of live) {
      if (c.kind !== 'soldier' || c.lo.rear !== 'comms') continue;
      const r = this.roomOf(c);
      if (r < 0) continue;
      const near = new Set([r, ...M.rooms[r]!.nbrs]);
      let enemyNear = false;
      for (const e of live) {
        if (e.side === c.side || e.kind !== 'soldier') continue;
        const er = this.roomOf(e);
        if (!near.has(er)) continue;
        enemyNear = true;
        if (!this.seen[c.side].has(e.id)) this.blips[c.side].set(er, (this.blips[c.side].get(er) ?? 0) + 1);
      }
      if (enemyNear) {
        const g = this.groups[c.group];
        if (g)
          for (const m of this.members(g)) {
            const mr = this.roomOf(m);
            if (mr >= 0 && !this.seen[other(c.side)].has(m.id)) this.blips[other(c.side)].set(mr, (this.blips[other(c.side)].get(mr) ?? 0) + 1);
          }
      }
    }
    // last known positions of enemy groups
    for (const side of ['att', 'def'] as Side[]) {
      const pos = new Map<number, { x: number; y: number; n: number }>();
      for (const id of this.seen[side]) {
        const e = this.units[id]!;
        if (e.group < 0) continue;
        const p = pos.get(e.group) ?? { x: 0, y: 0, n: 0 };
        p.x += e.x;
        p.y += e.y;
        p.n++;
        pos.set(e.group, p);
      }
      for (const [gid, p] of pos) this.lastKnown[side].set(gid, { x: p.x / p.n, y: p.y / p.n, t: this.t });
      for (const [gid, p] of this.lastKnown[side]) if (this.t - p.t > 15) this.lastKnown[side].delete(gid);
    }
  }

  /* ---------- groups ---------- */
  private groupTick(g: Group, dt: number): void {
    const m = this.members(g);
    if (!m.length) {
      if (g.state !== 'done' || g.order) {
        g.state = 'done';
        g.order = null;
        g.reason = 'no one left';
      }
      return;
    }
    if (g.pending && this.t >= g.pending.at) {
      const o = g.pending.order;
      g.pending = null;
      this.startOrder(g, o);
    }
    g.thinkT -= dt;
    if (g.thinkT > 0) return;
    g.thinkT = 0.5;
    const o = g.order;
    // focus target: the enemy most members aim at (spec/04 §4.2 C)
    const cnt = new Map<number, number>();
    for (const u of m) if (u.target >= 0) cnt.set(u.target, (cnt.get(u.target) ?? 0) + 1);
    let f = -1;
    let fn = 2;
    for (const [id, n] of cnt) if (n > fn) [f, fn] = [id, n];
    g.focus = f;
    const fighting = m.some((u) => u.vis.length > 0);
    if (!o) {
      g.state = fighting ? 'fighting' : 'idle';
      return;
    }
    const inRoom = m.filter((u) => this.roomOf(u) === g.room).length;
    const enemiesInRoom = [...this.seen[g.side]].some((id) => this.roomOf(this.units[id]!) === g.room);
    const done = (next?: Order) => {
      if (g.queue.length) this.startOrder(g, g.queue.shift()!);
      else if (next) {
        const keep = g.state;
        this.startOrder(g, next);
        g.state = keep === 'fighting' ? 'fighting' : 'holding';
      }
    };
    switch (o.kind) {
      case 'move':
      case 'regroup':
      case 'fallback':
        if (inRoom >= m.length * 0.8) done({ kind: 'hold', room: g.room });
        break;
      case 'discover':
        if (this.discovered[g.room] || g.side === 'def') done({ kind: 'hold', room: g.room });
        break;
      case 'clear':
        if (inRoom >= m.length * 0.6 && !enemiesInRoom) done({ kind: 'hold', room: g.room });
        break;
      case 'push':
        if (g.state === 'blocked' || (g.room !== this.map.coreRoom && (this.discovered[g.room] || inRoom > 0)) || g.room < 0) {
          g.room = this.pushTarget(g);
          g.slots.clear();
          // nothing open ahead: Push breaches the next door itself (D105: only Push and an explicit breach order force doors)
          if (g.side === 'att' && (g.room === this.groupRoom(g) || g.room < 0) && !(g.room === this.map.coreRoom)) {
            const door = this.frontierDoor(g);
            if (door >= 0) {
              g.queue.unshift({ kind: 'push' });
              this.startOrder(g, { kind: 'breach', door });
              break;
            }
          }
        }
        if (g.room === this.map.coreRoom && inRoom >= Math.min(2, m.length)) done({ kind: 'seize', room: g.room });
        break;
      case 'patrol': {
        const rooms = o.rooms ?? [g.room];
        if (inRoom >= m.length * 0.8) {
          g.holdT += 0.5;
          if (g.holdT >= 3) {
            g.patrolI = (g.patrolI + 1) % rooms.length;
            g.room = rooms[g.patrolI]!;
            g.holdT = 0;
            g.slots.clear();
          }
        }
        break;
      }
      case 'attack':
      case 'shadow': {
        const tg = this.groups[o.group ?? -1];
        const alive = tg ? this.members(tg).length : 0;
        if (!alive) {
          this.event(`${g.name}: target group destroyed`, g.side);
          done({ kind: 'hold', room: this.groupRoom(g) });
          break;
        }
        const seenNow = this.visibleGroups(g.side).includes(o.group!);
        const lk = this.lastKnown[g.side].get(o.group!);
        if (!seenNow && !lk) {
          g.reason = 'lost sight of the target';
          done({ kind: 'hold', room: this.groupRoom(g) });
        } else if (!seenNow && lk) {
          const r = this.roomOf(lk);
          if (r !== g.room) {
            g.room = r;
            g.slots.clear();
          }
        } else g.room = -1;
        break;
      }
      case 'escort': {
        const tg = this.groups[o.group ?? -1];
        if (!tg || !this.members(tg).length) done({ kind: 'hold', room: this.groupRoom(g) });
        else {
          const r = this.groupRoom(tg);
          if (r !== g.room) {
            g.room = r;
            g.slots.clear();
          }
        }
        break;
      }
      case 'action':
        this.actionGroupTick(g, m, enemiesInRoom, done);
        break;
      case 'retreat':
        // a relocked door between us and the exit: retreating groups force it (like Push, D105)
        if (g.side === 'att' && m.some((u) => u.waitT > 2) && this.groupRoom(g) >= 0) {
          const exitRoom = this.map.rooms[g.room];
          const gate = exitRoom && exitRoom.gate >= 0 ? this.map.doors[exitRoom.gate] : undefined;
          const door = !this.reachableRooms(g).has(g.room) ? this.frontierDoor(g, g.room) : gate && !doorOpen(gate.state) ? exitRoom!.gate : -1;
          if (door >= 0) {
            g.queue.unshift({ kind: 'retreat', room: g.room });
            this.startOrder(g, { kind: 'breach', door });
          }
        }
        break;
      case 'breach': {
        const D = this.map.doors[o.door ?? -1];
        if (!D || doorOpen(D.state)) {
          done(g.room >= 0 ? { kind: 'hold', room: g.room } : { kind: 'stop' });
          break;
        }
        // the door's near side must still be reachable (doors can be relocked behind us)
        const sideOk = g.room < 0 ? this.groupRoom(g) < 0 || D.gate : this.reachableRooms(g).has(g.room);
        if (!sideOk) {
          if (g.queue[0]?.kind === 'push') done();
          else g.reason = 'cannot reach that door: locked doors in between';
          break;
        }
        const actor = this.units[g.actor];
        if (!actor || !actor.alive) {
          const tool = m.filter((u) => toolOf(u.lo) === 'breacher');
          const pool = tool.length ? tool : m;
          const near = pool.slice().sort((a, b) => (BODIES[b.lo.body].toolSpeed ?? 1) - (BODIES[a.lo.body].toolSpeed ?? 1) || dist(a, { x: D.p0[0], y: D.p0[1] }) - dist(b, { x: D.p0[0], y: D.p0[1] }))[0];
          g.actor = near ? near.id : -1;
        }
        g.reason = '';
        break;
      }
      default:
        break;
    }
    // room actions are done automatically by the occupying group when needed, unless set to manual (D93)
    if (g.acts === 'auto' && !g.quick && (!g.order || g.order.kind !== 'action')) {
      const r = this.groupRoom(g);
      const k = r >= 0 ? this.neededAction(g, r, m, fighting) : null;
      if (k) {
        const A = ACTIONS[k];
        const actor = m.filter((u) => !u.channel && this.roomOf(u) === r && (!A.tool || toolOf(u.lo) === A.tool)).sort((p, q) => (BODIES[q.lo.body].toolSpeed ?? 1) - (BODIES[p.lo.body].toolSpeed ?? 1))[0];
        if (actor) {
          g.quick = k;
          actor.channel = { kind: 'action', action: k, prog: 0, need: A.time / (BODIES[actor.lo.body].toolSpeed ?? 1) };
        }
      }
    }
    if (g.quick && !m.some((u) => u.channel?.action === g.quick)) g.quick = null;
    // state
    const channelling = m.some((u) => u.channel && u.channel.kind !== 'heal');
    const blocked = m.some((u) => u.waitT > 2 && u.goal >= 0);
    g.state = channelling ? 'channelling' : fighting ? 'fighting' : blocked ? 'blocked' : o.kind === 'hold' || o.kind === 'seize' || o.kind === 'defend' || o.kind === 'stop' ? 'holding' : 'moving';
    if (g.state !== 'blocked' && (g.reason.startsWith('sealed') || g.reason.startsWith('breaching'))) g.reason = '';
  }
  /** Which room action, if any, the group in room r should do on its own right now (D93). */
  neededAction(g: Group, r: number, m: Unit[], fighting: boolean): ActionKey | null {
    const room = this.map.rooms[r]!;
    const enemiesHere = [...this.seen[g.side]].some((id) => this.roomOf(this.units[id]!) === r);
    const threat = fighting || this.seen[g.side].size > 0;
    for (const k of this.actionsFor(g, r)) {
      switch (k) {
        case 'flip':
        case 'topple':
          if (threat) return k;
          break;
        case 'patch':
          if (!enemiesHere && m.some((u) => !BODIES[u.lo.body].repairOnly && u.hp / u.maxHp < 0.6)) return k;
          break;
        case 'seal':
          if (threat && room.fn === 'vestibule') return k;
          break;
        case 'relock':
        case 'sabotage':
        case 'restart':
        case 'hack':
          if (!enemiesHere) return k;
          break;
      }
    }
    return null;
  }
  private actionGroupTick(g: Group, m: Unit[], enemiesInRoom: boolean, done: (next?: Order) => void): void {
    const k = g.order!.action!;
    const A = ACTIONS[k];
    if (!this.actionPossible(k, g.room)) {
      if (!m.some((u) => u.channel?.action === k)) done({ kind: 'hold', room: g.room });
      return;
    }
    if (enemiesInRoom) {
      g.reason = 'room not under control';
      return;
    }
    g.reason = '';
    const actorOk = (u: Unit) => this.roomOf(u) === g.room && (!A.tool || toolOf(u.lo) === A.tool);
    let actor = this.units[g.actor];
    if (!actor || !actor.alive || !actorOk(actor)) {
      actor = m.filter(actorOk).sort((a, b) => (BODIES[b.lo.body].toolSpeed ?? 1) - (BODIES[a.lo.body].toolSpeed ?? 1))[0];
      g.actor = actor ? actor.id : -1;
    }
    if (actor && !actor.channel) actor.channel = { kind: 'action', action: k, prog: 0, need: A.time / (BODIES[actor.lo.body].toolSpeed ?? 1) };
  }
  private finishAction(u: Unit, k: ActionKey): void {
    const M = this.map;
    const r = this.roomOf(u);
    const room = M.rooms[r];
    if (!room) return;
    const g = this.groups[u.group];
    const who = g ? g.name : 'A unit';
    switch (k) {
      case 'flip':
      case 'topple':
        for (const fi of room.fixtures) {
          const f = M.fixtures[fi]!;
          if (f.k !== (k === 'flip' ? 'table' : 'planter') || f.toppled) continue;
          f.toppled = true;
          f.cover = 2;
          M.cover[f.cell] = 2;
        }
        this.event(`${who}: ${ACTIONS[k].n.toLowerCase()} in ${room.name}`, u.side === 'att' ? 'att' : 'def');
        break;
      case 'patch':
        this.patchUses.set(r, (this.patchUses.get(r) ?? 3) - 1);
        if (g)
          for (const m of this.members(g))
            if (this.roomOf(m) === r && !BODIES[m.lo.body].repairOnly) m.hp = Math.min(m.maxHp, m.hp + 40);
        this.event(`${who}: patched up in ${room.name}`, u.side);
        break;
      case 'seal':
        for (const d of room.doors) if (M.doors[d]!.state !== 'destroyed') M.doors[d]!.state = 'sealed';
        this.event(`${who}: sealed the blast doors in ${room.name}`, 'def');
        break;
      case 'relock': {
        let n = 0;
        for (const d of M.doors)
          if (d.state === 'breached') {
            d.state = 'locked';
            d.breach = 0;
            n++;
          }
        this.event(`${who}: relocked ${n} forced door${n === 1 ? '' : 's'} from the security office`, 'def');
        break;
      }
      case 'sabotage':
        this.setPower(false);
        this.event('Generator sabotaged: blackout across the HQ', 'both');
        break;
      case 'restart':
        this.setPower(true);
        this.event('Generator restarted: power is back', 'both');
        break;
      case 'hack':
        this.hackT = 60;
        this.event(`${who}: hacked the camera feed (60 s)`, 'att');
        break;
    }
  }
  private setPower(on: boolean): void {
    this.power = on;
    // a blackout releases lockdowns (sealed doors need power) but ordinary locks stay locked (proposal, v1.3)
    if (!on) for (const d of this.map.doors) if (d.state === 'sealed') d.state = 'locked';
  }

  /* ---------- units ---------- */
  /** Settings in force for a unit right now (plan base + phase), with 'auto' resolved (spec/04 §4.1). */
  settings(u: Unit): Settings {
    const ph = u.plan.phases[Math.min(u.phase, u.plan.phases.length - 1)]!;
    const s: Settings = { ...AUTO, ...u.plan.base, ...ph.s };
    const w = u.weapons[u.wi];
    const F = w ? (FORMS[w.k] as Form) : null;
    const o = this.groups[u.group]?.order?.kind;
    const offensive = o === 'attack' || o === 'clear' || o === 'push' || o === 'seize' || o === 'move' || o === 'discover';
    const tough = u.lo.body === 'heavy' || (u.lo.body === 'armoured' && u.lo.L.kind === 'tool' && u.lo.L.k === 'shield');
    if (s.closer === 'auto') s.closer = F?.melee || (F && F.opt <= 6) ? 'close' : F && F.opt >= 14 ? 'back' : 'hold';
    if (s.farther === 'auto') s.farther = offensive ? 'cover' : 'wait';
    if (s.cover === 'auto') s.cover = F?.melee ? 'ignore' : tough ? 'handy' : 'prefer';
    if (s.focus === 'auto') s.focus = 'group';
    if (s.place === 'auto') {
      const r = roleOf(u.lo);
      s.place = r === 'medic' || r === 'engineer' ? 'middle' : r === 'shield' || r === 'breacher' || (F && F.opt <= 6) ? 'front' : F && F.opt >= 15 ? 'rear' : 'middle';
    }
    if (s.pursuit === 'auto') s.pursuit = 'room';
    if (s.spacing === 'auto') s.spacing = 'normal';
    if (s.tool === 'auto') s.tool = 'safe';
    return s;
  }
  private fallbackPct(u: Unit, s: Settings): number {
    return s.fallback === 'auto' ? autoFallback(u.lo) : s.fallback;
  }
  private band(u: Unit, s: Settings): [number, number] {
    if (s.dist !== 'auto') return BANDS[s.dist];
    const w = u.weapons[u.wi];
    return w ? bandOf(w.k) : [4, 10];
  }
  private trigger(u: Unit, t: Trigger): boolean {
    const near = u.vis.map((i) => this.units[i]!);
    switch (t.k) {
      case 'contact':
        return near.length > 0;
      case 'time':
        return u.phaseT >= t.v;
      case 'enemyWithin':
        return near.some((e) => dist(u, e) <= t.v);
      case 'hpBelow':
        return u.hp / u.maxHp < t.v / 100;
      case 'targetHpBelow': {
        const tg = this.units[u.target];
        return !!tg && tg.alive && tg.hp / tg.maxHp < t.v / 100;
      }
      case 'fewEnemies':
        return near.length > 0 && near.length <= t.v;
    }
  }

  private unitTick(u: Unit, dt: number): void {
    // status effects
    if (u.burnT > 0) {
      u.burnT -= dt;
      this.damage(u, u.burnDps * dt, 'plasma', null, true);
      if (!u.alive) return;
    }
    u.stun = Math.max(0, u.stun - dt);
    u.slow = Math.max(0, u.slow - dt);
    u.revealT = Math.max(0, u.revealT - dt);
    u.swapT = Math.max(0, u.swapT - dt);
    u.cd = Math.max(0, u.cd - dt);
    if (u.stun > 0) return;
    if (u.kind === 'turret') {
      if (!this.power) return;
      this.pickTarget(u, this.settings(u));
      this.fire(u, dt);
      return;
    }
    // phases
    if (u.vis.length) {
      u.noContactT = 0;
      u.phaseT += dt;
    } else {
      u.noContactT += dt;
      if (u.noContactT > 8 && u.phase > 0) {
        u.phase = 0;
        u.phaseT = 0;
      }
    }
    const ph = u.plan.phases[u.phase];
    if (ph?.next && u.phase < u.plan.phases.length - 1 && ph.next.some((t) => this.trigger(u, t))) {
      u.phase++;
      u.phaseT = 0;
      u.posT = 0;
    }
    u.thinkT -= dt;
    if (u.thinkT <= 0) {
      u.thinkT = 0.3;
      this.think(u);
    }
    if (u.channel) {
      this.channelTick(u, dt);
      if (u.channel) return;
    }
    this.move(u, dt);
    u.stillT = u.moving ? 0 : u.stillT + dt;
    this.fire(u, dt);
  }

  private think(u: Unit): void {
    const s = this.settings(u);
    u.s = s;
    const g = this.groups[u.group]!;
    // fall back when hurt (spec/04 §4.2 E): stay inside the order's area
    const fb = this.fallbackPct(u, s);
    u.fallingBack = u.vis.length > 0 && fb > 0 && u.hp / u.maxHp < fb / 100 && g.order?.kind !== 'retreat';
    this.pickTarget(u, s);
    this.pickWeapon(u, s);
    // healing (medkit / repair tool)
    const tool = toolOf(u.lo);
    if ((tool === 'medkit' || tool === 'repair') && !u.channel) {
      const synth = tool === 'repair';
      const hurt = this.members(g).filter((a) => a !== u && (synth ? BODIES[a.lo.body].repairOnly : !BODIES[a.lo.body].repairOnly) && a.hp / a.maxHp < 0.7 && dist(a, u) <= 1.6);
      const urgent = hurt.some((a) => a.hp / a.maxHp < 0.3);
      if (hurt.length && (s.tool === 'tool' || u.vis.length === 0 || urgent)) {
        const a = hurt.sort((p, q) => p.hp / p.maxHp - q.hp / q.maxHp)[0]!;
        u.channel = { kind: 'heal', target: a.id, prog: 0, need: 1e9 };
        return;
      }
    }
    if (g.order?.kind === 'breach' && g.actor === u.id && !u.vis.length) {
      this.breachTick(u, g);
      return;
    }
    u.posT -= 0.3;
    if (u.posT <= 0 || u.goal < 0) {
      u.posT = 1.0 + this.rng() * 0.3;
      this.chooseGoal(u, s, g);
    }
  }

  private pickTarget(u: Unit, s: Settings): void {
    const cands = u.vis.map((i) => this.units[i]!).filter((e) => e.alive && !e.retreated);
    if (!cands.length) {
      u.target = -1;
      return;
    }
    const maxR = Math.max(...u.weapons.map((w) => (u.kind === 'turret' ? TURRET_FORM.max : FORMS[w.k].max)), 1);
    const g = this.groups[u.group];
    const w = u.weapons[u.wi];
    const mode = s.target === 'auto' ? (w && ((FORMS[w.k] as Form).splash || (FORMS[w.k] as Form).cone) ? 'clusters' : 'auto') : s.target;
    let best = -1;
    let bs = -Infinity;
    const sr = this.splashOf(u);
    for (const e of cands) {
      const d = dist(u, e);
      let sc = -d * 0.08 - (d > maxR ? 5 : 0);
      // splash weapons skip targets standing next to a friend (or next to the shooter)
      if (sr > 0.3 && this.units.some((a) => a.alive && a.side === u.side && !a.retreated && Math.hypot(a.x - e.x, a.y - e.y) <= sr + 0.3)) sc -= 6;
      if (e.kind === 'turret') sc -= 0.8;
      const myType = w?.dmg ?? 'kinetic';
      const match = e.kind === 'soldier' ? thru(e.lo.armour, myType) : 1;
      const theirDps = Math.max(0, ...e.weapons.map((x) => formDps(x.k, x.dmg, u.kind === 'soldier' ? u.lo.armour : null, d)));
      switch (mode) {
        case 'nearest':
          sc -= d * 0.4;
          break;
        case 'dangerous':
          sc += theirDps * 0.12;
          break;
        case 'weakest':
          sc += (1 - e.hp / e.maxHp) * 3;
          break;
        case 'matchup':
          sc += match * 3;
          break;
        case 'clusters':
          sc += this.units.filter((o) => o.alive && o.side === e.side && o !== e && dist(o, e) <= 1.6).length * 1.2;
          break;
        case 'support':
          sc += ['medic', 'engineer', 'scout'].includes(roleOf(e.lo)) ? 3 : 0;
          break;
        case 'heavies':
          sc += e.lo.body === 'heavy' || e.lo.L.kind === 'both' ? 3 : 0;
          break;
        default:
          sc += theirDps * 0.08 + match * 1.5 + (1 - e.hp / e.maxHp) * 0.8;
      }
      if (s.focus === 'group' && g && e.id === g.focus) sc += 1.2;
      if (e.id === u.target) sc += 0.8;
      if (sc > bs) [best, bs] = [e.id, sc];
    }
    if (best !== u.target) u.aimT = 0;
    u.target = best;
  }

  private pickWeapon(u: Unit, s: Settings): void {
    if (u.weapons.length < 2) return;
    const ph = u.plan.phases[u.phase];
    let want = u.wi;
    const useIdx = ph?.use ? u.weapons.findIndex((w) => w.k === ph.use) : -1;
    if (useIdx >= 0) want = useIdx;
    else if (s.weapon === 'primary') want = 0;
    else if (s.weapon === 'secondary') want = 1;
    else {
      const tg = this.units[u.target];
      if (tg) {
        const d = dist(u, tg);
        const v = u.weapons.map((w) => formDps(w.k, w.dmg, tg.kind === 'soldier' ? tg.lo.armour : null, d));
        const bestI = v[0]! >= v[1]! ? 0 : 1;
        if (v[bestI]! > v[u.wi]! * 1.2) want = bestI;
      }
    }
    if (want !== u.wi) {
      u.wi = want;
      u.swapT = u.weapons[want]!.k === 'pistol' ? 0.2 : 0.5;
      u.aimT = 0;
      u.posT = 0;
    }
  }

  /** Allowed rooms for a unit's own positioning under the group's order (spec/04 §4.7). */
  private allowedRooms(u: Unit, g: Group, s: Settings): Set<number> | null {
    const o = g.order;
    const here = this.roomOf(u);
    if (!o) return new Set([here]);
    switch (o.kind) {
      case 'attack':
      case 'shadow':
      case 'escort':
        return null;
      case 'hold':
      case 'seize':
      case 'defend':
      case 'stop':
      case 'regroup':
      case 'fallback':
      case 'patrol':
      case 'action':
        return here === g.room ? new Set([g.room]) : new Set([here, g.room]);
      default: {
        const set = new Set([here]);
        if (g.room >= 0) set.add(g.room);
        if (s.pursuit === 'order' && g.room >= 0) for (const n of this.map.rooms[g.room]!.nbrs) set.add(n);
        return set;
      }
    }
  }

  /** Picks a goal cell: a fighting position when enemies are in sight, else the group's slot (spec/04 §4.8). */
  private chooseGoal(u: Unit, s: Settings, g: Group): void {
    const M = this.map;
    const o = g.order;
    if (o?.kind === 'retreat') {
      const e = M.rooms[g.room];
      const exit = e?.gateOut.slice().sort((a, b) => dist(u, { x: M.cx(a), y: M.cy(a) }) - dist(u, { x: M.cx(b), y: M.cy(b) }))[0];
      if (exit !== undefined) this.setGoal(u, exit);
      return;
    }
    const enemies = u.vis.map((i) => this.units[i]!).filter((e) => e.alive);
    // enemies in the same room are heard even when pillars or shelves hide them: go and find them
    if (!enemies.length) {
      const here = this.roomOf(u);
      const heard = here >= 0 ? this.units.filter((e) => e.alive && !e.retreated && e.side !== u.side && e.kind === 'soldier' && this.roomOf(e) === here) : [];
      if (heard.length) {
        // close in until they show up (stealth fields only hide beyond 3 cells)
        const near = heard.sort((p, q) => dist(u, p) - dist(u, q))[0]!;
        const cell = this.cellToward(u, near, 2.5);
        if (cell >= 0) {
          this.setGoal(u, cell);
          return;
        }
      }
    }
    const engaged = enemies.length > 0 && !(o?.kind === 'move' && s.pursuit === 'room' && this.roomOf(u) !== g.room && enemies.every((e) => this.roomOf(e) !== this.roomOf(u)));
    if (engaged || u.fallingBack) {
      const cell = this.combatCell(u, s, g, enemies);
      if (cell >= 0) {
        this.setGoal(u, cell);
        return;
      }
    }
    // attack: close on the target group
    if (o && (o.kind === 'attack' || o.kind === 'shadow') && g.room < 0) {
      const tg = this.groups[o.group!];
      const near = tg
        ? this.members(tg)
            .filter((e) => this.seen[g.side].has(e.id))
            .sort((a, b) => dist(u, a) - dist(u, b))[0]
        : undefined;
      if (near) {
        const [lo, hi] = this.band(u, s);
        const want = o.kind === 'shadow' ? BODIES[u.lo.body].sight - 2 : Math.max(lo, Math.min(hi, (lo + hi) / 2));
        const cell = this.cellToward(u, near, want);
        if (cell >= 0) this.setGoal(u, cell);
        return;
      }
    }
    // order slot (only under an order: idle attackers wait outside)
    if (o && g.room >= 0) {
      if (g.slotRoom !== g.room || !g.slots.has(u.id)) this.assignSlots(g);
      const slot = g.slots.get(u.id);
      if (slot !== undefined) this.setGoal(u, slot);
    }
  }

  /** A free cell at about `want` cells from the target, on this side of it, that can see it. */
  private cellToward(u: Unit, tg: Unit, want: number): number {
    const M = this.map;
    const d = dist(u, tg);
    if (d <= want + 0.5 && M.los(u.x, u.y, tg.x, tg.y)) return M.cellAt(u.x, u.y);
    const path = M.path(M.cellAt(u.x, u.y), M.cellAt(tg.x, tg.y), (i) => this.canEnterRoom(u.side, M.room[i]!), undefined, 4000);
    if (!path) return -1;
    for (const c of path) if (dist({ x: M.cx(c), y: M.cy(c) }, tg) <= want && M.los(M.cx(c), M.cy(c), tg.x, tg.y)) return c;
    return path[Math.max(0, path.length - 2)]!;
  }

  private combatCell(u: Unit, s: Settings, g: Group, enemies: Unit[]): number {
    const M = this.map;
    const allowed = this.allowedRooms(u, g, s);
    const tg = this.units[u.target] ?? enemies[0];
    const near = enemies.sort((a, b) => dist(u, a) - dist(u, b)).slice(0, 3);
    const [lo0, hi] = this.band(u, s);
    const lo = s.closer === 'close' ? 0 : lo0;
    const coverW = { ignore: 0, handy: 0.8, prefer: 1.6, must: 3, auto: 1.2 }[s.cover];
    const cx = Math.floor(u.x);
    const cy = Math.floor(u.y);
    const R = 5;
    const mates = this.members(g).filter((a) => a !== u);
    const centre = this.groupCentre(g);
    const curD = tg ? dist(u, tg) : 0;
    const splashR = this.splashOf(u);
    let best = -1;
    let bs = -Infinity;
    for (let y = cy - R; y <= cy + R; y++)
      for (let x = cx - R; x <= cx + R; x++) {
        if (x < 0 || y < 0 || x >= M.W || y >= M.H) continue;
        const i = y * M.W + x;
        if (M.blocked[i]) continue;
        const r = M.room[i]!;
        if (allowed && !allowed.has(r)) continue;
        if (!this.canEnterRoom(u.side, r)) continue;
        if (r === -1 && u.side === 'att' && !M.exterior[i]) continue;
        const px = x + 0.5;
        const py = y + 0.5;
        const travel = Math.hypot(px - u.x, py - u.y);
        let sc = -travel * 0.18;
        if (tg) {
          const d = Math.hypot(px - tg.x, py - tg.y);
          if (splashR > 0.3 && d < splashR + 1.5) sc -= (splashR + 1.5 - d) * 2;
          if (u.fallingBack) sc += d * 0.5;
          else {
            if (d < lo) sc -= (lo - d) * (s.closer === 'back' ? 1.2 : s.closer === 'hold' ? 0.3 : 0.6);
            if (d > hi) sc -= (d - hi) * (s.farther === 'wait' ? 0.2 : 0.9);
            if (s.farther === 'wait' && d < curD - 0.5 && curD > hi) sc -= 1.5;
          }
          const see = M.los(px, py, tg.x, tg.y);
          if (see && !u.fallingBack) sc += 2.5;
        }
        for (const e of near) {
          if (!M.los(px, py, e.x, e.y)) {
            if (u.fallingBack) sc += 1.5;
            continue;
          }
          const c = M.coverAgainst(e.x, e.y, px, py);
          sc -= (c === 2 ? 0.25 : c === 1 ? 0.6 : 1) * (0.6 + coverW * 0.4);
          sc += c * coverW * 0.5;
        }
        // cohesion and spacing
        const dc = Math.hypot(px - centre.x, py - centre.y);
        if (dc > 7) sc -= (dc - 7) * 0.3;
        if (tg) {
          const fwd = Math.hypot(centre.x - tg.x, centre.y - tg.y) - Math.hypot(px - tg.x, py - tg.y);
          sc += s.place === 'front' ? fwd * 0.15 : s.place === 'rear' ? -fwd * 0.15 : 0;
        }
        const sp = s.spacing === 'spread' ? 2.2 : s.spacing === 'tight' ? 0.9 : 1.4;
        for (const a of mates) {
          const da = Math.hypot(px - M.cx(a.goal >= 0 ? a.goal : M.cellAt(a.x, a.y)), py - M.cy(a.goal >= 0 ? a.goal : M.cellAt(a.x, a.y)));
          if (da < sp) sc -= (sp - da) * 1.5;
        }
        if (M.cover[i] === 1) sc -= 0.2;
        if (sc > bs) [best, bs] = [i, sc];
      }
    return best;
  }

  /** Spreads the group over the target room: front units deep in, rear units near the entrance (D78). */
  private assignSlots(g: Group): void {
    const M = this.map;
    g.slots.clear();
    g.slotRoom = g.room;
    const room = M.rooms[g.room];
    if (!room) return;
    const m = this.members(g);
    const c = this.groupCentre(g);
    // entrance: the door of the target room nearest to the group
    let ex = room.cx;
    let ey = room.cy;
    let bd = Infinity;
    for (const di of room.doors) {
      const D = M.doors[di]!;
      const x = (D.p0[0] + D.p1[0]) / 2;
      const y = (D.p0[1] + D.p1[1]) / 2;
      const d = dist(c, { x, y });
      if (d < bd) [ex, ey, bd] = [x, y, d];
    }
    if (room.gateOut.length && room.t === 'entry' && g.side === 'att') {
      const gx = M.cx(room.gateOut[0]!);
      const gy = M.cy(room.gateOut[0]!);
      if (dist(c, { x: gx, y: gy }) < bd) [ex, ey] = [gx, gy];
    }
    const free = M.freeCells(g.room);
    const taken = new Set<number>();
    for (const og of this.groups) if (og !== g && og.side === g.side && og.slotRoom === g.room) for (const v of og.slots.values()) taken.add(v);
    const coverScore = (i: number) => {
      let s = 0;
      for (let d = 0; d < 4; d++) {
        const j = M.step(i, d);
        if (j >= 0 && M.cover[j] === 2) s += 0.6;
      }
      return s;
    };
    const order = m
      .map((u) => ({ u, p: this.settings(u).place }))
      .sort((a, b) => ({ front: 0, middle: 1, rear: 2, auto: 1 })[a.p] - ({ front: 0, middle: 1, rear: 2, auto: 1 })[b.p]);
    const depth = (i: number) => Math.hypot(M.cx(i) - ex, M.cy(i) - ey);
    const maxDepth = Math.max(1, ...free.map(depth));
    order.forEach(({ u, p }, k) => {
      const wantDepth = p === 'front' ? maxDepth * 0.8 : p === 'rear' ? 1.5 : maxDepth * 0.45;
      let best = -1;
      let bs = -Infinity;
      for (const i of free) {
        if (taken.has(i)) continue;
        let near = 0;
        for (const t of taken) if (Math.hypot(M.cx(t) - M.cx(i), M.cy(t) - M.cy(i)) < 1.5) near++;
        const sc = -Math.abs(depth(i) - wantDepth) * 0.7 + coverScore(i) - near * 1.2 - k * 0;
        if (sc > bs) [best, bs] = [i, sc];
      }
      if (best < 0) best = free[k % Math.max(1, free.length)] ?? -1;
      if (best >= 0) {
        taken.add(best);
        g.slots.set(u.id, best);
      }
    });
  }

  private setGoal(u: Unit, cell: number): void {
    if (cell === u.goal && u.path.length) return;
    const M = this.map;
    const from = M.cellAt(u.x, u.y);
    u.goal = cell;
    if (from === cell) {
      u.path = [];
      return;
    }
    const g = this.groups[u.group]!;
    const near = Math.hypot(M.cx(cell) - u.x, M.cy(cell) - u.y) < 8;
    const p = M.path(from, cell, (i) => this.canEnterRoom(u.side, M.room[i]!) && (M.room[i] !== -1 || u.side === 'att'), undefined, near ? 800 : 5000, u.side);
    if (!p) {
      u.path = [];
      u.waitT += 1;
      u.posT = 2;
      g.reason = u.side === 'att' ? 'locked door in the way: drop the group on the door to breach it' : 'no route';
      return;
    }
    u.path = p;
    u.pathI = 1;
  }

  private move(u: Unit, dt: number): void {
    const M = this.map;
    u.moving = false;
    // heavy weapons stand still to fire (one weapon at a time, spec/03 §4.3)
    const w = u.weapons[u.wi];
    const F = w ? (FORMS[w.k] as Form) : null;
    const g = this.groups[u.group]!;
    const tg = this.units[u.target];
    const canShoot = tg && tg.alive && F && dist(u, tg) <= F.max;
    if (canShoot && F && (F.aim || F.spin || F.hands === 2 || F.lob) && g.order?.kind !== 'retreat' && !u.fallingBack) return;
    if (u.pathI >= u.path.length) {
      // retreat: leave through the gate (D14)
      if (g.order?.kind === 'retreat') {
        const c = M.cellAt(u.x, u.y);
        if (c >= 0 && M.room[c] === -1) {
          u.retreated = true;
          this.event(`${g.name}: a unit left the HQ`, 'att');
        }
      }
      return;
    }
    const next = u.path[u.pathI]!;
    const cur = M.cellAt(u.x, u.y);
    // a closed door on the way: wait (attackers breach only when ordered, D105; defenders pass locked doors)
    if (cur !== next) {
      const door = this.doorBetween(cur, next);
      const D = door >= 0 ? M.doors[door]! : null;
      if (D && !doorOpen(D.state) && !(u.side === 'def' && D.state === 'locked')) {
        u.waitT += dt;
        g.reason = u.side === 'def' ? 'sealed door' : 'locked door: drop the group on it to breach';
        u.path = [];
        return;
      }
    }
    let sp = BODIES[u.lo.body].speed * (u.lo.rear === 'exo' ? 1.1 : 1) * (u.lo.L.kind === 'tool' && u.lo.L.k === 'shield' ? 0.9 : 1);
    sp *= this.pace;
    if (u.slow > 0) sp *= 0.7;
    const r = this.roomOf(u);
    if (r >= 0 && M.rooms[r]!.mods.includes('cluttered')) sp *= 0.85;
    const tx = M.cx(next);
    const ty = M.cy(next);
    const dx = tx - u.x;
    const dy = ty - u.y;
    const d = Math.hypot(dx, dy);
    const stepLen = sp * dt;
    if (d <= stepLen) {
      u.x = tx;
      u.y = ty;
      u.pathI++;
    } else {
      u.x += (dx / d) * stepLen;
      u.y += (dy / d) * stepLen;
    }
    if (!canShoot) u.face = Math.atan2(dy, dx);
    u.moving = true;
    u.waitT = 0;
  }
  /** The group's breacher walks to the door and forces it (D105). */
  private breachTick(u: Unit, g: Group): void {
    const M = this.map;
    const D = M.doors[g.order?.door ?? -1];
    if (!D || doorOpen(D.state) || u.channel) return;
    const side = g.room;
    const cells = D.gate ? (side < 0 ? D.cellsB : D.cellsA) : side === D.b ? D.cellsB : D.cellsA;
    const here = M.cellAt(u.x, u.y);
    if (cells.includes(here)) {
      const busy = this.units[D.breaker];
      if (busy && busy !== u && busy.alive && busy.channel?.door === D.idx) return;
      D.breaker = u.id;
      u.channel = { kind: 'breach', door: D.idx, prog: 0, need: this.breachTime(u, D.idx) };
      return;
    }
    const target = cells.slice().sort((a, b) => dist(u, { x: M.cx(a), y: M.cy(a) }) - dist(u, { x: M.cx(b), y: M.cy(b) }))[0];
    if (target !== undefined) this.setGoal(u, target);
  }
  /** Breaching time (D92): anyone 10 s, breaching tool 4 s (and it destroys the door); sealed or blast doors ×2, Reinforced ×2. */
  breachTime(u: Unit, door: number): number {
    const M = this.map;
    const D = M.doors[door]!;
    const rooms = [D.a, D.b].filter((r) => r >= 0).map((r) => M.rooms[r]!);
    const tool = toolOf(u.lo) === 'breacher';
    let t = tool ? 4 : 10;
    if (D.state === 'sealed' || rooms.some((r) => r.fn === 'vestibule')) t *= 2;
    if (rooms.some((r) => r.mods.includes('reinforced'))) t *= 2;
    return t / (BODIES[u.lo.body].toolSpeed ?? 1);
  }
  private doorBetween(a: number, b: number): number {
    const M = this.map;
    for (let d = 0; d < 4; d++) if (M.step(a, d) === b) return M.doorOn(a, d);
    // diagonal: check both orthogonal routes
    for (let d = 0; d < 4; d++) {
      const s = M.step(a, d);
      if (s < 0) continue;
      for (let e = 0; e < 4; e++) if (M.step(s, e) === b) {
        const d1 = M.doorOn(a, d);
        if (d1 >= 0) return d1;
        const d2 = M.doorOn(s, e);
        if (d2 >= 0) return d2;
      }
    }
    return -1;
  }

  private channelTick(u: Unit, dt: number): void {
    const ch = u.channel!;
    // damage interrupts (spec/05 §4.8): no progress within 1 s of a hit
    if (this.t - u.lastHitT < 1) return;
    if (ch.kind === 'heal') {
      const a = this.units[ch.target!];
      if (!a || !a.alive || a.hp >= a.maxHp * 0.95 || dist(a, u) > 1.8) {
        u.channel = null;
        return;
      }
      a.hp = Math.min(a.maxHp, a.hp + 15 * this.pace * dt * (BODIES[u.lo.body].toolSpeed ?? 1));
      u.face = Math.atan2(a.y - u.y, a.x - u.x);
      return;
    }
    if (ch.kind === 'breach') {
      const D = this.map.doors[ch.door!]!;
      u.channel = ch; // progress lives on the door, so a fallen breacher's work is kept
      if (doorOpen(D.state)) {
        u.channel = null;
        return;
      }
      D.breach += dt / ch.need;
      if (D.breach < 1) return;
      u.channel = null;
      D.breaker = -1;
      const tool = toolOf(u.lo) === 'breacher';
      D.state = tool ? 'destroyed' : 'breached';
      const where = D.gate ? 'the entrance (' + this.map.rooms[D.a]!.name + ')' : 'a door';
      this.event(`${this.groups[u.group]?.name ?? 'Attackers'}: ${tool ? 'blew open' : 'forced'} ${where}${tool ? ' (destroyed)' : ''}`, 'att');
      this.event(`Attackers ${tool ? 'destroyed' : 'forced'} ${where}${D.gate ? '' : ' near ' + this.map.rooms[D.a]!.name}`, 'def');
      u.goal = -1;
      return;
    }
    ch.prog += dt;
    if (ch.prog < ch.need) return;
    u.channel = null;
    if (ch.action && this.actionPossible(ch.action, this.roomOf(u))) this.finishAction(u, ch.action);
  }

  /* ---------- combat (spec/03 §4.3) ---------- */
  /** Splash radius of the unit's current weapon (0 for none). */
  private splashOf(u: Unit): number {
    const w = u.weapons[u.wi];
    if (!w) return 0;
    const F: Form = u.kind === 'turret' ? TURRET_FORM : FORMS[w.k];
    const n = (w.dmg === 'explosive' ? 1 : 0) + (F.splash ?? 0);
    return n ? Math.min(2.2, n * 0.9 + 0.2) : 0;
  }
  private fire(u: Unit, dt: number): void {
    const tg = this.units[u.target];
    if (!tg || !tg.alive || tg.retreated || u.swapT > 0) return;
    const w = u.weapons[u.wi];
    if (!w) return;
    const F: Form = u.kind === 'turret' ? TURRET_FORM : FORMS[w.k];
    const d = dist(u, tg);
    if (d > F.max) return;
    const M = this.map;
    if (!F.lob && !M.los(u.x, u.y, tg.x, tg.y)) return;
    u.face = Math.atan2(tg.y - u.y, tg.x - u.x);
    if (F.aim && u.aimT < F.aim) {
      u.aimT += dt;
      return;
    }
    if (F.spin && u.aimT < F.spin) {
      u.aimT += dt;
      return;
    }
    if (u.cd > 0) return;
    const splashR = Math.min(2.2, ((w.dmg === 'explosive' ? 1 : 0) + (F.splash ?? 0)) * 0.9 + 0.2);
    if (splashR > 0.3 && this.units.some((a) => a.alive && a.side === u.side && !a.retreated && Math.hypot(a.x - tg.x, a.y - tg.y) <= splashR + 0.3)) {
      // too close to fire safely: strike with the weapon's butt instead
      if (d <= 1.6 && u.kind === 'soldier') {
        u.cd = 1;
        const hit = this.rng() < 0.7;
        if (hit) this.damage(tg, 8, 'kinetic', u);
        this.shots.push({ x0: u.x, y0: u.y, x1: tg.x, y1: tg.y, t: this.t, type: 'kinetic', hit, splash: 0, side: u.side, form: 'butt' });
      }
      return;
    }
    u.cd = 1 / F.rate;
    u.revealT = 2;
    const type = w.dmg;
    let p = u.kind === 'turret' ? (d > F.opt ? F.acc * (1 - 0.65 * ((d - F.opt) / Math.max(1, F.max - F.opt))) : F.acc) : hitChance(w.k, d, type);
    if (u.moving) p *= 0.8;
    // home advantage (v1.4, proposal): defenders settled in a room for 4 s aim 25 % better
    if (u.side === 'def' && u.kind === 'soldier' && u.stillT > 4) p = Math.min(1, p * 1.25);
    const cov = F.lob ? 0 : M.coverAgainst(u.x, u.y, tg.x, tg.y);
    if (cov === 2) p *= COVER.hard;
    else if (cov === 1 && type !== 'kinetic') p *= COVER.soft;
    // riot shield: blocks 80 % of frontal shots
    if (tg.kind === 'soldier' && tg.lo.L.kind === 'tool' && tg.lo.L.k === 'shield') {
      const a = Math.atan2(u.y - tg.y, u.x - tg.x);
      let da = Math.abs(a - tg.face);
      if (da > Math.PI) da = 2 * Math.PI - da;
      if (da < Math.PI / 2) p *= 0.2;
    }
    if (this.power && u.kind === 'soldier' && u.side === 'att' && this.roomOf(u) >= 0 && this.map.rooms[this.roomOf(u)]!.fn === 'killcorr') p *= 0.85;
    const pellets = F.pellets ?? 1;
    const raw = DMG_INFO[type].raw;
    const targets = F.cone ? this.units.filter((e) => e.alive && e.side !== u.side && dist(u, e) <= F.max && Math.abs(angDiff(Math.atan2(e.y - u.y, e.x - u.x), u.face)) < 0.45) : [tg];
    let anyHit = false;
    for (const e of targets) {
      let hits = 0;
      for (let k = 0; k < pellets; k++) if (this.rng() < p) hits++;
      if (!hits) continue;
      anyHit = true;
      const dmg = F.dmg * hits * raw;
      this.damage(e, dmg, type, u);
      if (F.suppress) e.slow = 1;
      if (F.stagger) e.stun = Math.max(e.stun, F.stagger);
    }
    // explosive / launcher splash
    const splash = (type === 'explosive' ? 1 : 0) + (F.splash ?? 0);
    let sx = tg.x;
    let sy = tg.y;
    if (!anyHit && splash) {
      const a = this.rng() * Math.PI * 2;
      sx += Math.cos(a) * 1.2;
      sy += Math.sin(a) * 1.2;
    }
    if (splash) {
      const R = Math.min(2.2, splash * 0.9 + 0.2);
      for (const e of this.units) {
        if (!e.alive || e === tg || e.retreated) continue;
        const de = Math.hypot(e.x - sx, e.y - sy);
        if (de > R) continue;
        this.damage(e, F.dmg * raw * 0.5, type, u);
      }
      if (F.breaks) this.breakCover(sx, sy, R);
      else if (splash >= 2) this.breakCover(sx, sy, R, false);
    }
    this.shots.push({ x0: u.x, y0: u.y, x1: anyHit || !splash ? tg.x : sx, y1: anyHit || !splash ? tg.y : sy, t: this.t, type, hit: anyHit, splash, side: u.side, form: u.kind === 'turret' ? 'turret' : w.k });
  }
  private breakCover(x: number, y: number, R: number, doors = true): void {
    const M = this.map;
    for (const f of M.fixtures) {
      if (f.destroyed || f.cover === 0 || Math.hypot(f.x - x, f.y - y) > R) continue;
      f.destroyed = true;
      f.cover = 1;
      M.cover[f.cell] = 1;
      M.blocked[f.cell] = 0;
    }
    for (const D of M.doors) {
      if (!doors || D.state === 'destroyed') continue;
      const mx = (D.p0[0] + D.p1[0]) / 2;
      const my = (D.p0[1] + D.p1[1]) / 2;
      if (Math.hypot(mx - x, my - y) <= R + 0.5) {
        D.state = 'destroyed';
        this.event('A door was blown apart', 'both');
      }
    }
  }

  damage(e: Unit, amount: number, type: DmgType, src: Unit | null, dot = false): void {
    if (!e.alive) return;
    let a = amount * this.pace * (e.kind === 'soldier' ? thru(e.lo.armour, type) : 1);
    if (!dot) e.lastHitT = this.t;
    if (e.shield > 0 && !dot) {
      const toShield = Math.min(e.shield, a * (type === 'ion' ? 2 : 1));
      e.shield -= toShield;
      a -= toShield / (type === 'ion' ? 2 : 1);
    }
    e.hp -= a;
    if (src && !dot) {
      const m = e.kind === 'soldier' ? thru(e.lo.armour, type) : 1;
      this.hits.push({ x: e.x, y: e.y, a: amount * this.pace * m, type, t: this.t, side: src.side, target: e.id, group: src.group, mult: m, sx: src.x, sy: src.y, form: src.kind === 'turret' ? 'turret' : (src.weapons[src.wi]?.k ?? 'rifle') });
    }
    if (!dot && type === 'plasma') {
      e.burnT = 3;
      e.burnDps = Math.max(e.burnDps * (e.burnT > 0 ? 1 : 0), amount * ((DMG_INFO.plasma.burn ?? 0) / DMG_INFO.plasma.raw));
    }
    if (!dot && type === 'ion') {
      const electronic = e.kind === 'turret' || BODIES[e.lo.body].electronic;
      if (e.kind === 'soldier' && BODIES[e.lo.body].electronic) e.stun = Math.max(e.stun, 1);
      e.ionAcc += a;
      if (electronic && e.ionAcc >= 40) {
        e.ionAcc -= 40;
        e.stun = Math.max(e.stun, 3);
      }
    }
    if (src && e.kind === 'soldier' && e.target < 0 && !e.vis.includes(src.id) && this.map.los(e.x, e.y, src.x, src.y)) e.vis.push(src.id);
    if (e.hp <= 0) {
      e.hp = 0;
      e.alive = false;
      e.channel = null;
      const g = this.groups[e.group];
      if (e.kind === 'turret') this.event('A turret was destroyed', 'both');
      else if (g) {
        const left = this.members(g).length;
        if (!left) this.event(`${g.name} was wiped out`, 'both');
      }
    }
  }

  /** Med packs and shield generators (spec/03 §4.7). */
  private support(dt: number): void {
    const live = this.units.filter((u) => u.alive && !u.retreated && u.kind === 'soldier');
    for (const u of live) {
      u.shieldMax = 0;
    }
    for (const c of live) {
      if (c.lo.rear === 'shieldgen') for (const a of live) if (a.side === c.side && dist(a, c) <= 3) a.shieldMax = 40;
      if (c.lo.rear === 'medpack') for (const a of live) if (a.side === c.side && a.group === c.group && dist(a, c) <= 4 && !BODIES[a.lo.body].repairOnly) a.hp = Math.min(a.maxHp, a.hp + 2 * dt);
    }
    for (const u of live) {
      if (u.shieldMax === 0) u.shield = 0;
      else if (this.t - u.lastHitT > 3) u.shield = Math.min(u.shieldMax, u.shield + 5 * dt);
    }
  }

  /* ---------- win / lose (D13, D14) ---------- */
  private captureTick(dt: number): void {
    const core = this.map.coreRoom;
    let a = 0;
    let d = 0;
    for (const u of this.units) {
      if (!u.alive || u.retreated || u.kind !== 'soldier') continue;
      if (this.roomOf(u) !== core) continue;
      if (u.side === 'att') a++;
      else d++;
    }
    const before = this.capture;
    if (a && !d) this.capture = Math.min(1, this.capture + dt / HOLD_TIME);
    else if (d && !a) this.capture = Math.max(0, this.capture - dt / (HOLD_TIME * 3));
    if (before === 0 && this.capture > 0) this.event('Attackers are seizing the command room', 'both');
    if (this.capture >= 1) {
      this.outcome = 'captured';
      this.event('The command room is taken: planet captured', 'both');
      return;
    }
    const attLeft = this.units.some((u) => u.side === 'att' && u.alive && !u.retreated);
    if (!attLeft) {
      this.outcome = 'repelled';
      this.event('No attackers left inside: the HQ holds', 'both');
      return;
    }
    if (this.t >= this.timerMax) {
      this.outcome = 'timer_expired';
      this.event("Time's up: defender reinforcements arrive", 'both');
    }
  }

  /** Result for L8 (spec/05 §5). */
  result() {
    return {
      outcome: this.outcome,
      elapsed: this.t,
      retreated: this.units.filter((u) => u.side === 'att' && u.retreated).map((u) => ({ typeId: u.typeId, hp: u.hp })),
      survivingDefenders: this.units.filter((u) => u.side === 'def' && u.kind === 'soldier' && u.alive).map((u) => ({ typeId: u.typeId, hp: u.hp })),
      discoveredRooms: [...this.discovered].reduce((s, v) => s + v, 0),
    };
  }
}

export const angDiff = (a: number, b: number): number => {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
};
export type { Room };
