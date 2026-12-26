// Places chests on a generated floor: tucked into nooks when possible, and goblin-trapped about half
// the time. Each chest's type (crate ... gold chest) rolls from treasure.json by floor; the type sets
// how much is inside and how much better than the floor it is.
// Settings: dungeon.chests, treasure.json chests; chest trap types: data/traps.json (origin "chest"). Deterministic.

import { hypot } from '../core/exact-math.js?v=0.20.20';
import { getCell, setCell, chebyshev, DIRS_8 } from './grid.js?v=0.20.20';
import { rollEnchant, rollCurse, lootTable, pickLoot } from './loot.js?v=0.20.20';
import { rollGold, rollChest } from './treasure.js?v=0.20.20';

const isNook = (grid, x, y) => DIRS_8.filter(([dx, dy]) => getCell(grid, x + dx, y + dy) === 'wall').length >= 5;

// What's inside one chest: count items, each gold (dungeon chests goldChance; a rolled pile) or loot from table.
export function rollContents(rng, data, count, table, floor) {
  const contents = [];
  const enchantRng = rng.fork('enchant');
  const curseRng = rng.fork('curse');
  const n = rng.range(count);
  for (let k = 0; k < n; k++) {
    if (rng.chance(data.dungeon.chests?.goldChance ?? 0) || !table.length) contents.push(rollGold(rng, data, floor));
    else {
      const itemId = pickLoot(rng, table, data.uniques);
      contents.push({ itemId, upgrade: rollEnchant(data, enchantRng, itemId), curse: rollCurse(data, curseRng, itemId) });
    }
  }
  return contents;
}

// One chest at (x, y): its type for this floor, and what's inside. bonus: goblin camps and boss lairs
// roll the type as if deeper (treasure.json campFloorBonus). Returns { x, y, type, contents }.
export function makeChest(rng, data, floor, x, y, bonus = 0) {
  return chestOfType(rng, data, floor, x, y, rollChest(rng, data, floor, bonus));
}
// Extra items a home's chests always hold (homes.json chest.extras: goblin camps keep Oil Flasks).
export function addExtras(rng, chest, extras) {
  for (const e of extras ?? []) for (let n = rng.range(e.count); n > 0; n--) chest.contents.push({ itemId: e.itemId, upgrade: 0, curse: null });
  return chest;
}
const chestOfType = (rng, data, floor, x, y, type) => ({ x, y, type: type.id, contents: rollContents(rng, data, type.contents, lootTable(data, floor + type.lootFloorBonus), floor) });

// The boss's own chest (treasure.json bossOnly: the Dragon Chest) at the back of its lair: the floor
// square furthest from the middle, at least 2 from where the boss waits. Its own rng stream.
export function placeBossChest(data, rng, grid, lair) {
  const type = data.treasure.chests.types.find((t) => t.bossOnly);
  if (!type || !lair) return null;
  const { room, boss } = lair;
  const mx = (room.x0 + room.x1) / 2;
  const my = (room.y0 + room.y1) / 2;
  const size = boss.size ?? 1;
  const nearBoss = (x, y) => x >= boss.x - 2 && x <= boss.x + size + 1 && y >= boss.y - 2 && y <= boss.y + size + 1;
  let best = null;
  for (let y = room.y0 + 1; y <= room.y1 - 1; y++) {
    for (let x = room.x0 + 1; x <= room.x1 - 1; x++) {
      if (getCell(grid, x, y) !== 'floor' || nearBoss(x, y)) continue;
      const d = hypot(x - mx, y - my) + rng.next() * 0.1;
      if (!best || d > best.d) best = { x, y, d };
    }
  }
  if (!best) return null;
  setCell(grid, best.x, best.y, 'chest');
  return chestOfType(rng, data, data.floorNumber, best.x, best.y, type);
}

// candidates: [[x, y], ...] free floor tiles. Returns { chests, traps }.
export function placeChests(data, rng, grid, candidates, start) {
  const c = data.dungeon.chests;
  if (!c) return { chests: [], traps: [] };
  const open = candidates.filter(([x, y]) => getCell(grid, x, y) === 'floor' && chebyshev(x, y, start[0], start[1]) >= c.minDistanceFromStart);
  const nooks = open.filter(([x, y]) => isNook(grid, x, y));
  const trapTypes = data.traps?.types.filter((t) => t.origin === 'chest') ?? [];

  const chests = [];
  const traps = [];
  const count = rng.range(data.floorNumber === 1 ? c.firstFloor : c.perFloor);
  for (let i = 0; i < count; i++) {
    const pool = (nooks.length && rng.chance(c.nookChance) ? nooks : open)
      .filter(([x, y]) => chests.every((ch) => chebyshev(ch.x, ch.y, x, y) > 3));
    if (!pool.length) break;
    const [x, y] = rng.pick(pool);
    setCell(grid, x, y, 'chest');
    chests.push(makeChest(rng, data, data.floorNumber, x, y));
    if (trapTypes.length && rng.chance(c.trappedChance)) {
      traps.push({ id: rng.weighted(trapTypes).id, x, y, known: false, disarm: 0 });
    }
  }
  return { chests, traps };
}
