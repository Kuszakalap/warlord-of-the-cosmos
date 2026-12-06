import { describe, expect, it } from 'vitest';
import { RULES, PERSONALITY_KEYS, aiBuild, bfs, blockOf, checklist, exportLayout, importLayout, newState, placedOf, reroll, doors } from './hq';

describe('HQ builder rules', () => {
  it('AI builds are deterministic for a seed', () => {
    for (const seed of [1, 2, 42]) {
      const steps = (r: ReturnType<typeof aiBuild>) => r.steps.map((s) => [blockOf(r.st, s.id).fn, s.rot, s.ox, s.oy].join(':'));
      expect(steps(aiBuild(seed))).toEqual(steps(aiBuild(seed)));
    }
  });

  // 40 seeds in the regular check (~15 s); HQ_FULL=1 runs the full 200-seed check (~90 s).
  const N = process.env.HQ_FULL ? 200 : 40;
  it(`Balanced AI builds a valid HQ for ${N}/${N} seeds, command room RULES.CORE_PREF+ doors deep in almost all`, () => {
    let valid = 0;
    let deep = 0;
    for (let seed = 1; seed <= N; seed++) {
      const { st } = aiBuild(seed);
      if (checklist(st).ok) valid++;
      const core = placedOf(st, 'core')[0]!;
      const d = Math.min(...placedOf(st, 'entry').map((e) => bfs(st, [e]).get(core) ?? Infinity));
      if (d >= RULES.CORE_PREF) deep++;
    }
    expect(valid).toBe(N);
    // CORE_PREF is a preference (CORE_MIN is the rule); since 2026-12-06 the network rooms wait for the command room
    expect(deep).toBeGreaterThanOrEqual(Math.floor(N * 0.85));
  }, 120_000);

  it('every AI personality builds valid HQs (2026-12-06)', () => {
    for (const p of PERSONALITY_KEYS) for (let seed = 1; seed <= 6; seed++) expect(checklist(aiBuild(seed, p).st).ok, `${p} seed ${seed}`).toBe(true);
  }, 120_000);

  it('rerolls replace only marked, unplaced blocks', () => {
    const st = newState(9);
    const before = st.set.map((b) => b.id);
    const marked = [before[9]!, before[11]!];
    expect(reroll(st, marked)).toBe(true);
    st.set.forEach((b, i) => {
      if (marked.includes(before[i]!)) expect(b.id).not.toBe(before[i]);
      else expect(b.id).toBe(before[i]);
    });
    expect(st.rerolls).toBe(1);
  });

  it('layout export and import round-trip to the same doors', () => {
    const { st } = aiBuild(5);
    const back = importLayout(JSON.parse(JSON.stringify(exportLayout(st))));
    expect(doors(back).map((d) => [d.a, d.b, d.open])).toEqual(doors(st).map((d) => [d.a, d.b, d.open]));
    expect(checklist(back).ok).toBe(true);
  });
});
