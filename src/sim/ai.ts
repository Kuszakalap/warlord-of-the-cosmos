/**
 * Simple AI commanders for Prototype 1 (L5 task T10, proposal). They use exactly the player's order
 * list and reaction time (P1, D10). Deliberately plain and separate from the HQ-builder personalities,
 * so the game-wide AI personality concept (`spec/00` §1.9) can replace them later.
 */
import { toolOf } from '@/data/units';
import { ACTIONS, type Battle, type Group } from './battle';

const busy = (b: Battle, g: Group) => !!g.pending || (g.order && g.order.kind !== 'hold' && g.order.kind !== 'seize' && g.order.kind !== 'defend');

export function attackerAI(): (b: Battle) => void {
  let next = 0.5;
  let sabotageBy = -1;
  let hackBy = -1;
  let retreating = false;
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

export function defenderAI(): (b: Battle) => void {
  let next = 0.2;
  let sealed = false;
  let deployed = false;
  let restartBy = -1;
  return (b) => {
    if (b.t < next) return;
    next = b.t + 2;
    const M = b.map;
    const gs = b.groups.filter((g) => g.side === 'def' && b.members(g).length);
    if (!gs.length) return;
    // first: leave the barracks for the defensive positions (defenders deploy only in barracks, D99)
    if (!deployed) {
      deployed = true;
      gs.forEach((g, gi) => {
        const r = b.defaultDefRoom(gi);
        if (r !== b.groupRoom(g)) b.issue(g.id, { kind: 'move', room: r });
      });
      return;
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
      if (g.pending || g.order?.kind === 'action' || b.members(g).some((u) => u.vis.length)) continue;
      const here = b.groupRoom(g);
      if (here < 0) continue;
      const dist = M.roomDist([here], false);
      const target = fightRooms.filter((r) => r !== here && dist[r]! <= 2).sort((a, c) => dist[a]! - dist[c]!)[0];
      if (target !== undefined && g.order?.room !== target) {
        b.issue(g.id, { kind: 'clear', room: target });
        b.issue(g.id, { kind: 'hold', room: g.room }, true);
      }
    }
    const threatRooms = new Set<number>();
    for (const id of b.seen.def) threatRooms.add(b.roomOf(b.units[id]!));
    const nearCore = [...threatRooms].some((r) => r >= 0 && M.coreDist[r]! <= 1);
    for (const g of gs) {
      if (g.pending || (g.order?.kind === 'action' && g.id !== -1)) continue;
      const m = b.members(g);
      const fighting = m.some((u) => u.vis.length);
      // everyone to the command room when it is threatened (D14)
      if ((b.capture > 0 || nearCore) && g.order?.kind !== 'defend' && !fighting) {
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
          b.issue(g.id, { kind: 'hold', room: g.room }, true);
        }
      }
    }
  };
}
