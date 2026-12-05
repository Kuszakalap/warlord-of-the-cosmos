/**
 * Seeded random numbers (pillar P6: everything generated is reproducible from a seed).
 *
 * Mulberry32: tiny, fast, good enough for gameplay. This is the same generator the
 * template artifacts use, so seeds give the same results here as in those prototypes.
 * Never use Math.random() in simulation or generation code.
 */
export type Rng = () => number;

/** Returns a function giving floats in [0, 1), fully determined by `seed`. */
export function rng(seed: number): Rng {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer in [0, n). */
export const int = (r: Rng, n: number): number => Math.floor(r() * n);

/** One element of a non-empty list. */
export function pick<T>(r: Rng, list: readonly T[]): T {
  if (list.length === 0) throw new Error('pick() from an empty list');
  return list[int(r, list.length)] as T;
}

/** Derives an independent child seed, e.g. one per unit type or per battle. */
export const childSeed = (r: Rng): number => Math.floor(r() * 0x7fffffff) + 1;
