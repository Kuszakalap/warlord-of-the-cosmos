import { describe, expect, it } from 'vitest';
import { rng } from '@/shared/rng';
import { ARMOUR, ARMOUR_KEYS, DMG, FORMS, dps, genUnit, strongVs, thru, ttk, weakVs } from './units';

describe('unit model (spec/03)', () => {
  it('armour matrix is balanced by construction: every row and column holds the same values', () => {
    const sorted = [40, 60, 80, 100, 120];
    for (const a of ARMOUR_KEYS) expect([...ARMOUR[a].thru].sort((x, y) => x - y)).toEqual(sorted);
    for (const t of DMG) {
      const col = ARMOUR_KEYS.map((a) => thru(a, t) * 100).sort((x, y) => x - y);
      expect(col).toEqual([40, 40, 60, 60, 80, 80, 100, 100, 120, 120]);
    }
  });

  it('every damage type has two hard counters with different weaknesses', () => {
    for (const t of DMG) {
      const counters = ARMOUR_KEYS.filter((a) => strongVs(a) === t);
      expect(counters).toHaveLength(2);
      expect(weakVs(counters[0]!)).not.toBe(weakVs(counters[1]!));
    }
  });

  it('the shorter the reach, the higher the DPS (best one-handed weapon per band)', () => {
    const best = (d: number) =>
      (Object.keys(FORMS) as (keyof typeof FORMS)[])
        .filter((f) => FORMS[f].hands === 1)
        .map((f) => ({ f, v: dps(f, 'kinetic', null, d) }))
        .sort((a, b) => b.v - a.v)[0]!;
    expect(best(1).f).toBe('blade');
    expect(best(3).f).toBe('projector');
    expect(best(6).f).toBe('smg');
    expect(best(14).f).toBe('rifle');
    expect(best(26).f).toBe('marksman');
  });

  it('rifle time-to-kill on an armoured trooper spans 6.4–27.3 s (spec/03 §4.10)', () => {
    expect(ttk('rifle', 'kinetic', 'reflective', 130, 14)).toBeCloseTo(6.37, 1);
    expect(ttk('rifle', 'ion', 'mesh', 130, 14)).toBeCloseTo(27.3, 1);
  });

  it('generation is seeded and only puts two-handed weapons in one arm on heavy suits or exoskeletons', () => {
    const a = genUnit(rng(77));
    const b = genUnit(rng(77));
    expect(a).toEqual(b);
    const r = rng(5);
    for (let i = 0; i < 2000; i++) {
      const u = genUnit(r);
      if (FORMS[u.R.k].hands === 2 && u.L.kind !== 'both') expect(u.body === 'heavy' || u.rear === 'exo').toBe(true);
      if (u.L.kind === 'form') expect(FORMS[u.L.k].hands === 1 || u.body === 'heavy' || u.rear === 'exo').toBe(true);
    }
  });
});
