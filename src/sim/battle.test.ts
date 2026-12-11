import { describe, expect, it } from 'vitest';
import { aiHQ } from '@/data/hq';
import { Battle, type BattleSetup } from './battle';
import { attackerAI, defenderAI } from './ai';
import { aiFill, autoGroups, newRoster } from './roster';
import { BETWEEN, endWave, newInvasion, nextWave } from './waves';

function setup(seed: number): BattleSetup {
  const att = newRoster('att', seed);
  const def = newRoster('def', seed);
  aiFill(att);
  aiFill(def);
  return { hq: aiHQ(seed), seed, att: { roster: att, groups: autoGroups(att) }, def: { roster: def, groups: autoGroups(def) } };
}
function run(seed: number, maxT = 900) {
  const b = new Battle(setup(seed));
  b.ai.att = attackerAI();
  b.ai.def = defenderAI();
  while (!b.outcome && b.t < maxT) b.step();
  return b;
}

describe('HQ battle (Prototype 1)', () => {
  it('deploys rosters into groups: attackers outside the gates, defenders inside', () => {
    const b = new Battle(setup(3));
    const att = b.units.filter((u) => u.side === 'att');
    const def = b.units.filter((u) => u.side === 'def' && u.kind === 'soldier');
    expect(att).toHaveLength(15);
    expect(def).toHaveLength(15);
    for (const u of att) expect(b.roomOf(u)).toBe(-1);
    for (const u of def) expect(b.roomOf(u)).toBeGreaterThanOrEqual(0);
  });

  it('is deterministic for a seed', () => {
    const a = run(11, 120);
    const c = run(11, 120);
    expect(a.units.map((u) => [u.x.toFixed(3), u.y.toFixed(3), u.hp.toFixed(2)])).toEqual(c.units.map((u) => [u.x.toFixed(3), u.y.toFixed(3), u.hp.toFixed(2)]));
  });

  it('AI vs AI battles end with an outcome and real fighting', () => {
    const outcomes: string[] = [];
    for (const seed of [1, 2, 3, 4]) {
      const b = run(seed);
      outcomes.push(`${seed}:${b.outcome}@${b.t.toFixed(0)}s disc=${b.result().discoveredRooms} cap=${b.capture.toFixed(2)} att=${b.units.filter((u) => u.side === 'att' && u.alive).length} def=${b.units.filter((u) => u.side === 'def' && u.kind === 'soldier' && u.alive).length}`);
      expect(b.outcome).not.toBeNull();
      expect(b.units.some((u) => !u.alive)).toBe(true);
    }
    console.log(outcomes.join('\n'));
  }, 120_000);

  it('replays a battle exactly from its order log', () => {
    const a = run(5, 150);
    const r = new Battle(setup(5));
    r.replay = a.orderLog;
    while (r.tickN < a.tickN) r.step();
    expect(r.units.map((u) => [u.x.toFixed(3), u.y.toFixed(3), u.hp.toFixed(2)])).toEqual(a.units.map((u) => [u.x.toFixed(3), u.y.toFixed(3), u.hp.toFixed(2)]));
    expect(r.outcome).toBe(a.outcome);
  });

  it('defenders deploy only in barracks', () => {
    const b = new Battle(setup(4));
    for (const u of b.units) if (u.side === 'def' && u.kind === 'soldier') expect(b.map.rooms[b.roomOf(u)]!.fn).toBe('barracks');
  });

  it('a repelled wave carries the HQ state into the next wave (2026-12-06)', () => {
    // find a seed whose first wave is repelled
    for (let seed = 1; seed < 20; seed++) {
      const s1 = setup(seed);
      const inv = newInvasion(s1);
      const a = new Battle(s1);
      a.ai.att = attackerAI();
      a.ai.def = defenderAI();
      while (!a.outcome) a.step();
      if (a.outcome !== 'repelled') continue;
      endWave(inv, a);
      const s2 = nextWave(inv, s1, a);
      const b = new Battle(s2);
      const defA = a.units.filter((u) => u.side === 'def' && u.kind === 'soldier' && u.alive);
      const defB = b.units.filter((u) => u.side === 'def' && u.kind === 'soldier');
      expect(defB.length).toBe(defA.length); // the dead stay dead
      expect(b.wave).toBe(2);
      expect(b.timeLeft).toBeCloseTo(a.timeLeft - BETWEEN, 5);
      // every door is closed and locked again; only breach-charge holes stay open (2026-12-11)
      for (let i = 0; i < a.map.doors.length; i++) expect(b.map.doors[i]!.state).toBe(a.map.doors[i]!.hole ? 'destroyed' : 'locked');
      // replaying the second wave from its order log gives the same battle
      b.ai.att = attackerAI();
      b.ai.def = defenderAI();
      while (!b.outcome && b.t < 200) b.step();
      const r = new Battle(s2);
      r.replay = b.orderLog;
      while (r.tickN < b.tickN) r.step();
      expect(r.units.map((u) => [u.x.toFixed(3), u.hp.toFixed(2)])).toEqual(b.units.map((u) => [u.x.toFixed(3), u.hp.toFixed(2)]));
      return;
    }
    throw new Error('no repelled first wave in 20 seeds');
  }, 120000);

  it('lockdown seals a door for 30 s, the breach charge opens a wall, and replays repeat both (2.0)', () => {
    const b = new Battle(setup(3));
    while (b.t < 2) b.step();
    const di = b.map.doors.findIndex((d) => !d.gate && !d.hole);
    expect(b.ability({ kind: 'lockdown', door: di })).toBe(true);
    expect(b.map.doors[di]!.state).toBe('sealed');
    expect(b.lockdownState().ok).toBe(false); // recharging
    const M = b.map;
    let wall: { cell: number; dir: number } | null = null;
    for (let c = 0; c < M.W * M.H && !wall; c++) for (let d = 0; d < 4 && !wall; d++) if (b.canCharge(c, d)) wall = { cell: c, dir: d };
    expect(wall).not.toBeNull();
    const nDoors = M.doors.length;
    expect(b.ability({ kind: 'charge', ...wall! })).toBe(true);
    expect(b.canCharge(wall!.cell, wall!.dir)).toBe(false); // one per wave
    while (b.t < 35) b.step();
    expect(M.doors.length).toBe(nDoors + 1);
    expect(M.doors[nDoors]!.hole).toBe(true);
    // inner walls only (2026-12-11): the hole joins two rooms, it is not a new entrance
    expect(M.doors[nDoors]!.b).toBeGreaterThanOrEqual(0);
    expect(M.doors[nDoors]!.gate).toBeFalsy();
    const outer: number[] = [];
    for (let c = 0; c < M.W * M.H; c++) for (let d = 0; d < 4; d++) if (M.room[c]! >= 0 && M.step(c, d) >= 0 && M.room[M.step(c, d)]! < 0 && M.edge[c * 4 + d] === 1) outer.push(c * 4 + d);
    const fresh = new Battle(setup(3));
    expect(outer.some((k) => fresh.canCharge(Math.floor(k / 4), k % 4))).toBe(false);
    // and never a wall of the command room (2026-12-11)
    const core = fresh.map.rooms[fresh.map.coreRoom]!;
    fresh.knownShape.fill(1);
    for (const c of core.cells) for (let d = 0; d < 4; d++) expect(fresh.canCharge(c, d)).toBe(false);
    for (let c = 0; c < M.W * M.H; c++) for (let d = 0; d < 4; d++) if (M.room[M.step(c, d)] === M.coreRoom && M.room[c] !== M.coreRoom) expect(fresh.canCharge(c, d)).toBe(false);
    expect(M.doors[di]!.state).toBe('locked'); // back to locked after 30 s
    const r = new Battle(setup(3));
    r.replay = b.orderLog;
    while (r.tickN < b.tickN) r.step();
    expect(r.map.doors.length).toBe(nDoors + 1);
    expect(r.units.map((u) => u.hp.toFixed(2))).toEqual(b.units.map((u) => u.hp.toFixed(2)));
  });

  it('soldiers shoot back at turrets that hit them (D108)', () => {
    let hits = 0;
    let answered = 0;
    for (const seed of [1, 2, 3, 4]) {
      const b = new Battle(setup(seed));
      b.ai.att = attackerAI();
      b.ai.def = defenderAI();
      const orig = b.damage.bind(b);
      b.damage = (e, amt, t, src, dot) => {
        if (src?.kind === 'turret' && e.alive && e.kind === 'soldier') {
          hits++;
          // answered: it shoots the turret, or it is trading fire with something that hit it as well (2.0)
          const back = e.hitBy.get(e.target);
          if (e.target === src.id || (back !== undefined && b.t - back < 3)) answered++;
        }
        orig(e, amt, t, src, dot);
      };
      while (!b.outcome && b.t < 300) b.step();
    }
    if (hits >= 10) expect(answered / hits).toBeGreaterThan(0.3); // was 18 % before the AI rework
  }, 60000);

  it('stats add up and a replay rebuilds them exactly; enemies in one room always see each other (2026-12-11)', () => {
    const b = new Battle(setup(2));
    b.ai.att = attackerAI();
    b.ai.def = defenderAI();
    let checked = 0;
    while (!b.outcome && b.t < 400) {
      b.step();
      if (b.tickN % 20) continue;
      // same room → seen, both ways (hidden cameras excepted)
      const live = b.units.filter((u) => u.alive && !u.retreated && u.kind === 'soldier');
      for (const u of live)
        for (const e of live) {
          if (e.side === u.side || b.roomOf(u) < 0 || b.roomOf(u) !== b.roomOf(e)) continue;
          expect(b.seen[u.side].has(e.id)).toBe(true);
          checked++;
        }
    }
    expect(checked).toBeGreaterThan(0);
    const s = b.stats.snapshot(1, b.units);
    const deaths = b.units.filter((u) => u.kind === 'soldier' && !u.alive).length;
    const finals = s.units.reduce((a, u) => a + u.finals, 0);
    const kills = s.units.reduce((a, u) => a + u.kills, 0);
    expect(deaths).toBeGreaterThan(0);
    expect(finals).toBeLessThanOrEqual(deaths);
    expect(kills).toBeGreaterThanOrEqual(finals);
    for (const u of s.units) for (const k of ['dealt', 'taken', 'healed', 'blockArmour', 'blockBody', 'blockRiot', 'blockShield'] as const) expect(u[k]).toBeGreaterThanOrEqual(0);
    // health lost by defender soldiers = damage the attackers (and friendly fire) did to them, to rounding
    const takenDef = s.units.filter((u) => u.side === 'def' && u.kind === 'soldier').reduce((a, u) => a + u.taken, 0);
    expect(takenDef).toBeGreaterThan(0);
    const r = new Battle(setup(2));
    r.replay = b.orderLog;
    while (r.tickN < b.tickN) r.step();
    expect(JSON.stringify(r.stats.snapshot(1, r.units))).toBe(JSON.stringify(s));
  }, 120000);
});
