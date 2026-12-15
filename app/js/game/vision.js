// Field of view and line of sight, using rot.js precise shadowcasting.

import PreciseShadowcasting from '../../vendor/rot/fov/precise-shadowcasting.js?v=0.18.14';
import { key, getCell } from './grid.js?v=0.18.14';

// env: the floor's tile-state map (steam blocks sight).
export function createVision(grid, terrain, env) {
  const lightPasses = (x, y) => {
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
      fov.compute(x, y, radius, (vx, vy) => {
        const d = Math.hypot(vx - x, vy - y);
        if (d <= limit) seen.set(key(vx, vy), d);
      });
      return seen;
    },

    canSee(fromX, fromY, toX, toY, radius) {
      return this.visibleFrom(fromX, fromY, radius).has(key(toX, toY));
    },
  };
}
