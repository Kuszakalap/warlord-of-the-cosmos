/**
 * Simple AI commanders for Prototype 1 (L5 task T10, proposal). They use exactly the player's order
 * list and reaction time (P1, D10). Deliberately plain and separate from the HQ-builder personalities,
 * so the game-wide AI personality concept (`spec/00` §1.9) can replace them later.
 */
import { ACTIONS, isEngineer, type Battle, type Group, type Order } from './battle';

/**
 * The breach charge's best use (2026-12-06): a wall from ground the attackers can reach (or from outside) into the
 * command room, a room next to it, or a special room they have not reached yet. Null if nothing is worth it.
 */
function chargeTarget(b: Battle, gs: Group[]): { cell: number; dir: number; score: number } | null {
  const M = b.map;
  const reach = new Set<number>();
  let outside = false;
  for (const g of gs) {
    if (b.groupRoom(g) < 0) outside = true;
    for (const r of b.reachableRooms(g)) reach.add(r);
  }
  const value = (o: number): number => {
    if (o < 0 || reach.has(o)) return 0;
    if (o === M.coreRoom) return 10;
    if ((M.coreDist[o] ?? 9) <= 1) return 6;
    if (b.isSpecial(o)) return 4;
    return 0;
  };
  let best: { cell: number; dir: number; score: number } | null = null;
  for (const R of M.rooms) {
    const fromIn = reach.has(R.idx);
    for (const i of R.cells)
      for (let d = 0; d < 4; d++) {
        const j = M.step(i, d);
        if (j < 0 || M.edge[i * 4 + d] !== 1) continue;
        const o = M.room[j]!;
        // inner wall from reachable ground into a valuable room, or an outer wall of a valuable room while outside
        const v = fromIn ? value(o) : o < 0 && outside ? value(R.idx) : 0;
        if (v <= 0 || !b.canCharge(i, d)) continue;
        // prefer walls near where the groups are
        const near = Math.min(...gs.map((g) => Math.hypot(b.groupCentre(g).x - M.cx(i), b.groupCentre(g).y - M.cy(i))));
        const sc = v - near * 0.08;
        if (!best || sc > best.score) best = { cell: i, dir: d, score: sc };
      }
  }
  return best;
}

const busy = (b: Battle, g: Group) => !!g.pending || (g.order && g.order.kind !== 'hold' && g.order.kind !== 'seize' && g.order.kind !== 'defend' && g.order.kind !== 'setup');

export function attackerAI(): (b: Battle) => void {
  let next = 0.5;
  let sabotageBy = -1;
  let retreating = false;
  const scanT = new Map<number, number>();
  // ordered-only actions (2026-12-06): each tried once per wave by one group
  const special: Partial<Record<'reprogram' | 'wreck' | 'antiwarp', number>> = {};
  const initial = new Map<number, number>();
  return (b) => {
    if (b.t < next) return;
    next = b.t + 2;
    const gs = b.groups.filter((g) => g.side === 'att' && b.members(g).length);
    if (!initial.size) for (const g of gs) initial.set(g.id, b.members(g).length);
    const alive = gs.reduce((s, g) => s + b.members(g).length, 0);
    const start = [...initial.values()].reduce((s, n) => s + n, 0);
    // give up when broken and nowhere near the objective
    if (!retreating && alive < start * 0.2 && b.capture < 0.05) {
      retreating = true;
      for (const g of gs) b.issue(g.id, { kind: 'retreat' });
      return;
    }
    if (retreating) return;
    const M = b.map;
    const gen = M.rooms.find((r) => r.fn === 'generator');
    // breach charge (once per wave): straight into the command room or next to it when a wall allows it
    if (!b.chargeUsed && b.t > 3) {
      const c = chargeTarget(b, gs);
      if (c && c.score >= 3.5) b.ability({ kind: 'charge', cell: c.cell, dir: c.dir });
    }
    for (const g of gs) {
      const m = b.members(g);
      // engineers scan ahead now and then when nothing is in sight (2026-12-06)
      const here = b.groupRoom(g);
      if (here >= 0 && !g.pending && g.order?.kind !== 'action' && !m.some((u) => u.vis.length) && m.some((u) => isEngineer(u.lo)) && b.t - (scanT.get(g.id) ?? -99) > 45 && M.rooms[here]!.nbrs.some((n) => !b.discovered[n])) {
        scanT.set(g.id, b.t);
        b.issue(g.id, { kind: 'action', room: here, action: 'scan' });
        b.issue(g.id, { kind: 'push' }, true);
        continue;
      }
      // reprogram the defences, wreck life support, install anti-warp: once their rooms are known and open
      let ordered = false;
      for (const [k, fn] of [
        ['reprogram', 'security'],
        ['antiwarp', 'generator'],
        ['wreck', 'lifesupport'],
      ] as const) {
        const room = M.rooms.find((r) => r.fn === fn);
        const by = special[k];
        if (!room || !b.located(room.idx) || !b.actionPossible(k, room.idx) || g.pending || m.length < 2) continue;
        if (by !== undefined && (b.members(b.groups[by]!).length || by === -2)) continue;
        if (!b.reachableRooms(g).has(room.idx) || g.order?.kind === 'action') continue;
        if (Object.values(special).includes(g.id)) continue;
        special[k] = g.id;
        b.issue(g.id, { kind: 'action', room: room.idx, action: k });
        b.issue(g.id, { kind: 'push' }, true);
        ordered = true;
        break;
      }
      if (ordered) continue;
      const mine = (Object.entries(special) as [string, number][]).find(([, id]) => id === g.id);
      if (mine && g.order?.kind === 'action') {
        if (g.state === 'blocked') b.issue(g.id, { kind: 'push' });
        continue;
      }
      // side objectives once their rooms are known
      if (gen && b.power && b.located(gen.idx) && b.reachableRooms(g).has(gen.idx) && (sabotageBy < 0 || !b.members(b.groups[sabotageBy]!).length) && m.length >= 2 && !g.pending) {
        sabotageBy = g.id;
        b.issue(g.id, { kind: 'action', room: gen.idx, action: 'sabotage' });
        b.issue(g.id, { kind: 'push' }, true);
        continue;
      }
      if (g.id === sabotageBy && g.order?.kind === 'action' && g.state === 'blocked') { b.issue(g.id, { kind: 'push' }); continue; }
      if (g.id === sabotageBy && g.order?.kind === 'action') continue;
      if (!g.order && !g.pending) b.issue(g.id, { kind: 'push' });
      else if (g.order?.kind === 'hold' && !busy(b, g)) b.issue(g.id, { kind: 'push' });
    }
    void ACTIONS;
  };
}

/** Defender posts: each group sets up in a defence room against the neighbour attackers will come from (2026-12-06). */
function defenderPosts(b: Battle, gs: Group[]): Map<number, Order> {
  const M = b.map;
  const fromEnt = M.roomDist(M.entryRooms);
  const posts = new Map<number, Order>();
  const used = new Map<number, number[]>();
  gs.forEach((g, gi) => {
    const room = b.defaultDefRoom(gi);
    const R = M.rooms[room]!;
    // neighbours ordered by how close they are to the entrances: that is where attackers come from
    // only neighbours nearer the entrances than the post itself: never face the rooms behind it
    const all = R.nbrs.filter((n) => b.setupDoors(room, n).length).sort((a, c) => (fromEnt[a] ?? 99) - (fromEnt[c] ?? 99));
    const ahead = all.filter((n) => (fromEnt[n] ?? 99) < (fromEnt[room] ?? 99));
    const nbrs = ahead.length ? ahead : all;
    const taken = used.get(room) ?? [];
    const from = nbrs.find((n) => !taken.includes(n)) ?? nbrs[0];
    used.set(room, [...taken, from ?? -1]);
    posts.set(g.id, from === undefined ? { kind: 'hold', room } : { kind: 'setup', room, from });
  });
  return posts;
}

export function defenderAI(): (b: Battle) => void {
  let next = 0.2;
  let sealed = false;
  let deployed = false;
  let restartBy = -1;
  let restoreBy = -1;
  let deviceBy = -1;
  let cameras = 0;
  let posts = new Map<number, Order>();
  const healing = new Set<number>();
  const scanT = new Map<number, number>();
  return (b) => {
    if (b.t < next) return;
    next = b.t + 2;
    const M = b.map;
    const gs = b.groups.filter((g) => g.side === 'def' && b.members(g).length);
    if (!gs.length) return;
    // first: leave the barracks and set up in the defence rooms (defenders deploy only in barracks, D99)
    if (!deployed) {
      deployed = true;
      posts = defenderPosts(b, gs);
      gs.forEach((g) => {
        const post = posts.get(g.id)!;
        // the first groups put a camera in the room in front of their post on the way, if there is time
        const front = post.kind === 'setup' ? post.from ?? -1 : -1;
        // only where there is time before contact: at least two rooms from the entrances
        const fromEnt = b.map.roomDist(b.map.entryRooms);
        if (front >= 0 && cameras < 2 && b.actionPossible('camera', front) && (fromEnt[front] ?? 0) >= 2) {
          cameras++;
          b.issue(g.id, { kind: 'action', room: front, action: 'camera' });
          b.issue(g.id, post, true);
        } else b.issue(g.id, post);
      });
      return;
    }
    const home = (g: Group): Order => posts.get(g.id) ?? { kind: 'hold', room: g.room };
    // lockdown (2026-12-06): seal the door attackers are breaching nearest the command room, or the one between
    // seen attackers and the command room side
    if (b.lockdownState().ok) {
      let best = -1;
      let bs = -Infinity;
      const attRooms = new Map<number, number>();
      for (const id of b.seen.def) {
        const u = b.units[id]!;
        if (u.kind !== 'soldier') continue;
        const r = b.roomOf(u);
        attRooms.set(r, (attRooms.get(r) ?? 0) + 1);
      }
      for (const D of M.doors) {
        if (!b.canLockdown(D.idx) || D.state === 'sealed') continue;
        const breaker = b.units[D.breaker];
        const breaching = D.breach > 0.15 && breaker?.alive && breaker.side === 'att';
        const sides = [D.a, D.b];
        const nAtt = Math.max(...sides.map((r) => attRooms.get(r) ?? 0));
        if (!breaching && nAtt < 2) continue;
        // the side nearer the command room is what we protect
        const inner = Math.min(...sides.map((r) => (r >= 0 ? M.coreDist[r] ?? 9 : 9)));
        if (inner > 1) continue;
        const sc = (breaching ? 5 : 0) + nAtt - inner * 2 + D.breach * 3;
        if (sc > bs) [best, bs] = [D.idx, sc];
      }
      if (best >= 0) b.ability({ kind: 'lockdown', door: best });
    }
    // wounded groups heal in a med bay when no attacker is there; engineers scan from their posts
    const bay = M.rooms.find((r) => r.fn === 'medbay');
    for (const g of gs) {
      const m = b.members(g);
      if (g.pending || m.some((u) => u.vis.length) || g.order?.kind === 'action') continue;
      const hp = m.reduce((s, u) => s + u.hp / u.maxHp, 0) / m.length;
      const bayClear = bay && ![...b.seen.def].some((id) => b.roomOf(b.units[id]!) === bay.idx);
      if (bay && bayClear && hp < 0.55 && g.order?.room !== bay.idx && b.capture === 0) {
        healing.add(g.id);
        b.issue(g.id, { kind: 'hold', room: bay.idx });
        continue;
      }
      if (healing.has(g.id) && (hp > 0.92 || !bayClear)) {
        healing.delete(g.id);
        b.issue(g.id, home(g));
        continue;
      }
      const here = b.groupRoom(g);
      if (g.order?.kind === 'setup' && here === g.room && m.some((u) => isEngineer(u.lo)) && b.t > 15 && b.t - (scanT.get(g.id) ?? -99) > 40) {
        scanT.set(g.id, b.t);
        b.issue(g.id, { kind: 'action', room: here, action: 'scan' });
        b.issue(g.id, home(g), true);
      }
    }
    // security taken over: restore it (ordered-only action)
    if (b.map.keySide === 'att') {
      const sec = M.rooms.find((r) => r.fn === 'security');
      if (sec && (restoreBy < 0 || !b.members(b.groups[restoreBy]!).length || b.groups[restoreBy]!.order?.action !== 'restore')) {
        const g = gs.filter((x) => !b.members(x).some((u) => u.vis.length)).sort((a, c) => Math.hypot(b.groupCentre(a).x - sec.cx, b.groupCentre(a).y - sec.cy) - Math.hypot(b.groupCentre(c).x - sec.cx, b.groupCentre(c).y - sec.cy))[0];
        if (g) {
          restoreBy = g.id;
          b.issue(g.id, { kind: 'action', room: sec.idx, action: 'restore' });
          b.issue(g.id, home(g), true);
        }
      }
    }
    // the anti-warp device stops the clock: send the nearest free group to destroy it
    const dev = b.units.find((u) => u.kind === 'device' && u.alive);
    if (dev && (deviceBy < 0 || !b.members(b.groups[deviceBy]!).length || b.groups[deviceBy]!.order?.kind !== 'clear')) {
      const r = b.roomOf(dev);
      const g = gs.filter((x) => x.id !== restoreBy).sort((a, c) => Math.hypot(b.groupCentre(a).x - dev.x, b.groupCentre(a).y - dev.y) - Math.hypot(b.groupCentre(c).x - dev.x, b.groupCentre(c).y - dev.y))[0];
      if (g && r >= 0) {
        deviceBy = g.id;
        b.issue(g.id, { kind: 'clear', room: r });
        b.issue(g.id, home(g), true);
      }
    }
    // seal the blast vestibule early
    if (!sealed) {
      sealed = true;
      const v = M.rooms.find((r) => r.fn === 'vestibule');
      if (v) {
        const g = gs.slice().sort((a, c) => Math.hypot(b.groupCentre(a).x - v.cx, b.groupCentre(a).y - v.cy) - Math.hypot(b.groupCentre(c).x - v.cx, b.groupCentre(c).y - v.cy))[0]!;
        const home = g.room;
        b.issue(g.id, { kind: 'action', room: v.idx, action: 'seal' });
        b.issue(g.id, { kind: 'hold', room: home }, true);
      }
    }
    // power back on
    if (!b.power) {
      const gen = M.rooms.find((r) => r.fn === 'generator');
      if (gen && (restartBy < 0 || !b.members(b.groups[restartBy]!).length || b.groups[restartBy]!.order?.kind !== 'action')) {
        const g = gs.filter((x) => x.room !== M.coreRoom).sort((a, c) => Math.hypot(b.groupCentre(a).x - gen.cx, b.groupCentre(a).y - gen.cy) - Math.hypot(b.groupCentre(c).x - gen.cx, b.groupCentre(c).y - gen.cy))[0];
        if (g) {
          restartBy = g.id;
          b.issue(g.id, { kind: 'action', room: gen.idx, action: 'restart' });
          b.issue(g.id, { kind: 'defend' }, true);
        }
      }
    }
    // reinforce: idle groups within 2 rooms of a fight join it (no defeat in detail, v1.4)
    const fightRooms = gs.filter((g) => b.members(g).some((u) => u.vis.length)).map((g) => b.groupRoom(g)).filter((r) => r >= 0);
    for (const g of gs) {
      // set-up groups keep their ambush: they are not pulled away to other fights (2026-12-06)
      if (g.pending || g.order?.kind === 'action' || g.order?.kind === 'setup' || b.members(g).some((u) => u.vis.length)) continue;
      const here = b.groupRoom(g);
      if (here < 0) continue;
      const dist = M.roomDist([here], false);
      const target = fightRooms.filter((r) => r !== here && dist[r]! <= 2).sort((a, c) => dist[a]! - dist[c]!)[0];
      if (target !== undefined && g.order?.room !== target) {
        b.issue(g.id, { kind: 'clear', room: target });
        b.issue(g.id, home(g), true);
      }
    }
    const threatRooms = new Set<number>();
    for (const id of b.seen.def) threatRooms.add(b.roomOf(b.units[id]!));
    const nearCore = [...threatRooms].some((r) => r >= 0 && M.coreDist[r]! <= 1);
    for (const g of gs) {
      if (g.pending || g.order?.kind === 'action' || g.id === deviceBy || healing.has(g.id)) continue;
      const m = b.members(g);
      const fighting = m.some((u) => u.vis.length);
      // everyone to the command room when it is threatened (D14)
      const postRoom = home(g).room ?? -1;
      const atCore = postRoom >= 0 && (M.coreDist[postRoom] ?? 9) <= 1 && g.order?.kind === 'setup';
      if ((b.capture > 0 || (nearCore && !atCore)) && g.order?.kind !== 'defend' && !fighting) {
        b.issue(g.id, { kind: 'defend' });
        continue;
      }
      // hit visible attackers close to the rooms we hold
      if (!fighting && g.order?.kind === 'hold' && g.room !== M.coreRoom) {
        const vis = b.visibleGroups('def');
        let best = -1;
        let bd = Infinity;
        for (const vg of vis) {
          const r = b.groupRoom(b.groups[vg]!);
          const d = r >= 0 && g.room >= 0 ? M.roomDist([g.room])[r]! : Infinity;
          if (d <= 2 && d < bd) [best, bd] = [vg, d];
        }
        if (best >= 0 && b.members(b.groups[best]!).length <= m.length * 1.5) {
          b.issue(g.id, { kind: 'attack', group: best });
          b.issue(g.id, home(g), true);
        }
      }
    }
  };
}
