import { describe, expect, it } from 'vitest';
import { childSeed, int, pick, rng } from './rng';

describe('rng', () => {
  it('is deterministic for a seed', () => {
    const a = rng(4242);
    const b = rng(4242);
    for (let i = 0; i < 100; i++) expect(a()).toBe(b());
  });

  it('gives different streams for different seeds', () => {
    expect(rng(1)()).not.toBe(rng(2)());
  });

  it('stays in [0, 1)', () => {
    const r = rng(7);
    for (let i = 0; i < 10_000; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('matches the template artifacts (seed 4242)', () => {
    // First value of the generator used in the Unit recognition chart; keeps old seeds valid.
    expect(rng(4242)()).toBeCloseTo(0.5467061335220933, 12);
  });

  it('int, pick and childSeed behave', () => {
    const r = rng(9);
    for (let i = 0; i < 1000; i++) expect(int(r, 5)).toBeLessThan(5);
    expect(['a', 'b', 'c']).toContain(pick(r, ['a', 'b', 'c']));
    expect(() => pick(r, [])).toThrow();
    expect(childSeed(rng(3))).toBe(childSeed(rng(3)));
  });
});
