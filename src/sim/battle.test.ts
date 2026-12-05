import { describe, expect, it } from 'vitest';
import { aiHQ } from '@/data/hq';
import { Battle, type BattleSetup } from './battle';
import { attackerAI, defenderAI } from './ai';
import { aiFill, autoGroups, newRoster } from './roster';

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
});
