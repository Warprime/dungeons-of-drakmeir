// Lines of flight for thrown potions, wand bolts and arrows.

import { getCell, chebyshev, key } from './grid.js?v=0.20.34';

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

import { monsterAt } from './creatures.js?v=0.20.34';
import { lineBlockWith } from './vision.js?v=0.20.34';

// Traces a projectile from the player toward (tx, ty).
// opts: { range, pierce, intoWalls, seenOnly }
//   pierce: keep going through creatures (to max range), hitting each; a number: through that many, the
//     next one stops it (the Arcane Skull: 1).
//   intoWalls: the blocking tile itself is the impact (bolts can ignite a barricade).
//   seenOnly: for the aim preview, only what the player knows stops the line: a creature they can
//     see, a wall they've seen. Aiming into the dark mustn't reveal what's there.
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
  // Shots fly straight: one stops where the straight line to its target first crosses a wall (the rule
  // monsters' shots at you follow too; Eric 2026-12-23: cover behind a corner works both ways).
  // Aiming (seenOnly): only walls you know of stop it.
  const stops = (x, y) => {
    const c = getCell(state.grid, x, y);
    return c === null || (state.terrain[c].blocksSight && !state.terrain[c].shotsPass && (!opts.seenOnly || state.memory?.has(key(x, y))));
  };
  // One straight line, to the target (or as far as a piercing shot goes): where it first crosses a wall.
  const end = points[points.length - 1] ?? [tx, ty];
  const corner = lineBlockWith((cx, cy) => !stops(cx, cy), player.x, player.y, end[0], end[1]);
  const cornerAt = corner ? chebyshev(player.x, player.y, corner[0], corner[1]) : Infinity;
  for (const [x, y] of points) {
    if (chebyshev(player.x, player.y, x, y) > opts.range) break;
    const cell = getCell(state.grid, x, y);
    if (cell === null) break;
    if (chebyshev(player.x, player.y, x, y) >= cornerAt && !(x === corner[0] && y === corner[1] && stops(x, y))) {
      if (opts.intoWalls) { path.push(corner); impact = corner; }
      return { path, impact: impact ?? path[path.length - 1] ?? null, hits, blocked: true };
    }
    // Solid terrain (walls, barricades) stops projectiles; deep water does not, and shots fly past
    // a statue (terrain shotsPass).
    const k = key(x, y);
    if (state.terrain[cell].blocksSight && !state.terrain[cell].shotsPass && (!opts.seenOnly || state.memory?.has(k))) {
      if (opts.intoWalls) { path.push([x, y]); impact = [x, y]; }
      return { path, impact: impact ?? path[path.length - 1] ?? null, hits, blocked: true };
    }
    path.push([x, y]);
    const m = monsterAt(state, x, y);
    if (m && (!opts.seenOnly || (!m.hidden && !m.disguised && state.visible?.has(k)))) {
      hits.push(m);
      if (!opts.pierce || (opts.pierce !== true && hits.length > opts.pierce)) return { path, impact: [x, y], hits, blocked: false };
    }
    if (!opts.pierce && x === tx && y === ty) break;
  }
  return { path, impact: path[path.length - 1] ?? null, hits, blocked: false };
}
