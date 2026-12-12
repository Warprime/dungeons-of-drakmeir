// Lines of flight for thrown potions, wand bolts and arrows.

import { getCell, chebyshev } from './grid.js';

// Bresenham line from (x0,y0) to (x1,y1), excluding the start.
export function line(x0, y0, x1, y1) {
  const points = [];
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0;
  let y = y0;
  while (!(x === x1 && y === y1)) {
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
    points.push([x, y]);
  }
  return points;
}

const monsterAt = (state, x, y) => state.monsters.find((m) => m.hp > 0 && m.x === x && m.y === y) ?? null;

// Traces a projectile from the player toward (tx, ty).
// opts: { range, pierce, intoWalls }
//   pierce: keep going through creatures (to max range), hitting each.
//   intoWalls: the blocking tile itself is the impact (bolts can ignite a barricade).
// Returns { path, impact: [x,y] | null, hits: [monster...], blocked }
export function trace(state, tx, ty, opts) {
  const { player } = state;
  let points = line(player.x, player.y, tx, ty);
  if (opts.pierce && points.length) {
    // Extend the line past the target to full range.
    const far = [player.x + (tx - player.x) * opts.range, player.y + (ty - player.y) * opts.range];
    points = line(player.x, player.y, far[0], far[1]);
  }
  const path = [];
  const hits = [];
  let impact = null;
  for (const [x, y] of points) {
    if (chebyshev(player.x, player.y, x, y) > opts.range) break;
    const cell = getCell(state.grid, x, y);
    if (cell === null) break;
    // Solid terrain (walls, barricades) stops projectiles; deep water does not.
    if (state.terrain[cell].blocksSight) {
      if (opts.intoWalls) { path.push([x, y]); impact = [x, y]; }
      return { path, impact: impact ?? path[path.length - 1] ?? null, hits, blocked: true };
    }
    path.push([x, y]);
    const m = monsterAt(state, x, y);
    if (m) {
      hits.push(m);
      if (!opts.pierce) return { path, impact: [x, y], hits, blocked: false };
    }
    if (!opts.pierce && x === tx && y === ty) break;
  }
  return { path, impact: path[path.length - 1] ?? null, hits, blocked: false };
}
