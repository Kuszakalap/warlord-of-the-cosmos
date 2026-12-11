/**
 * Attack waves (2026-12-06). The attackers wear the HQ down over several waves inside the global timer
 * (D13); the HQ remembers its state between them (D14).
 *
 * - The attackers bring a pool of soldiers: POOL_WAVES times their roster counts (proposal).
 *   Each wave sends the groups' counts from what is left; soldiers who retreat return to the pool (D13).
 * - Defenders get no refill (D14). Survivors recover fully between waves unless life support was wrecked.
 * - Forced doors are relocked between waves; destroyed doors, turrets and cover stay destroyed;
 *   defenders' cameras stay; attackers keep the rooms they discovered.
 * - BETWEEN seconds of the global timer pass between waves.
 */
import type { Battle, BattleSetup } from './battle';
import type { WaveStats } from './stats';
import type { GroupSpec } from './roster';

export const POOL_WAVES = 3;
export const BETWEEN = 45;

export interface WaveRecord {
  wave: number;
  outcome: string;
  attSent: number;
  attLost: number;
  attRetreated: number;
  defLost: number;
  seconds: number;
  /** Post-battle statistics of the wave (2026-12-11). */
  stats: WaveStats;
}
export interface Invasion {
  wave: number;
  /** Attacker soldiers not committed, per roster type. */
  pool: number[];
  /** Planned size of each attacker group per type (wave 1), refilled from the pool each wave. */
  plan: number[][];
  history: WaveRecord[];
  /** 'att' (HQ captured), 'def' (timer ran out or the attackers ran out of soldiers), or null while it goes on. */
  winner: 'att' | 'def' | null;
}

export function newInvasion(setup: BattleSetup): Invasion {
  const pool = setup.att.roster.types.map((_, ti) => setup.att.groups.reduce((s, g) => s + (g.counts[ti] ?? 0), 0) * POOL_WAVES);
  // the first wave is taken from the pool
  setup.att.groups.forEach((g) => g.counts.forEach((n, ti) => (pool[ti] = Math.max(0, pool[ti]! - n))));
  return { wave: 1, pool, plan: setup.att.groups.map((g) => g.counts.slice()), history: [], winner: null };
}

/** Records a finished wave and decides whether the invasion is over. */
export function endWave(inv: Invasion, b: Battle): void {
  const att = b.units.filter((u) => u.side === 'att' && u.kind === 'soldier');
  const retreated = att.filter((u) => u.retreated);
  for (const u of retreated) inv.pool[u.typeId] = (inv.pool[u.typeId] ?? 0) + 1;
  inv.history.push({
    wave: inv.wave,
    outcome: b.outcome ?? 'running',
    attSent: att.length,
    attLost: att.filter((u) => !u.alive).length,
    attRetreated: retreated.length,
    defLost: b.units.filter((u) => u.side === 'def' && u.kind === 'soldier' && !u.alive).length,
    seconds: b.t,
    stats: b.stats.snapshot(inv.wave, b.units),
  });
  const defLeft = b.units.some((u) => u.side === 'def' && u.kind === 'soldier' && u.alive);
  if (b.outcome === 'captured') inv.winner = 'att';
  else if (b.outcome === 'timer_expired' || b.timeLeft - BETWEEN <= 0) inv.winner = 'def';
  else if (!inv.pool.some((n) => n > 0)) inv.winner = 'def';
  else if (!defLeft) inv.winner = 'att';
}

/** The setup of the next wave: same rosters and groups, survivors only for the defenders, the pool for the attackers. */
export function nextWave(inv: Invasion, prev: BattleSetup, b: Battle): BattleSetup {
  const carry = b.carryOut(BETWEEN);
  // defenders: survivors per group and type (deployment order matches carry.defHp)
  const defGroups: GroupSpec[] = [];
  prev.def.groups.forEach((gs, gi) => {
    const counts = gs.counts.map((_, ti) => b.units.filter((u) => u.side === 'def' && u.kind === 'soldier' && u.alive && u.group === gi && u.typeId === ti).length);
    if (counts.some((n) => n > 0)) defGroups.push({ ...gs, counts });
  });
  // attackers: each group again at its planned size, as far as the pool allows
  const pool = inv.pool.slice();
  const attGroups: GroupSpec[] = [];
  prev.att.groups.forEach((gs, gi) => {
    const want = inv.plan[gi] ?? gs.counts;
    const counts = want.map((n, ti) => {
      const k = Math.min(n, pool[ti] ?? 0);
      pool[ti] = (pool[ti] ?? 0) - k;
      return k;
    });
    attGroups.push({ ...gs, counts });
  });
  inv.pool = pool;
  inv.wave++;
  return {
    ...prev,
    seed: prev.seed + 7919 * inv.wave,
    def: { roster: prev.def.roster, groups: defGroups },
    // attacker groups keep their places even when empty, so the plan lines up wave after wave
    att: { roster: prev.att.roster, groups: attGroups },
    carry,
  };
}
