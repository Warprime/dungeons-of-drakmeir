// Field of view and line of sight, using rot.js precise shadowcasting.

import { hypot } from '../core/exact-math.js?v=0.19.48';
import PreciseShadowcasting from '../../vendor/rot/fov/precise-shadowcasting.js?v=0.19.48';
import { key, getCell } from './grid.js?v=0.19.48';

// env: the floor's tile-state map (steam blocks sight).
export function createVision(grid, terrain, env) {
  // from: the square a visibleFrom is cast from. Light always gets out of its own square: a burning
  // barricade blocks sight, but its fire still lights round it (Eric 2026-12-18).
  let from = null;
  const lightPasses = (x, y) => {
    if (from && x === from[0] && y === from[1]) return true;
    const cell = getCell(grid, x, y);
    return cell !== null && !terrain[cell].blocksSight && !env?.get(key(x, y))?.steam;
  };
  const fov = new PreciseShadowcasting(lightPasses, { topology: 8 });

  return {
    // Tiles visible from (x, y) within radius. Returns Map key -> distance.
    visibleFrom(x, y, radius) {
      const seen = new Map();
      if (radius <= 0) {
        seen.set(key(x, y), 0);
        return seen;
      }
      // rot.js computes square rings; trim to a circle so light looks round.
      const limit = radius + 0.5;
      from = [x, y];
      fov.compute(x, y, radius, (vx, vy) => {
        const d = hypot(vx - x, vy - y);
        if (d <= limit) seen.set(key(vx, vy), d);
      });
      from = null;
      return seen;
    },

    // The same answer as visibleFrom(...).has(target), much cheaper: shadowcasting goes out ring by
    // ring (square rings) and a square's visibility depends only on the rings inside it, so it stops
    // at the target's ring. Monsters ask this about every creature every turn.
    canSee(fromX, fromY, toX, toY, radius) {
      if (fromX === toX && fromY === toY) return true;
      if (radius <= 0 || hypot(toX - fromX, toY - fromY) > radius + 0.5) return false;
      const ring = Math.max(Math.abs(toX - fromX), Math.abs(toY - fromY));
      let seen = false;
      fov.compute(fromX, fromY, ring, (vx, vy) => { if (vx === toX && vy === toY) seen = true; });
      return seen;
    },
  };
}
