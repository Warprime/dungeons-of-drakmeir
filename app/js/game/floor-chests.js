// Places chests on a generated floor: tucked into nooks when possible, holding better loot than
// the floor (rolled as if deeper), and goblin-trapped about half the time.
// Settings: dungeon.chests; chest trap types: data/traps.json (origin "chest"). Deterministic.

import { getCell, setCell, chebyshev, DIRS_8 } from './grid.js?v=0.18.13';
import { rollEnchant, rollCurse, lootTable } from './loot.js?v=0.18.13';

const isNook = (grid, x, y) => DIRS_8.filter(([dx, dy]) => getCell(grid, x + dx, y + dy) === 'wall').length >= 5;

// What's inside one chest (also used by goblin camps).
export function rollContents(rng, c, table, data = null) {
  const contents = [];
  const enchantRng = rng.fork('enchant');
  const curseRng = rng.fork('curse');
  const n = rng.range(c.contents);
  for (let k = 0; k < n; k++) {
    if (rng.chance(c.goldChance) || !table.length) contents.push({ gold: rng.range(c.gold) });
    else {
      const itemId = rng.weighted(table).id;
      contents.push({ itemId, upgrade: data ? rollEnchant(data, enchantRng, itemId) : 0, curse: data ? rollCurse(data, curseRng, itemId) : null });
    }
  }
  return contents;
}

// candidates: [[x, y], ...] free floor tiles. Returns { chests, traps }.
export function placeChests(data, rng, grid, candidates, start) {
  const c = data.dungeon.chests;
  if (!c) return { chests: [], traps: [] };
  const open = candidates.filter(([x, y]) => getCell(grid, x, y) === 'floor' && chebyshev(x, y, start[0], start[1]) >= c.minDistanceFromStart);
  const nooks = open.filter(([x, y]) => isNook(grid, x, y));
  const lootFloor = data.floorNumber + c.lootFloorBonus;
  const table = lootTable(data, lootFloor);
  const trapTypes = data.traps?.types.filter((t) => t.origin === 'chest') ?? [];

  const chests = [];
  const traps = [];
  const count = rng.range(data.floorNumber === 1 ? c.firstFloor : c.perFloor);
  for (let i = 0; i < count; i++) {
    const pool = (nooks.length && rng.chance(c.nookChance) ? nooks : open)
      .filter(([x, y]) => chests.every((ch) => chebyshev(ch.x, ch.y, x, y) > 3));
    if (!pool.length) break;
    const [x, y] = rng.pick(pool);
    const contents = rollContents(rng, c, table, data);
    setCell(grid, x, y, 'chest');
    chests.push({ x, y, contents });
    if (trapTypes.length && rng.chance(c.trappedChance)) {
      traps.push({ id: rng.weighted(trapTypes).id, x, y, known: false, disarm: 0 });
    }
  }
  return { chests, traps };
}
