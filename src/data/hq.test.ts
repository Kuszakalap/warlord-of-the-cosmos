import { describe, expect, it } from 'vitest';
import { aiBuild, bfs, blockOf, checklist, exportLayout, importLayout, newState, placedOf, reroll, doors } from './hq';
import ref from './hq.ref.json';

describe('HQ builder rules', () => {
  it('reproduces the prototype artifact builds exactly (seeds 1, 2, 3, 42, 777)', () => {
    for (const [seed, steps] of Object.entries(ref as Record<string, string[]>)) {
      const r = aiBuild(+seed);
      const got = r.steps.map((s) => {
        const b = blockOf(r.st, s.id);
        return [b.fn, b.kind, s.rot, s.ox, s.oy].join(':');
      });
      expect(got).toEqual(steps);
    }
  });

  // 40 seeds in the regular check (~15 s); HQ_FULL=1 runs the full 200-seed check (~90 s).
  const N = process.env.HQ_FULL ? 200 : 40;
  it(`Balanced AI builds a valid HQ for ${N}/${N} seeds, command room 5+ doors deep in almost all`, () => {
    let valid = 0;
    let deep = 0;
    for (let seed = 1; seed <= N; seed++) {
      const { st } = aiBuild(seed);
      if (checklist(st).ok) valid++;
      const core = placedOf(st, 'core')[0]!;
      const d = Math.min(...placedOf(st, 'entry').map((e) => bfs(st, [e]).get(core) ?? Infinity));
      if (d >= 5) deep++;
    }
    expect(valid).toBe(N);
    expect(deep).toBeGreaterThanOrEqual(N - Math.ceil(N / 40));
  }, 120_000);

  it('rerolls replace only marked, unplaced blocks', () => {
    const st = newState(9);
    const before = st.set.map((b) => b.id);
    const marked = [before[10]!, before[12]!];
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
