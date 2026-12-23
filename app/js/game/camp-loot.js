// Camp loot (Eric): smashing a crate or barrel can turn up gold or an item (terrain.json breakLoot),
// and a heap of plunder or a pile of mining tools can be searched once (terrain.json search: Search
// while standing on it or next to it): a chance of one of its items, else a chance of gold. Burning them destroys whatever was inside. Seeded (the combat rng).
// ctx: game.js's context (state, data, dungeon, rng, spawnLoot, log, text).

import { chebyshev, getCell, key } from './grid.js?v=0.19.87';
import { rollGold } from './treasure.js?v=0.19.87';
import { lootTable, rollEnchant, rollCurse } from './loot.js?v=0.19.87';

// Something smashed at (x, y), terrain t: what falls out of it.
export function breakLoot(ctx, t, x, y) {
  const b = t.breakLoot;
  if (!b) return;
  const { state, data, rng, log, text } = ctx;
  const floor = state.run.floor;
  let found = false;
  if (rng.chance(b.goldChance ?? 0)) { ctx.spawnLoot(x, y, rollGold(rng, data, floor, b.goldScale ?? 1)); found = true; }
  if (rng.chance(b.itemChance ?? 0)) {
    const table = lootTable({ ...data, dungeon: ctx.dungeon }, floor + (b.itemFloorBonus ?? 0));
    if (table.length) {
      const itemId = rng.weighted(table).id;
      ctx.spawnLoot(x, y, { itemId, upgrade: rollEnchant(data, rng, itemId), curse: rollCurse(data, rng, itemId) });
      found = true;
    }
  }
  if (found) log(text.log[t.lootLine] ?? text.log.breakLoot, { target: t.name.toLowerCase() });
}

// Search: rummage through each unsearched heap of plunder you stand on or next to. Returns true if
// any was searched. state.searched: squares already gone through.
export function rummage(ctx) {
  const { state, data, rng, log, text } = ctx;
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
      if (s.items?.length && rng.chance(s.itemChance ?? 0)) {
        const itemId = rng.weighted(s.items).id;
        ctx.spawnLoot(x, y, { itemId });
        const name = ctx.catalog?.get(itemId)?.name ?? itemId;
        log(text.log.rummageItem, { target: t.name.toLowerCase(), item: `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}` });
      } else if (rng.chance(s.goldChance ?? 0)) {
        const gold = rollGold(rng, data, state.run.floor, s.goldScale ?? 1);
        ctx.spawnLoot(x, y, gold);
        log(text.log.rummageGold, { target: t.name.toLowerCase(), gold: gold.gold });
      } else log(text.log.rummageNothing, { target: t.name.toLowerCase() });
    }
  }
  return any;
}
