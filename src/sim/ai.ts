/**
 * Simple AI commanders for Prototype 1 (L5 task T10, proposal). They use exactly the player's order
 * list and reaction time (P1, D10). Deliberately plain and separate from the HQ-builder personalities,
 * so the game-wide AI personality concept (`spec/00` §1.9) can replace them later.
 */
import { toolOf } from '@/data/units';
import { ACTIONS, type Battle, type Group, type Order } from './battle';

const busy = (b: Battle, g: Group) => !!g.pending || (g.order && g.order.kind !== 'hold' && g.order.kind !== 'seize' && g.order.kind !== 'defend' && g.order.kind !== 'setup');

export function attackerAI(): (b: Battle) => void {
  let next = 0.5;
  let sabotageBy = -1;
  let hackBy = -1;
  let retreating = false;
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
    const sec = M.rooms.find((r) => r.fn === 'security');
    for (const g of gs) {
      const m = b.members(g);
      // reprogram the defences, wreck life support, install anti-warp: once their rooms are known and open
      let ordered = false;
      for (const [k, fn] of [
        ['reprogram', 'security'],
        ['antiwarp', 'generator'],
        ['wreck', 'lifesupport'],
      ] as const) {
        const room = M.rooms.find((r) => r.fn === fn);
        const by = special[k];
        if (!room || !b.discovered[room.idx] || !b.actionPossible(k, room.idx) || g.pending || m.length < 2) continue;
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
      if (gen && b.power && b.discovered[gen.idx] && b.reachableRooms(g).has(gen.idx) && (sabotageBy < 0 || !b.members(b.groups[sabotageBy]!).length) && m.length >= 2 && !g.pending) {
        sabotageBy = g.id;
        b.issue(g.id, { kind: 'action', room: gen.idx, action: 'sabotage' });
        b.issue(g.id, { kind: 'push' }, true);
        continue;
      }
      if (sec && b.power && b.hackT <= 0 && b.discovered[sec.idx] && b.reachableRooms(g).has(sec.idx) && hackBy < 0 && m.some((u) => toolOf(u.lo) === 'hacker') && !g.pending) {
        hackBy = g.id;
        b.issue(g.id, { kind: 'action', room: sec.idx, action: 'hack' });
        b.issue(g.id, { kind: 'push' }, true);
        continue;
      }
      if ((g.id === sabotageBy || g.id === hackBy) && g.order?.kind === 'action' && g.state === 'blocked') { b.issue(g.id, { kind: 'push' }); continue; }
      if (g.id === sabotageBy && g.order?.kind === 'action') continue;
      if (g.id === hackBy && g.order?.kind === 'action') continue;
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
      if (g.pending || g.order?.kind === 'action' || g.id === deviceBy) continue;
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
