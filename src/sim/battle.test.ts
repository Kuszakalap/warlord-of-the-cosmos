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
      for (let i = 0; i < a.map.doors.length; i++) if (a.map.doors[i]!.state === 'destroyed') expect(b.map.doors[i]!.state).toBe('destroyed');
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
          if (e.target === src.id) answered++;
        }
        orig(e, amt, t, src, dot);
      };
      while (!b.outcome && b.t < 300) b.step();
    }
    if (hits >= 10) expect(answered / hits).toBeGreaterThan(0.3); // was 18 % before the AI rework
  });
});
