/**
 * Battle statistics (2026-12-11): a pure recorder. The battle calls it on every hit, heal and death;
 * it never feeds back into the simulation, so replays rebuild the same numbers.
 *
 * Definitions (proposal, `spec/05` §4.16, build 2.1):
 * - Damage: health an enemy actually lost to the unit (overkill not counted). Friendly fire is kept apart.
 * - Taken: health the unit lost.
 * - Healing: health the unit restored to others or itself (medkit, med pack, Patch up).
 *   Healing received also counts med bays and rest.
 * - Blocked: damage stopped on the unit by its armour (where the armour resists), its heavy body,
 *   its riot shield (shots the shield turned away), plus everything its shield generator's
 *   shields soaked up on any ally.
 * - Kills: enemy soldiers the unit damaged in the 10 s before they died; Final blows: the killing hit.
 * - Armour modifier per group: the damage-weighted average of the armour multiplier on its hits
 *   against soldiers (×1.2 = the matchups added 20 %), and the same for hits it received.
 * - Anticipated: times a set-up group (ready at its posts) hurt an enemy group coming from the
 *   watched direction. Ambush: times a group hurt an enemy group that was set up facing elsewhere.
 *   One engagement per pair of groups; a new one starts after 10 s without such a hit.
 */
import type { Loadout } from '@/data/units';

export type Side = 'att' | 'def';

export interface UnitStat {
  id: number;
  side: Side;
  kind: string;
  /** Group key (`side:index`, or `side:turrets` / `att:charge`). */
  gk: string;
  name: string;
  typeId: number;
  lo: Loadout | null;
  fate: 'alive' | 'dead' | 'retreated';
  dealt: number;
  ff: number;
  taken: number;
  healed: number;
  healRecv: number;
  blockArmour: number;
  blockBody: number;
  blockRiot: number;
  blockShield: number;
  kills: number;
  finals: number;
  hits: number;
}
export interface GroupStat {
  key: string;
  side: Side;
  name: string;
  color: string;
  /** Raw (pre-armour) damage of hits against soldiers, and the same weighted by the armour multiplier. */
  outRaw: number;
  outArm: number;
  inRaw: number;
  inArm: number;
  /** Hits against soldiers by matchup: armour weak (×≥1.05), neutral, resisting (×≤0.95). */
  outMix: [number, number, number];
  inMix: [number, number, number];
  anticipated: number;
  antDmg: number;
  ambushes: number;
  ambDmg: number;
  ambushed: number;
}
export interface WaveStats {
  wave: number;
  units: UnitStat[];
  groups: GroupStat[];
  /** Healing from rooms and rest, per side. */
  roomHeal: Record<Side, number>;
}

export const blockedOf = (u: UnitStat): number => u.blockArmour + u.blockBody + u.blockRiot + u.blockShield;
/** Damage-weighted armour multiplier; 1 when there were no hits. */
export const modOut = (g: GroupStat): number => (g.outRaw > 0 ? g.outArm / g.outRaw : 1);
export const modIn = (g: GroupStat): number => (g.inRaw > 0 ? g.inArm / g.inRaw : 1);

interface Who {
  id: number;
  side: Side;
  kind: string;
  group: number;
  typeId: number;
  lo: Loadout;
  name: string;
}
const ENGAGE_GAP = 10;
const mixIdx = (m: number): 0 | 1 | 2 => (m >= 1.05 ? 0 : m <= 0.95 ? 2 : 1);

export class BattleStats {
  units = new Map<number, UnitStat>();
  groups = new Map<string, GroupStat>();
  roomHeal: Record<Side, number> = { att: 0, def: 0 };
  private lastEng = new Map<string, number>();

  constructor(private groupInfo: (side: Side, group: number) => { name: string; color: string } | null) {}

  gkOf(w: { side: Side; kind: string; group: number }): string {
    if (w.kind === 'turret') return `${w.side}:turrets`;
    if (w.kind !== 'soldier') return `${w.side}:other`;
    return `${w.side}:${w.group}`;
  }
  unit(w: Who): UnitStat {
    let s = this.units.get(w.id);
    if (!s) {
      s = { id: w.id, side: w.side, kind: w.kind, gk: this.gkOf(w), name: w.name, typeId: w.typeId, lo: w.kind === 'soldier' ? w.lo : null, fate: 'alive', dealt: 0, ff: 0, taken: 0, healed: 0, healRecv: 0, blockArmour: 0, blockBody: 0, blockRiot: 0, blockShield: 0, kills: 0, finals: 0, hits: 0 };
      this.units.set(w.id, s);
    }
    return s;
  }
  /** The breach charge has no unit: it gets a row of its own on the attackers' side. */
  private charge(): UnitStat {
    let s = this.units.get(-2);
    if (!s) {
      s = { id: -2, side: 'att', kind: 'charge', gk: 'att:charge', name: 'Breach charge', typeId: -1, lo: null, fate: 'alive', dealt: 0, ff: 0, taken: 0, healed: 0, healRecv: 0, blockArmour: 0, blockBody: 0, blockRiot: 0, blockShield: 0, kills: 0, finals: 0, hits: 0 };
      this.units.set(-2, s);
    }
    return s;
  }
  group(key: string, side: Side): GroupStat {
    let g = this.groups.get(key);
    if (!g) {
      const idx = key.split(':')[1]!;
      const info = /^\d+$/.test(idx) ? this.groupInfo(side, +idx) : null;
      const name = info?.name ?? (idx === 'turrets' ? 'Turrets' : idx === 'charge' ? 'Breach charge' : 'Other');
      g = { key, side, name, color: info?.color ?? '#8a96a3', outRaw: 0, outArm: 0, inRaw: 0, inArm: 0, outMix: [0, 0, 0], inMix: [0, 0, 0], anticipated: 0, antDmg: 0, ambushes: 0, ambDmg: 0, ambushed: 0 };
      this.groups.set(key, g);
    }
    return g;
  }

  /**
   * One hit. `raw` is the damage before armour, `mult` the armour multiplier, `soak` what shields took
   * (in health), `dr` the heavy-body factor, `lost` the health actually lost. `ant` / `amb`: the hit
   * came with the set-up front bonus / against a set-up target from the wrong side.
   */
  hit(t: number, e: Who, src: Who | null, viaCharge: boolean, h: { raw: number; mult: number; soak: number; shieldBy: Who | null; dr: number; lost: number; dot: boolean; ant: boolean; amb: boolean }): void {
    const es = this.unit(e);
    es.taken += h.lost;
    const afterArmour = h.raw * h.mult;
    if (h.mult < 1) es.blockArmour += h.raw - afterArmour;
    es.blockBody += Math.max(0, afterArmour - h.soak) * (1 - h.dr);
    if (h.soak > 0 && h.shieldBy) this.unit(h.shieldBy).blockShield += h.soak;
    const ss = src ? this.unit(src) : viaCharge ? this.charge() : null;
    if (!ss) return;
    // a reprogrammed turret changes sides mid-battle: go by the side it fires for now
    if ((src ? src.side : 'att') === e.side) {
      ss.ff += h.lost;
      return;
    }
    ss.dealt += h.lost;
    if (!h.dot) ss.hits++;
    if (e.kind !== 'soldier' || h.dot) return;
    const go = this.group(ss.gk, ss.side);
    const gi = this.group(es.gk, es.side);
    go.outRaw += h.raw;
    go.outArm += afterArmour;
    go.outMix[mixIdx(h.mult)]++;
    gi.inRaw += h.raw;
    gi.inArm += afterArmour;
    gi.inMix[mixIdx(h.mult)]++;
    if (h.ant) {
      go.antDmg += h.lost;
      if (this.newEngagement(`ant ${go.key}>${gi.key}`, t)) go.anticipated++;
    }
    if (h.amb) {
      go.ambDmg += h.lost;
      if (this.newEngagement(`amb ${go.key}>${gi.key}`, t)) {
        go.ambushes++;
        gi.ambushed++;
      }
    }
  }
  private newEngagement(k: string, t: number): boolean {
    const last = this.lastEng.get(k);
    this.lastEng.set(k, t);
    return last === undefined || t - last > ENGAGE_GAP;
  }
  /** A riot shield turned shots away: what they would have done. */
  riot(e: Who, amount: number): void {
    this.unit(e).blockRiot += amount;
  }
  /** Healing: by a unit (medkit, med pack, Patch up), or by a room / rest when `by` is null. */
  heal(by: Who | null, to: Who, amount: number): void {
    if (amount <= 0) return;
    this.unit(to).healRecv += amount;
    if (by) this.unit(by).healed += amount;
    else this.roomHeal[to.side] += amount;
  }
  /** A soldier died: the killing blow and everyone who hurt it in the last 10 s. */
  death(t: number, e: Who, killer: Who | null, hitBy: Map<number, number>, byId: (id: number) => Who | undefined): void {
    this.unit(e).fate = 'dead';
    if (e.kind !== 'soldier') return;
    if (killer && killer.side !== e.side) this.unit(killer).finals++;
    const seen = new Set<number>();
    for (const [id, at] of hitBy) {
      if (t - at > 10) continue;
      const w = byId(id);
      if (!w || w.side === e.side || seen.has(id)) continue;
      seen.add(id);
      this.unit(w).kills++;
    }
    // a burning target killed by the burn, with its shooter not in hitBy any more
    if (killer && killer.side !== e.side && !seen.has(killer.id)) this.unit(killer).kills++;
  }

  /** A serialisable copy for the end screen and the wave history; every soldier gets a row. */
  snapshot(wave: number, all: (Who & { alive: boolean; retreated: boolean })[]): WaveStats {
    for (const u of all) {
      if (u.kind !== 'soldier' && u.kind !== 'turret') continue;
      const s = this.unit(u);
      s.fate = u.retreated ? 'retreated' : u.alive ? 'alive' : 'dead';
      this.group(s.gk, s.side);
    }
    const units = [...this.units.values()].filter((s) => s.kind === 'soldier' || s.kind === 'turret' || s.kind === 'charge').map((s) => ({ ...s }));
    const groups = [...this.groups.values()].map((g) => ({ ...g, outMix: [...g.outMix] as [number, number, number], inMix: [...g.inMix] as [number, number, number] }));
    return { wave, units, groups, roomHeal: { ...this.roomHeal } };
  }
}
