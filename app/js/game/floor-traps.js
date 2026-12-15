// Places traps on a generated floor. Settings: data/traps.json (placement) and the
// dungeon's trapOrigins. Made traps prefer narrow passages; natural traps go anywhere.
// Deterministic: uses the floor's RNG stream, after everything else is placed.

import { getCell, chebyshev } from './grid.js?v=0.18.11';

const DIRS_4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// Walls on two opposite sides: a passage goblins would string a trap across.
function isChokepoint(grid, x, y) {
  const wall = (cx, cy) => getCell(grid, cx, cy) === 'wall';
  return (wall(x - 1, y) && wall(x + 1, y)) || (wall(x, y - 1) && wall(x, y + 1));
}

// candidates: [[x, y], ...] reachable floor tiles (no stairs, lair or monsters).
export function placeTraps(data, rng, grid, candidates, start) {
  const settings = data.traps;
  const origins = new Set(data.dungeon.trapOrigins ?? []);
  const nearBoss = data.floorNumber >= data.totalFloors - 1; // no drops into the boss floor
  const pool = settings.types.filter((t) => origins.has(t.origin) && !(t.notBeforeBossFloor && nearBoss));
  if (!pool.length) return [];

  const p = settings.placement;
  const count = rng.range(data.floorNumber === 1 ? p.firstFloor : p.perFloor);
  const open = candidates.filter(([x, y]) => getCell(grid, x, y) === 'floor'
    && chebyshev(x, y, start[0], start[1]) >= p.minDistanceFromStart);
  const chokepoints = open.filter(([x, y]) => isChokepoint(grid, x, y));

  const traps = [];
  const clear = ([x, y]) => traps.every((t) => chebyshev(t.x, t.y, x, y) >= p.minSpacing);
  for (let i = 0; i < count; i++) {
    const def = rng.weighted(pool);
    const preferChoke = def.origin === 'made' && rng.chance(p.chokepointChance);
    const choices = (preferChoke ? chokepoints : open).filter(clear);
    const spot = choices.length ? rng.pick(choices) : null;
    if (!spot) continue;
    const trap = { id: def.id, x: spot[0], y: spot[1], known: false, disarm: 0 };
    if (def.effect.push) trap.dir = rng.pick(DIRS_4);
    traps.push(trap);
  }
  return traps;
}

