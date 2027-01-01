// Camp loot (Eric): smashing a crate or barrel can turn up gold or an item (terrain.json breakLoot),
// and a heap of plunder or a pile of mining tools can be searched once (terrain.json search: Search
// while standing on it or next to it): a chance of one of its items, else a chance of gold. Burning them destroys whatever was inside. Seeded (the combat rng).
// ctx: game.js's context (state, data, dungeon, rng, spawnLoot, log, text).
// What a square holds is rolled from its own seed (run, floor, square) when the floor is built
// (rollCampLoot, Eric 2026-12-29), the same for every player of a daily whatever they break first, so
// Treasure Hunter can tell which ones have something inside (hasLoot).

import { chebyshev, getCell, key } from './grid.js?v=0.20.32';
import { rollGold } from './treasure.js?v=0.20.32';
import { lootTable, rollEnchant, rollCurse, pickLoot } from './loot.js?v=0.20.32';
import { createRng, hashString } from '../core/rng.js?v=0.20.32';

const squareRng = (state, x, y) => createRng(hashString(`${state.run.seed}:loot:${state.run.floor}:${x},${y}`));

// What breaking (t.breakLoot) or searching (t.search) square (x, y) turns up: a list of loot specs,
// with the search's log line. Pure: the same answer every time for the same square.
function contents(state, data, dungeon, t, x, y, record = true) {
  const rolled = state.campLoot?.get(key(x, y));
  if (rolled) return rolled;
  return rollSquare(state, data, dungeon, t, x, y, record);
}

// Every crate, barrel, cart and heap on the floor, rolled as the floor is built, in map order (state.campLoot:
// square -> what it holds). A ring, amulet or staff in one counts as given then, as floor loot does
// (loot.js uniques), so the next floors' loot doesn't depend on what this player broke open.
export function rollCampLoot(state, data, dungeon) {
  state.campLoot = new Map();
  const { width, height } = state.grid;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const t = state.terrain[getCell(state.grid, x, y)];
      if (t?.breakLoot || t?.search) state.campLoot.set(key(x, y), rollSquare(state, data, dungeon, t, x, y, true));
    }
  }
}

// A square's contents from its own seed. Squares that weren't there when the floor was built (none
// yet) are rolled when opened, without counting toward the run's one-of-each (record false).
function rollSquare(state, data, dungeon, t, x, y, record) {
  const rng = squareRng(state, x, y);
  const floor = state.run.floor;
  const b = t.breakLoot;
  if (b) {
    const found = [];
    if (rng.chance(b.goldChance ?? 0)) found.push(rollGold(rng, data, floor, b.goldScale ?? 1));
    if (rng.chance(b.itemChance ?? 0)) {
      const table = lootTable({ ...data, dungeon }, floor + (b.itemFloorBonus ?? 0));
      if (table.length) {
        const itemId = pickLoot(rng, table, state.run.uniques, record); // record false: Treasure Hunter only looking
        found.push({ itemId, upgrade: rollEnchant(data, rng, itemId), curse: rollCurse(data, rng, itemId) });
      }
    }
    return found;
  }
  const s = t.search;
  if (!s) return [];
  if (s.items?.length && rng.chance(s.itemChance ?? 0)) return [{ itemId: rng.weighted(s.items).id }];
  if (rng.chance(s.goldChance ?? 0)) return [rollGold(rng, data, floor, s.goldScale ?? 1)];
  return [];
}

// Treasure Hunter: note which seen squares hold something (state.treasureMarks, drawn by
// render/treasure-glow.js). A remembered square keeps its mark until seen again.
export function markTreasure(state, data, dungeon) {
  if (!state.player.treasureHunter) return;
  const marks = (state.treasureMarks ??= new Set());
  for (const k of state.visible.keys()) {
    const [x, y] = k.split(',').map(Number);
    if (hasLoot(state, data, dungeon, x, y)) marks.add(k); else marks.delete(k);
  }
}

// Treasure Hunter: does this square still hold something?
export function hasLoot(state, data, dungeon, x, y) {
  const t = state.terrain[getCell(state.grid, x, y)];
  if (!t?.breakLoot && !t?.search) return false;
  if (t.search && state.searched?.has(key(x, y))) return false;
  return contents(state, data, dungeon, t, x, y, false).length > 0;
}

// Something smashed at (x, y), terrain t: what falls out of it.
export function breakLoot(ctx, t, x, y) {
  const b = t.breakLoot;
  if (!b) return;
  const { state, data, log, text } = ctx;
  const found = contents(state, data, ctx.dungeon, t, x, y, false);
  state.campLoot?.set(key(x, y), []); // emptied
  for (const c of found) ctx.spawnLoot(x, y, c);
  if (found.length) log(text.log[t.lootLine] ?? text.log.breakLoot, { target: t.name.toLowerCase() });
}

// Search: rummage through each unsearched heap of plunder you stand on or next to. Returns true if
// any was searched. state.searched: squares already gone through.
export function rummage(ctx) {
  const { state, data, log, text } = ctx;
  const { player } = state;
  let any = false;
  for (let y = player.y - 1; y <= player.y + 1; y++) {
    for (let x = player.x - 1; x <= player.x + 1; x++) {
      const t = state.terrain[getCell(state.grid, x, y)];
      const s = t?.search;
      if (!s || chebyshev(x, y, player.x, player.y) > 1) continue;
      state.searched ??= new Set();
      if (state.searched.has(key(x, y))) continue;
      state.searched.add(key(x, y));
      any = true;
      const [found] = contents(state, data, ctx.dungeon, t, x, y, false);
      state.campLoot?.set(key(x, y), []); // emptied
      if (found?.itemId) {
        ctx.spawnLoot(x, y, found);
        const name = ctx.catalog?.get(found.itemId)?.name ?? found.itemId;
        log(text.log.rummageItem, { target: t.name.toLowerCase(), item: `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}` });
      } else if (found) {
        ctx.spawnLoot(x, y, found);
        log(text.log.rummageGold, { target: t.name.toLowerCase(), gold: found.gold });
      } else log(text.log.rummageNothing, { target: t.name.toLowerCase() });
    }
  }
  return any;
}
