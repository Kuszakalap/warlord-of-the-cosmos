/**
 * HQ builder rules (`spec/05_hq_battle.md` §4.4–4.6): deal, reroll, placement check, door rule,
 * checklist, power, and the Balanced AI builder. Pure logic, deterministic from the seed.
 */
import { rng, pick, type Rng } from '@/shared/rng';
import {
  ANG,
  CORR,
  ENTRIES,
  FN,
  FX_META,
  K,
  MOD_BY_TYPE,
  POOL,
  RULES,
  SHAPES,
  baseShape,
  dx,
  dy,
  fn,
  params,
  type BlockFn,
  type Cell,
  type FxKey,
  type ModKey,
  type ShapeKind,
  type ShapeParams,
  type StructType,
} from './hqCatalog';

export * from './hqCatalog';

export interface GateEdge {
  x: number;
  y: number;
  /** Direction the gate faces (0 up, 1 right, 2 down, 3 left). */
  d: number;
}
export interface Fixture {
  k: FxKey;
  x: number;
  y: number;
  a: number;
}
export interface RotData {
  cells: Cell[];
  gate: GateEdge[];
  fx: Fixture[];
  anchor: Cell;
  edge: Cell[];
  w: number;
  h: number;
}
export interface Block {
  id: string;
  fn: string;
  kind: ShapeKind;
  p: ShapeParams;
  cells: Cell[];
  gate: GateEdge[];
  fx: Fixture[];
  mods: ModKey[];
  /** Guaranteed set member (D30). */
  g: boolean;
  _rot: (RotData | undefined)[];
}
export interface Placement {
  rot: number;
  ox: number;
  oy: number;
}
export interface HQState {
  seed: number;
  set: Block[];
  rerolls: number;
  rr: number;
  placed: Map<string, Placement>;
  /** Cell key → block id. */
  occ: Map<string, string>;
  /** Cells right outside entry gates (must stay free). */
  gateOut: Set<string>;
  adj: Map<string, Set<string>>;
  /** Closed optional doors, as pair keys. */
  closed: Set<string>;
  byId: Map<string, Block>;
  uid: { n: number };
}
export type Adj = Map<string, Set<string>>;
export interface Contact {
  x: number;
  y: number;
  d: number;
}
export type CheckResult =
  | { ok: false; why: string }
  | { ok: true; con: Map<string, Contact[]>; nb: string[]; edges: number; adj?: Adj };

/* ---------- blocks ---------- */
function makeBlock(r: Rng, uid: { n: number }, fnKey: string, guaranteed: boolean): Block {
  const F = fn(fnKey);
  const kind = pick(r, F.sh);
  const base = baseShape(kind);
  const p = F.pp ? F.pp(r, kind) : CORR[kind] ? params(r, kind) : params(r, kind, F.sz);
  const cells = SHAPES[base](p);
  const gate: GateEdge[] = [];
  if (F.g) {
    const x0 = Math.floor((p.w - F.g) / 2);
    for (let x = x0; x < x0 + F.g; x++) gate.push({ x, y: 0, d: 0 });
  }
  const fx = placeFixtures(r, cells, F, gate, p);
  const mods: ModKey[] = (F.force ?? []).slice();
  const roll = r();
  const n = roll < 0.5 ? 0 : roll < 0.85 ? 1 : 2;
  const allowed = MOD_BY_TYPE[F.t].filter((m) => !mods.includes(m));
  if (F.often && r() < 0.6 && !mods.includes(F.often)) mods.push(F.often);
  while (mods.length < n + (F.force ?? []).length && allowed.length) {
    const m = allowed.splice(Math.floor(r() * allowed.length), 1)[0]!;
    if (!mods.includes(m)) mods.push(m);
  }
  return { id: 'b' + ++uid.n, fn: fnKey, kind, p, cells, gate, fx, mods, g: guaranteed, _rot: [] };
}

function placeFixtures(r: Rng, cells: Cell[], F: BlockFn, gate: GateEdge[], p: ShapeParams): Fixture[] {
  const set = new Set(cells.map(([x, y]) => K(x, y)));
  const inside = (x: number, y: number) => set.has(K(x, y));
  const free = new Set(set);
  const out: Fixture[] = [];
  const outs = ([x, y]: Cell) => [0, 1, 2, 3].filter((d) => !inside(x + dx(d), y + dy(d)));
  const gateSet = new Set(gate.map((e) => K(e.x, e.y)));
  const ck = (c: Cell) => K(c[0], c[1]);
  for (const [key, cnt, at] of F.fx) {
    const n = typeof cnt === 'function' ? cnt(cells.length) : cnt;
    const def = FX_META[key] as { wall?: boolean };
    for (let i = 0; i < n; i++) {
      let pool: Cell[];
      if (at === 'gate') pool = cells.filter((c) => gateSet.has(ck(c)));
      else if (at === 'end') pool = cells.filter((c) => c[0] === p.w - 1);
      else if (at === 'center') {
        const cx = (p.w - 1) / 2;
        const cy = (p.h - 1) / 2;
        pool = cells
          .slice()
          .sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy))
          .slice(0, 1);
      } else if (def.wall) pool = cells.filter((c) => outs(c).length && !gateSet.has(ck(c)));
      else {
        pool = cells.filter((c) => !outs(c).length);
        if (pool.filter((c) => free.has(ck(c))).length === 0) pool = cells.filter((c) => !gateSet.has(ck(c)));
      }
      pool = pool.filter((c) => free.has(ck(c)));
      if (!pool.length) pool = cells.filter((c) => free.has(ck(c)));
      if (!pool.length) break;
      const c = pick(r, pool);
      free.delete(ck(c));
      let a = pick(r, [0, Math.PI / 2]);
      if (at === 'gate') a = ANG[0];
      else if (at === 'end') a = ANG[1];
      else if (def.wall) {
        const ds = outs(c).filter((d) => !(d === 0 && gateSet.has(ck(c))));
        if (ds.length) a = ANG[pick(r, ds) as 0 | 1 | 2 | 3];
      }
      out.push({ k: key, x: c[0] + 0.5, y: c[1] + 0.5, a });
    }
  }
  return out;
}

/** Block geometry at a rotation (0–3, quarter turns clockwise), normalised to start at (0, 0). Cached. */
export function rotData(b: Block, rot: number): RotData {
  const cached = b._rot[rot];
  if (cached) return cached;
  let cells: Cell[] = b.cells.map((c) => [c[0], c[1]]);
  let gate = b.gate.map((e) => ({ ...e }));
  let fx = b.fx.map((f) => ({ ...f }));
  for (let i = 0; i < rot; i++) {
    cells = cells.map(([x, y]) => [-y - 1, x]);
    gate = gate.map((e) => ({ x: -e.y - 1, y: e.x, d: (e.d + 1) % 4 }));
    fx = fx.map((f) => ({ ...f, x: -f.y, y: f.x, a: f.a + Math.PI / 2 }));
    const mx = Math.min(...cells.map((c) => c[0]));
    const my = Math.min(...cells.map((c) => c[1]));
    cells = cells.map(([x, y]) => [x - mx, y - my]);
    gate = gate.map((e) => ({ ...e, x: e.x - mx, y: e.y - my }));
    fx = fx.map((f) => ({ ...f, x: f.x - mx, y: f.y - my }));
  }
  const cx = cells.reduce((s, c) => s + c[0] + 0.5, 0) / cells.length;
  const cy = cells.reduce((s, c) => s + c[1] + 0.5, 0) / cells.length;
  const anchor = cells.slice().sort((a, b) => Math.hypot(a[0] + 0.5 - cx, a[1] + 0.5 - cy) - Math.hypot(b[0] + 0.5 - cx, b[1] + 0.5 - cy))[0]!;
  const set = new Set(cells.map((c) => K(c[0], c[1])));
  const edge = cells.filter(([x, y]) => [0, 1, 2, 3].some((d) => !set.has(K(x + dx(d), y + dy(d)))));
  const R: RotData = { cells, gate, fx, anchor, edge, w: Math.max(...cells.map((c) => c[0])) + 1, h: Math.max(...cells.map((c) => c[1])) + 1 };
  b._rot[rot] = R;
  return R;
}

/* ---------- deal and reroll (D26, D29, D30) ---------- */
export function deal(seed: number, uid: { n: number } = { n: 0 }): Block[] {
  const r = rng(seed * 7919 + 17);
  const out: Block[] = [];
  out.push(makeBlock(r, uid, pick(r, ['gate', 'hangar']), true));
  out.push(makeBlock(r, uid, pick(r, ENTRIES), true));
  out.push(makeBlock(r, uid, 'command', true));
  for (const n of ['generator', 'security', 'lifesupport']) out.push(makeBlock(r, uid, n, true));
  for (let i = 0; i < RULES.CORRIDORS; i++) out.push(makeBlock(r, uid, 'corridor', true));
  // defenders deploy from barracks (D99): every set has one
  out.push(makeBlock(r, uid, 'barracks', true));
  const cnt: Record<string, number> = {};
  while (out.length < RULES.SET_SIZE) {
    const f = pick(r, POOL);
    if ((cnt[f] ?? 0) >= 2) continue;
    cnt[f] = (cnt[f] ?? 0) + 1;
    out.push(makeBlock(r, uid, f, false));
  }
  return out;
}

export function newState(seed: number): HQState {
  const uid = { n: 0 };
  const st: HQState = {
    seed,
    set: deal(seed, uid),
    rerolls: RULES.REROLLS,
    rr: 0,
    placed: new Map(),
    occ: new Map(),
    gateOut: new Set(),
    adj: new Map(),
    closed: new Set(),
    byId: new Map(),
    uid,
  };
  st.set.forEach((b) => st.byId.set(b.id, b));
  return st;
}

export function reroll(st: HQState, ids: string[]): boolean {
  if (st.rerolls <= 0 || !ids.length) return false;
  const r = rng(st.seed * 31 + ++st.rr * 1013);
  const cnt: Record<string, number> = {};
  st.set.forEach((b) => {
    if (!ids.includes(b.id)) cnt[b.fn] = (cnt[b.fn] ?? 0) + 1;
  });
  st.set = st.set.map((b) => {
    if (!ids.includes(b.id) || st.placed.has(b.id)) return b;
    let f = b.fn;
    if (fn(b.fn).t === 'entry') f = pick(r, ENTRIES);
    else if (!b.g) {
      let tries = 0;
      do f = pick(r, POOL);
      while ((cnt[f] ?? 0) >= 2 && ++tries < 50);
    }
    cnt[f] = (cnt[f] ?? 0) + 1;
    const nb = makeBlock(r, st.uid, f, b.g);
    st.byId.delete(b.id);
    st.byId.set(nb.id, nb);
    return nb;
  });
  st.rerolls--;
  return true;
}

/* ---------- geometry ---------- */
export const blockOf = (st: HQState, id: string): Block => {
  const b = st.byId.get(id);
  if (!b) throw new Error('Unknown block ' + id);
  return b;
};
export const typeOf = (st: HQState, id: string): StructType => fn(blockOf(st, id).fn).t;
const isPass = (t: StructType) => t === 'corridor' || t === 'connector';
export const pk = (a: string, b: string): string => (a < b ? a + '|' + b : b + '|' + a);
export const worldCells = (b: Block, rot: number, ox: number, oy: number): Cell[] => rotData(b, rot).cells.map(([x, y]) => [x + ox, y + oy]);

function contactsOf(occ: Map<string, string>, cells: Cell[], selfId: string): Map<string, Contact[]> {
  const m = new Map<string, Contact[]>();
  for (const [x, y] of cells)
    for (let d = 0; d < 4; d++) {
      const o = occ.get(K(x + dx(d), y + dy(d)));
      if (o && o !== selfId) {
        let l = m.get(o);
        if (!l) m.set(o, (l = []));
        l.push({ x, y, d });
      }
    }
  return m;
}
function runs(edges: Contact[]): Contact[][] {
  const g = new Map<string, { pos: number; e: Contact }[]>();
  for (const e of edges) {
    const h = e.d === 0 || e.d === 2;
    const line = h ? (e.d === 0 ? e.y : e.y + 1) : e.d === 3 ? e.x : e.x + 1;
    const key = (h ? 'h' : 'v') + line + ':' + e.d;
    let l = g.get(key);
    if (!l) g.set(key, (l = []));
    l.push({ pos: h ? e.x : e.y, e });
  }
  const res: Contact[][] = [];
  for (const arr of g.values()) {
    arr.sort((a, b) => a.pos - b.pos);
    let cur = [arr[0]!];
    for (let i = 1; i < arr.length; i++) {
      if (arr[i]!.pos === cur[cur.length - 1]!.pos + 1) cur.push(arr[i]!);
      else {
        res.push(cur.map((a) => a.e));
        cur = [arr[i]!];
      }
    }
    res.push(cur.map((a) => a.e));
  }
  return res;
}
const doorRun = (edges: Contact[]): Contact[] | null => {
  const rs = runs(edges)
    .filter((r) => r.length >= RULES.DOOR)
    .sort((a, b) => b.length - a.length);
  return rs[0] ?? null;
};

/* ---------- graph and door rule (D15) ---------- */
function hasPass(st: HQState, id: string, adj: Adj) {
  for (const n of adj.get(id) ?? []) if (isPass(typeOf(st, n))) return true;
  return false;
}
const passCount = (st: HQState, id: string, adj: Adj) => {
  let n = 0;
  for (const x of adj.get(id) ?? []) if (isPass(typeOf(st, x))) n++;
  return n;
};
export function isChoice(st: HQState, a: string, b: string, adj: Adj = st.adj): boolean {
  const pa = isPass(typeOf(st, a));
  const pb = isPass(typeOf(st, b));
  if (pa === pb) return false;
  return passCount(st, pa ? b : a, adj) >= 2;
}
export function isOptional(st: HQState, a: string, b: string, adj: Adj = st.adj): boolean {
  const ta = typeOf(st, a);
  const tb = typeOf(st, b);
  if (isPass(ta) || isPass(tb)) return isChoice(st, a, b, adj);
  return hasPass(st, a, adj) && hasPass(st, b, adj);
}
export function isOpen(st: HQState, a: string, b: string, adj: Adj = st.adj): boolean {
  return !(st.closed.has(pk(a, b)) && isOptional(st, a, b, adj));
}
export function bfs(st: HQState, starts: string[], adj: Adj = st.adj): Map<string, number> {
  const dist = new Map<string, number>();
  const q: string[] = [];
  for (const s of starts) {
    if (adj.has(s) || st.placed.has(s)) {
      dist.set(s, 0);
      q.push(s);
    }
  }
  while (q.length) {
    const u = q.shift()!;
    for (const v of adj.get(u) ?? []) {
      if (dist.has(v) || !isOpen(st, u, v, adj)) continue;
      dist.set(v, dist.get(u)! + 1);
      q.push(v);
    }
  }
  return dist;
}
export const placedOf = (st: HQState, t: StructType): string[] => [...st.placed.keys()].filter((id) => typeOf(st, id) === t);
function invWhy(st: HQState, adj: Adj): string | null {
  const ids = [...adj.keys()];
  const core = ids.find((id) => typeOf(st, id) === 'core');
  const ents = ids.filter((id) => typeOf(st, id) === 'entry');
  for (const e of ents) {
    const dist = bfs(st, [e], adj);
    if (core) {
      const d = dist.get(core);
      if (d !== undefined && d < RULES.CORE_MIN) return `The command room must stay at least ${RULES.CORE_MIN} doors from every entry`;
    }
    for (const f of ents) {
      if (f <= e) continue;
      const d = dist.get(f);
      if (d !== undefined && d - 1 < RULES.ENTRY_GAP) return `There must be at least ${RULES.ENTRY_GAP} rooms between two entries`;
    }
  }
  return null;
}
function gateCentre(b: Block, rot: number, ox: number, oy: number): [number, number] {
  const g = rotData(b, rot).gate;
  return [g.reduce((s, e) => s + e.x + 0.5, 0) / g.length + ox, g.reduce((s, e) => s + e.y + 0.5, 0) / g.length + oy];
}

/* ---------- placement check (D20, D21, D24) ---------- */
export function check(st: HQState, b: Block, rot: number, ox: number, oy: number, full = true): CheckResult {
  const R = rotData(b, rot);
  const cw: Cell[] = R.cells.map(([x, y]) => [x + ox, y + oy]);
  const F = fn(b.fn);
  const P = RULES.PLOT;
  for (const [x, y] of cw) if (x < 0 || y < 0 || x >= P.w || y >= P.h) return { ok: false, why: `Outside the HQ plot (${P.w} × ${P.h} cells)` };
  for (const [x, y] of cw) {
    const k = K(x, y);
    if (st.occ.has(k)) return { ok: false, why: 'Overlaps another block' };
    if (st.gateOut.has(k)) return { ok: false, why: 'Blocks an entry gate: entries must open to the outside' };
  }
  if (F.t === 'entry')
    for (const e of R.gate) if (st.occ.has(K(e.x + ox + dx(e.d), e.y + oy + dy(e.d)))) return { ok: false, why: 'This entry gate would open into another block' };
  if (st.placed.size === 0)
    return F.t === 'entry' ? { ok: true, con: new Map(), nb: [], edges: 0 } : { ok: false, why: 'Start with an entry: the HQ grows inward from its entries' };
  if (F.t === 'entry') {
    const [gx, gy] = gateCentre(b, rot, ox, oy);
    for (const [id, pl] of st.placed) {
      if (typeOf(st, id) !== 'entry') continue;
      const [hx, hy] = gateCentre(blockOf(st, id), pl.rot, pl.ox, pl.oy);
      if (Math.hypot(gx - hx, gy - hy) < RULES.GATE_SPACING) return { ok: false, why: `Entry gates must be at least ${RULES.GATE_SPACING} cells apart` };
    }
  }
  const con = contactsOf(st.occ, cw, b.id);
  const nb: string[] = [];
  let edges = 0;
  for (const [o, es] of con) {
    edges += es.length;
    if (doorRun(es)) nb.push(o);
  }
  if (!nb.length) return { ok: false, why: 'Must share at least 2 cells of wall with a placed block (room for one door)' };
  const adj: Adj = new Map(st.adj);
  for (const o of nb) adj.set(o, new Set([...(adj.get(o) ?? []), b.id]));
  adj.set(b.id, new Set(nb));
  const iw = invWhy(st, adj);
  if (iw) return { ok: false, why: iw };
  if (full && enclosesGate(st, b, cw)) return { ok: false, why: 'Would wall in an entry gate: it must stay open to the outside' };
  return { ok: true, con, nb, edges, adj };
}
export function place(st: HQState, b: Block, rot: number, ox: number, oy: number): CheckResult {
  const c = check(st, b, rot, ox, oy);
  if (!c.ok) return c;
  st.placed.set(b.id, { rot, ox, oy });
  rebuild(st);
  return c;
}
export function unplace(st: HQState, id: string): void {
  st.placed.delete(id);
  rebuild(st);
  // keep what is left in one piece where a closed door is all that splits it (2026-12-11)
  const all = [...st.placed.keys()];
  if (!all.length) return;
  for (let guard = 0; guard < 50; guard++) {
    const reach = bfs(st, [all[0]!]);
    if (reach.size === all.length) return;
    let opened = false;
    for (const key of [...st.closed]) {
      const [a, b] = key.split('|') as [string, string];
      if (!st.placed.has(a) || !st.placed.has(b) || reach.has(a) === reach.has(b)) continue;
      st.closed.delete(key);
      opened = true;
      break;
    }
    if (!opened) return; // a real gap: the removed block was the only link, and the checklist says so
  }
}
function rebuild(st: HQState): void {
  st.occ.clear();
  st.gateOut.clear();
  st.adj.clear();
  for (const [id, pl] of st.placed) {
    for (const [x, y] of worldCells(blockOf(st, id), pl.rot, pl.ox, pl.oy)) st.occ.set(K(x, y), id);
    st.adj.set(id, new Set());
  }
  for (const [id, pl] of st.placed) {
    const b = blockOf(st, id);
    const R = rotData(b, pl.rot);
    for (const e of R.gate) st.gateOut.add(K(e.x + pl.ox + dx(e.d), e.y + pl.oy + dy(e.d)));
    for (const [o, es] of contactsOf(st.occ, worldCells(b, pl.rot, pl.ox, pl.oy), id))
      if (doorRun(es)) {
        st.adj.get(id)!.add(o);
        st.adj.get(o)!.add(id);
      }
  }
}
export function toggleDoor(st: HQState, a: string, b: string): { ok: boolean; why?: string } {
  const key = pk(a, b);
  if (!isOptional(st, a, b)) return { ok: false, why: 'This door is automatic' };
  if (st.closed.has(key)) {
    st.closed.delete(key);
    const iw = invWhy(st, st.adj);
    if (iw) {
      st.closed.add(key);
      return { ok: false, why: 'Opening it would break a rule: ' + iw.charAt(0).toLowerCase() + iw.slice(1) };
    }
  } else {
    if (isChoice(st, a, b)) {
      const room = isPass(typeOf(st, a)) ? b : a;
      let open = 0;
      for (const x of st.adj.get(room) ?? []) if (isPass(typeOf(st, x)) && isOpen(st, room, x)) open++;
      if (open <= 1) return { ok: false, why: 'Keep at least one connection from this room to a corridor or connector' };
    }
    st.closed.add(key);
    // the HQ must stay in one piece, so every entry keeps a way to the command room (2026-12-11)
    const all = [...st.placed.keys()];
    const reach = bfs(st, [all[0]!]);
    if (reach.size < all.length) {
      st.closed.delete(key);
      const cut = all.filter((id) => !reach.has(id));
      const names = [...new Set(cut.map((id) => fn(blockOf(st, id).fn).n))].slice(0, 3).join(', ');
      return { ok: false, why: `Closing it would cut ${names} off from the rest of the HQ: every entry needs a way to the command room` };
    }
  }
  return { ok: true };
}

export interface Door {
  a: string;
  b: string;
  /** Optional (can be toggled by the builder). */
  opt: boolean;
  choice: boolean;
  open: boolean;
  /** End points of the door opening in cell coordinates. */
  p0: [number, number];
  p1: [number, number];
  /** Direction from a's side. */
  d: number;
  /** The 2 wall edges of the opening, on block a's cells. */
  edges: Contact[];
}
export function doors(st: HQState): Door[] {
  const out: Door[] = [];
  for (const [a, set] of st.adj)
    for (const b of set) {
      if (a > b) continue;
      const pa = st.placed.get(a)!;
      const ba = blockOf(st, a);
      const es = contactsOf(new Map([...st.occ].filter(([, v]) => v === b)), worldCells(ba, pa.rot, pa.ox, pa.oy), a).get(b)!;
      const run = doorRun(es)!;
      const s = Math.floor((run.length - RULES.DOOR) / 2);
      const de = run.slice(s, s + RULES.DOOR);
      const seg = (e: Contact): [number, number][] => {
        const x = e.x;
        const y = e.y;
        const segs: [number, number][][] = [
          [
            [x, y],
            [x + 1, y],
          ],
          [
            [x + 1, y],
            [x + 1, y + 1],
          ],
          [
            [x, y + 1],
            [x + 1, y + 1],
          ],
          [
            [x, y],
            [x, y + 1],
          ],
        ];
        return segs[e.d]!;
      };
      const pts = [...seg(de[0]!), ...seg(de[de.length - 1]!)].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
      const opt = isOptional(st, a, b);
      out.push({
        a,
        b,
        opt,
        choice: isChoice(st, a, b),
        open: !opt || !st.closed.has(pk(a, b)),
        p0: pts[0]!,
        p1: pts[pts.length - 1]!,
        d: de[0]!.d,
        edges: de.map((e) => ({ ...e })),
      });
    }
  return out;
}

function enclosesGate(st: HQState, b: Block, cw: Cell[]): boolean {
  const ks = cw.map(([x, y]) => K(x, y));
  for (const k of ks) st.occ.set(k, b.id);
  let bad = false;
  for (const id of st.placed.keys())
    if (typeOf(st, id) === 'entry' && !gateOutside(st, id)) {
      bad = true;
      break;
    }
  for (const k of ks) st.occ.delete(k);
  return bad;
}

/* ---------- checklist (D14, D21, D25, D31) ---------- */
export function gateOutside(st: HQState, id: string): boolean {
  const pl = st.placed.get(id)!;
  const R = rotData(blockOf(st, id), pl.rot);
  let x0 = 1e9;
  let y0 = 1e9;
  let x1 = -1e9;
  let y1 = -1e9;
  for (const k of st.occ.keys()) {
    const [x, y] = k.split(',').map(Number) as [number, number];
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  for (const e of R.gate) {
    const sx = e.x + pl.ox + dx(e.d);
    const sy = e.y + pl.oy + dy(e.d);
    const seen = new Set([K(sx, sy)]);
    const q: Cell[] = [[sx, sy]];
    let out = false;
    while (q.length && !out) {
      const [x, y] = q.pop()!;
      if (x <= x0 || x >= x1 || y <= y0 || y >= y1) {
        out = true;
        break;
      }
      for (let d = 0; d < 4; d++) {
        const nx = x + dx(d);
        const ny = y + dy(d);
        const k = K(nx, ny);
        if (!seen.has(k) && !st.occ.has(k)) {
          seen.add(k);
          q.push([nx, ny]);
        }
      }
    }
    if (!out) return false;
  }
  return true;
}
export interface CheckItem {
  t: string;
  ok: boolean;
  v?: string;
}
export function checklist(st: HQState): { items: CheckItem[]; ok: boolean } {
  const ents = placedOf(st, 'entry');
  const core = placedOf(st, 'core')[0];
  const all = [...st.placed.keys()];
  const reachAll = ents.length > 0 && ents.every((e) => bfs(st, [e]).size === all.length);
  let coreD: number | null = null;
  if (core && ents.length) coreD = Math.min(...ents.map((e) => bfs(st, [e]).get(core) ?? Infinity));
  const nets = ['generator', 'security', 'lifesupport'].filter((f) => all.some((id) => blockOf(st, id).fn === f)).length;
  let g: number | null = null;
  if (ents.length === 2) {
    const d = bfs(st, [ents[0]!]).get(ents[1]!);
    g = d === undefined ? Infinity : d - 1;
  }
  const items: CheckItem[] = [
    { t: 'All blocks used', ok: st.placed.size === st.set.length, v: `${st.placed.size}/${st.set.length}` },
    { t: 'Both entries placed', ok: ents.length === st.set.filter((b) => fn(b.fn).t === 'entry').length, v: `${ents.length}/2` },
    { t: 'Every entry gate opens to the outside', ok: ents.length > 0 && ents.every((e) => gateOutside(st, e)) },
    { t: 'One connected HQ: every block reachable from every entry', ok: reachAll },
    {
      t: `At least ${RULES.ENTRY_GAP} rooms between the entries`,
      ok: g !== null && g !== Infinity && g >= RULES.ENTRY_GAP,
      v: g === null ? '' : g === Infinity ? 'not linked' : `${g} rooms`,
    },
    {
      t: `Command room at least ${RULES.CORE_MIN} doors from every entry`,
      ok: coreD !== null && coreD !== Infinity && coreD >= RULES.CORE_MIN,
      v: coreD === null ? 'not placed' : coreD === Infinity ? 'cut off' : `${coreD} doors`,
    },
    { t: 'Power, security and life-support rooms placed', ok: nets === 3, v: `${nets}/3` },
  ];
  return { items, ok: items.every((i) => i.ok) };
}
export function powered(st: HQState): Set<string> {
  const gens = [...st.placed.keys()].filter((id) => blockOf(st, id).fn === 'generator');
  const d = bfs(st, gens);
  const p = new Set<string>();
  for (const [id, v] of d) if (v <= RULES.POWER_REACH) p.add(id);
  return p;
}

/* ---------- Balanced AI builder (D27, D32, D41) ---------- */
type Role = 'entry' | 'core' | 'inner' | 'def' | 'pass' | 'net' | 'util';
export const ROLE = (b: Block): Role => {
  const F = fn(b.fn);
  if (F.t === 'entry') return 'entry';
  if (F.t === 'core') return 'core';
  if (['saferoom', 'medbay', 'armory'].includes(b.fn)) return 'inner';
  if (F.t === 'corridor' || F.t === 'connector') return F.cat === 'Defensive' ? 'def' : 'pass';
  if (F.cat === 'Defensive') return 'def';
  if (F.t === 'network') return 'net';
  return 'util';
};
interface Cand {
  rot: number;
  ox: number;
  oy: number;
  nb: string[];
  edges: number;
  adj: Adj;
  s?: number;
}
function candidates(st: HQState, b: Block): Cand[] {
  const front = new Set<string>();
  for (const k of st.occ.keys()) {
    const [x, y] = k.split(',').map(Number) as [number, number];
    for (let d = 0; d < 4; d++) {
      const kk = K(x + dx(d), y + dy(d));
      if (!st.occ.has(kk) && !st.gateOut.has(kk)) front.add(kk);
    }
  }
  const seen = new Set<string>();
  const out: Cand[] = [];
  for (let rot = 0; rot < 4; rot++) {
    const R = rotData(b, rot);
    for (const fk of front) {
      const [fx, fy] = fk.split(',').map(Number) as [number, number];
      for (const [cx, cy] of R.edge) {
        const ox = fx - cx;
        const oy = fy - cy;
        const key = rot + '|' + ox + '|' + oy;
        if (seen.has(key)) continue;
        seen.add(key);
        const c = check(st, b, rot, ox, oy, false);
        if (c.ok) out.push({ rot, ox, oy, nb: c.nb, edges: c.edges, adj: c.adj! });
      }
    }
  }
  return out;
}
export interface AIBuild {
  st: HQState;
  steps: { id: string; rot: number; ox: number; oy: number }[];
  dealt: Block[];
  rerollsUsed: number;
}
/* ---------- AI builder personalities (D27; Balanced only until 2026-12-06, now all six, `spec/05` §4.6) ---------- */
export type PersonalityKey = 'balanced' | 'fortress' | 'labyrinth' | 'bunker' | 'ambusher' | 'engineer';
export interface Personality {
  n: string;
  note: string;
  /** Preferred door distance from the entries per role: [target, weight]. */
  want: Partial<Record<Role, [number, number]>>;
  /** Special rooms (command room, network rooms): per door of depth, per wall shared with the HQ, per wall left outside. */
  deep: number;
  enclose: number;
  exposed: number;
  /** Other rooms: bonus per wall they share with a special room (walling it in). */
  wrap: number;
  /** Network rooms close to the command room (negative: spread out). */
  cluster: number;
  /** Stay compact: penalty per cell from the footprint's centre. */
  compact: number;
  /** Utility and defensive rooms opening onto corridors (side rooms for flanking). */
  sideRooms: number;
  /** Close every optional door it can afterwards (chokepoints, longer routes). */
  closeDoors: boolean;
  /** Workshop next to the network rooms. */
  workshop: number;
}
export const PERSONALITIES: Record<PersonalityKey, Personality> = {
  balanced: { n: 'Balanced', note: 'Special rooms deep and walled in by other rooms; defences behind the entries.', want: { def: [1.5, 2], pass: [2, 1], util: [3, 1] }, deep: 1.5, enclose: 0.5, exposed: 0.4, wrap: 0.6, cluster: 1, compact: 0.03, sideRooms: 0, closeDoors: false, workshop: 0 },
  fortress: { n: 'Fortress', note: 'Defensive rooms right behind the entries and on every route; optional doors closed into chokepoints.', want: { def: [1, 3], pass: [2, 1], util: [3, 1] }, deep: 1.2, enclose: 0.4, exposed: 0.35, wrap: 0.5, cluster: 1, compact: 0.03, sideRooms: 0, closeDoors: true, workshop: 0 },
  labyrinth: { n: 'Labyrinth', note: 'Long winding routes, the command room as deep as it gets, special rooms spread out; optional doors closed.', want: { pass: [4, 1.5], def: [2, 1], util: [3, 0.5] }, deep: 2.5, enclose: 0.3, exposed: 0.3, wrap: 0.3, cluster: -0.6, compact: 0, sideRooms: 0, closeDoors: true, workshop: 0 },
  bunker: { n: 'Bunker', note: 'Compact and deep: network rooms, med bay and armory packed round the command room.', want: { def: [1.5, 1], pass: [2, 0.5], util: [2.5, 0.5] }, deep: 1, enclose: 0.8, exposed: 0.6, wrap: 0.9, cluster: 2, compact: 0.15, sideRooms: 0, closeDoors: false, workshop: 0 },
  ambusher: { n: 'Ambusher', note: 'Side rooms opening onto corridors for flanking; every optional door kept open.', want: { def: [2, 1], pass: [2.5, 1], util: [2.5, 0.5] }, deep: 1.2, enclose: 0.4, exposed: 0.35, wrap: 0.4, cluster: 0.5, compact: 0.03, sideRooms: 1.5, closeDoors: false, workshop: 0 },
  engineer: { n: 'Engineer', note: 'Network first: generator, security office and life support deep, guarded and together; workshop beside them.', want: { def: [2, 1.5], pass: [2, 1], util: [3, 0.5] }, deep: 2, enclose: 0.6, exposed: 0.5, wrap: 0.7, cluster: 1.6, compact: 0.05, sideRooms: 0, closeDoors: false, workshop: 2 },
};
// placement weights for walling in special rooms (tried stronger values 2026-12-06: no measurable gain, see spec/05 §4.16)
const WRAP_K = 0.5;
const EXPO_K = 1;
const UTIL_LATE = false;
export const PERSONALITY_KEYS = Object.keys(PERSONALITIES) as PersonalityKey[];
/** Command room and network rooms: the ones attackers want (highlighted in battle, 2026-12-06). */
export const isSpecialFn = (f: string): boolean => fn(f).t === 'core' || ['generator', 'security', 'lifesupport'].includes(f);

/** Walls of a block's cells: [shared with another block, left outside]. */
function wallCount(st: HQState, cells: Cell[], self: string): [number, number] {
  const own = new Set(cells.map(([x, y]) => K(x, y)));
  let shared = 0;
  let out = 0;
  for (const [x, y] of cells)
    for (let d = 0; d < 4; d++) {
      const k = K(x + dx(d), y + dy(d));
      if (own.has(k)) continue;
      const o = st.occ.get(k);
      if (o && o !== self) shared++;
      else out++;
    }
  return [shared, out];
}
/** How well a finished HQ protects its special rooms: depth from the entries, outer-wall share (lower is better). */
export function protection(st: HQState): { depth: number; outer: number; coreDepth: number } {
  const ents = placedOf(st, 'entry');
  const dE = bfs(st, ents);
  let depth = 0;
  let n = 0;
  let sh = 0;
  let out = 0;
  let coreDepth = 0;
  for (const [id, pl] of st.placed) {
    const b = blockOf(st, id);
    if (!isSpecialFn(b.fn)) continue;
    const dd = dE.get(id) ?? 0;
    depth += dd;
    n++;
    if (fn(b.fn).t === 'core') coreDepth = dd;
    const [a, o] = wallCount(st, worldCells(b, pl.rot, pl.ox, pl.oy), id);
    sh += a;
    out += o;
  }
  return { depth: n ? depth / n : 0, outer: sh + out ? out / (sh + out) : 0, coreDepth };
}

/** AI builder (D27): same rules and set as the player; the personality only changes priorities. Tries a few seeded variants and keeps the best. */
export function aiBuild(seed: number, pers: PersonalityKey = 'balanced', tries = 1): AIBuild {
  let best: AIBuild | null = null;
  let bs = -Infinity;
  for (let k = 0; k < tries; k++) {
    const res = aiBuildOnce(seed, pers, k);
    if (!checklist(res.st).ok) continue;
    const p = protection(res.st);
    const P = PERSONALITIES[pers];
    const sc = p.depth * (P.deep > 2 ? 1.5 : 1) - 8 * p.outer + (pers === 'labyrinth' ? p.coreDepth : 0);
    if (sc > bs) [best, bs] = [res, sc];
  }
  return best ?? aiBuildOnce(seed, pers, 0);
}
function aiBuildOnce(seed: number, pers: PersonalityKey, variant: number): AIBuild {
  const P = PERSONALITIES[pers];
  const st = newState(seed);
  const r = rng(seed * 97 + 5 + variant * 7919);
  const steps: AIBuild['steps'] = [];
  for (let k = 0; k < RULES.REROLLS; k++) {
    const seen: Record<string, boolean> = {};
    const marks: string[] = [];
    for (const b of st.set) {
      if (b.g) continue;
      if (seen[b.fn]) marks.push(b.id);
      seen[b.fn] = true;
    }
    if (!marks.length) break;
    reroll(st, marks);
  }
  const dealt = st.set.slice();
  const ents = st.set.filter((b) => fn(b.fn).t === 'entry').sort((a, b) => b.cells.length - a.cells.length);
  const first = ents[0]!;
  const fx0 = Math.floor((RULES.PLOT.w - rotData(first, 0).w) / 2);
  place(st, first, 0, fx0, 0);
  steps.push({ id: first.id, rot: 0, ox: fx0, oy: 0 });
  const order: Record<string, number> = { pass: 1, def: 2, net: 3, util: 3, inner: 5, entry: 9, core: 9 };
  const special = (id: string) => isSpecialFn(blockOf(st, id).fn);
  let guard = 0;
  while (st.placed.size < st.set.length && guard++ < 200) {
    const left = st.set.filter((b) => !st.placed.has(b.id));
    const core = left.find((b) => fn(b.fn).t === 'core');
    const entB = left.find((b) => fn(b.fn).t === 'entry');
    const prefs: Block[] = [];
    if (entB && st.placed.size >= Math.ceil(st.set.length / 3)) prefs.push(entB);
    if (core && !entB) prefs.push(core);
    // network rooms wait for the command room when they should sit around it
    const pool = left.filter((x) => ROLE(x) !== 'entry' && ROLE(x) !== 'core' && (ROLE(x) !== 'inner' || !core) && !(ROLE(x) === 'net' && core && P.cluster > 0));
    // with UTIL_LATE, utility rooms wait until the special rooms are down, so they can wall them in
    const ord = (x: Block) => (UTIL_LATE && ROLE(x) === 'util' && (core || entB) ? 6 : order[ROLE(x)]!);
    pool.sort((x, y) => ord(x) - ord(y) || y.cells.length - x.cells.length);
    // after the command room: network rooms first, so the rest can wall them in
    if (!core && P.cluster > 0) pool.sort((x, y) => (ROLE(x) === 'net' ? 0 : 1) - (ROLE(y) === 'net' ? 0 : 1));
    prefs.push(...pool, ...left);
    let b: Block | null = null;
    let cands: Cand[] = [];
    const dE0 = bfs(st, placedOf(st, 'entry'));
    for (const x of new Set(prefs)) {
      cands = candidates(st, x);
      if (x === core && st.placed.size < st.set.length - 3) cands = cands.filter((c) => Math.min(...c.nb.map((n) => dE0.get(n) ?? 0)) + 1 >= RULES.CORE_PREF);
      const coreP = placedOf(st, 'core')[0];
      if (coreP && cands.length) {
        const cd = (adj: Adj) =>
          Math.min(
            ...[...adj.keys()]
              .filter((id) => typeOf(st, id) === 'entry')
              .map((e) => bfs(st, [e], adj).get(coreP) ?? 99),
          );
        const now = cd(st.adj);
        const keep = cands.filter((c) => cd(c.adj) >= Math.min(now, RULES.CORE_PREF));
        if (keep.length) cands = keep;
      }
      if (cands.length) {
        b = x;
        break;
      }
    }
    if (!b) break;
    const entIds = placedOf(st, 'entry');
    const dE = bfs(st, entIds);
    const coreId = placedOf(st, 'core')[0];
    const dC = coreId ? bfs(st, [coreId]) : null;
    const role = ROLE(b);
    // footprint centre (compactness)
    let fxs = 0;
    let fys = 0;
    for (const k of st.occ.keys()) {
      const [x, y] = k.split(',').map(Number) as [number, number];
      fxs += x;
      fys += y;
    }
    const fcx = fxs / Math.max(1, st.occ.size);
    const fcy = fys / Math.max(1, st.occ.size);
    const isSp = isSpecialFn(b.fn);
    for (const c of cands) {
      const nd = Math.min(...c.nb.map((n) => dE.get(n) ?? 20)) + 1;
      const cw = worldCells(b, c.rot, c.ox, c.oy);
      let s = 0.45 * c.edges + r() * 0.6;
      if (entB && role !== 'entry' && role !== 'core') s += (role === 'pass' ? 1.6 : 0.8) * nd;
      else if (role === 'entry') {
        const far = Math.min(...c.nb.map((n) => dE.get(n) ?? 0));
        s += 3 * far - 0.3 * c.edges;
      } else if (role === 'core') s += 4 * nd;
      else if (role === 'net') {
        s += P.deep * nd;
        if (dC) s -= P.cluster * Math.min(...c.nb.map((n) => dC.get(n) ?? 20));
      } else if (role === 'inner' && dC) s -= 3 * Math.min(...c.nb.map((n) => dC.get(n) ?? 20));
      else {
        const w = P.want[role];
        if (w) s -= w[1] * Math.abs(nd - w[0]);
      }
      if (isSp && !entB) {
        // special rooms: walled in by the HQ rather than on the outer wall
        const [sh, out] = wallCount(st, cw, b.id);
        s += P.enclose * sh - P.exposed * EXPO_K * out;
      } else if (!isSp && role !== 'entry') {
        // other rooms: cover the special rooms' outer walls; side rooms open onto corridors
        let wrapE = 0;
        let passE = 0;
        for (const [o, n] of contactsOf(st.occ, cw, b.id)) {
          if (special(o)) wrapE += n.length;
          if (isPass(typeOf(st, o))) passE += n.length;
        }
        s += P.wrap * wrapE * WRAP_K;
        if ((role === 'util' || role === 'def') && passE) s += P.sideRooms;
        if (b.fn === 'workshop' && P.workshop) for (const o of c.nb) if (ROLE(blockOf(st, o)) === 'net') s += P.workshop;
      }
      if (P.compact) {
        const ccx = cw.reduce((a, [x]) => a + x, 0) / cw.length;
        const ccy = cw.reduce((a, [, y]) => a + y, 0) / cw.length;
        s -= P.compact * Math.hypot(ccx - fcx, ccy - fcy);
      }
      c.s = s;
    }
    cands.sort((x, y) => y.s! - x.s!);
    const best = cands.find((c) => !enclosesGate(st, b, worldCells(b, c.rot, c.ox, c.oy)));
    if (!best) continue;
    place(st, b, best.rot, best.ox, best.oy);
    steps.push({ id: b.id, rot: best.rot, ox: best.ox, oy: best.oy });
  }
  // chokepoints and longer routes: close every optional door the rules allow
  if (P.closeDoors)
    for (const d of doors(st)) {
      if (!d.opt || st.closed.has(pk(d.a, d.b))) continue;
      // the door toggle checks the depth rules; the full checklist also needs one connected HQ
      if (toggleDoor(st, d.a, d.b).ok && !checklist(st).ok) toggleDoor(st, d.a, d.b);
    }
  return { st, steps, dealt, rerollsUsed: RULES.REROLLS - st.rerolls };
}

/* ---------- layout JSON (Confirm HQ → battle) ---------- */
export interface LayoutBlock {
  id: string;
  fn: string;
  shape: ShapeKind;
  params: ShapeParams;
  rot: number;
  x: number;
  y: number;
  mods: ModKey[];
  cells: Cell[];
  gate: GateEdge[];
  fx: Fixture[];
}
export interface Layout {
  seed: number;
  blocks: LayoutBlock[];
  closedDoors: string[];
}
/** Exports the placed HQ (unrotated block data + placement) so it can be rebuilt exactly. */
export function exportLayout(st: HQState): Layout {
  return {
    seed: st.seed,
    blocks: [...st.placed].map(([id, p]) => {
      const b = blockOf(st, id);
      return { id, fn: b.fn, shape: b.kind, params: b.p, rot: p.rot, x: p.ox, y: p.oy, mods: b.mods, cells: b.cells, gate: b.gate, fx: b.fx };
    }),
    closedDoors: [...st.closed],
  };
}
/** Rebuilds a state from a layout (inverse of `exportLayout`). */
export function importLayout(L: Layout): HQState {
  const st: HQState = {
    seed: L.seed,
    set: [],
    rerolls: 0,
    rr: 0,
    placed: new Map(),
    occ: new Map(),
    gateOut: new Set(),
    adj: new Map(),
    closed: new Set(L.closedDoors),
    byId: new Map(),
    uid: { n: 0 },
  };
  for (const lb of L.blocks) {
    const b: Block = { id: lb.id, fn: lb.fn, kind: lb.shape, p: lb.params, cells: lb.cells, gate: lb.gate, fx: lb.fx, mods: lb.mods, g: false, _rot: [] };
    st.set.push(b);
    st.byId.set(b.id, b);
    st.placed.set(b.id, { rot: lb.rot, ox: lb.x, oy: lb.y });
  }
  rebuild(st);
  return st;
}
/** Builds an HQ for the battle: the Balanced AI's build for `seed`. */
/** AI-built HQ. The apps use 3 tries (best of three variants: about 1/4 less outer wall round the special rooms). */
export const aiHQ = (seed: number, pers: PersonalityKey = 'balanced', tries = 1): HQState => aiBuild(seed, pers, tries).st;
export { FN };
