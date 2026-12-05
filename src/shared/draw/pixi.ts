/** PixiJS backend for the drawing API (`mk.ts`). Kept apart so `mk.ts` has no PixiJS import. */
import type { GraphicsContext, Graphics } from 'pixi.js';
import type { PathFn } from './mk';

export const pixiPath =
  (g: GraphicsContext | Graphics): PathFn =>
  (pts, closed, s) => {
    const f = pts.flat();
    if (s.fill && closed) {
      g.poly(f, true).fill({ color: s.color, alpha: s.fill * s.alpha });
      if (s.width > 0) g.stroke({ width: s.width, color: s.color, alpha: s.alpha, cap: 'round', join: 'round' });
    } else if (s.width > 0) {
      g.poly(f, closed).stroke({ width: s.width, color: s.color, alpha: s.alpha, cap: 'round', join: 'round' });
    }
  };
