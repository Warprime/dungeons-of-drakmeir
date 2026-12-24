// Field of view and line of sight, using rot.js precise shadowcasting.

import { hypot } from '../core/exact-math.js?v=0.19.95';
import PreciseShadowcasting from '../../vendor/rot/fov/precise-shadowcasting.js?v=0.19.95';
import { key, getCell } from './grid.js?v=0.19.95';

// The first square that stops a straight line from one point to another (squares' middles), [x, y],
// or null. passes(x, y): does this square let the line through. A point exactly on the edge or corner
// of squares is stopped only if all of them block (a shot grazing a corner diagonally gets past, as a
// diagonal step does); the end square never blocks, nor do the start's own squares.
// Sight (createVision lineBlock) and shots (projectiles.js trace, Eric 2026-12-23) both use it.
export function lineBlockWith(passes, ax, ay, bx, by) {
  const steps = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 8);
  const half = (v) => Math.abs(v - Math.floor(v) - 0.5) < 1e-9;
  const opts = (v) => (half(v) ? [Math.floor(v), Math.ceil(v)] : [Math.round(v)]);
  for (let i = 1; i < steps; i++) {
    const px = ax + ((bx - ax) * i) / steps;
    const py = ay + ((by - ay) * i) / steps;
    let open = false;
    let shut = null;
    for (const cx of opts(px)) for (const cy of opts(py)) {
      if ((cx === Math.round(bx) && cy === Math.round(by)) || passes(cx, cy)) open = true;
      else shut ??= [cx, cy];
    }
    if (!open && !(Math.abs(px - ax) < 1 && Math.abs(py - ay) < 1)) return shut; // its own squares never block
  }
  return null;
}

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

    // A straight look from one point to another (squares' middles; a 2×2 creature's middle is
    // between its squares): nothing that blocks sight on the line between them. Stricter than
    // canSee, which counts a square as seen if any sliver of it shows: a lone statue hides only
    // what is right behind it from canSee, but anything it sits across from here (the Basilisk's
    // stare). A line that runs exactly along the edge of two squares is stopped only if both block.
    clearLine(ax, ay, bx, by) {
      return !this.lineBlock(ax, ay, bx, by);
    },

    // The first square that stops that straight look, [x, y], or null if nothing does.
    lineBlock(ax, ay, bx, by) {
      return lineBlockWith(lightPasses, ax, ay, bx, by);
    },
  };
}
