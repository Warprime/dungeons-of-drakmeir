// Places items and gold on a floor at generation time (seeded), so a daily seed gives
// every player the same loot in the same places.

import { key } from './grid.js?v=0.20.31';
import { rollGold } from './treasure.js?v=0.20.31';

// Found gear is sometimes secretly enchanted (config.identification.enchant). Returns the bonus (0 if none).
const GEAR = (data) => new Set([...data.weapons.melee, ...data.weapons.ranged, ...data.armor.body, ...(data.armor.helmet ?? []), ...(data.armor.boots ?? []), data.armor.shield].map((d) => d.id));
export const isGear = (data, id) => !!data.weapons && !!data.armor && GEAR(data).has(id);
export function rollEnchant(data, rng, id) {
  const e = data.config.identification?.enchant;
  if (!e || !data.weapons || !data.armor || !GEAR(data).has(id) || !rng.chance(e.chance)) return 0;
  return rng.weighted(e.plus).value;
}

// Jewelry sometimes carries a curse (jewelry.json curses). Returns the curse id, or null.
export function rollCurse(data, rng, id) {
  const j = data.jewelry;
  if (!j || ![...j.rings, ...j.amulets].some((r) => r.id === id) || !rng.chance(j.curses.chance)) return null;
  return rng.weighted(j.curses.list).id;
}

// The loot table for a floor: the dungeon's entries allowed this deep, with group entries
// ({ group: 'jewelry', weight }) split among that group's items by their own weights; { group: 'foci' } the same (foci.json).
export function lootTable(data, floor) {
  const out = [];
  for (const e of data.dungeon.loot ?? []) {
    if ((e.minFloor ?? 1) > floor) continue;
    if (e.group !== 'jewelry' && e.group !== 'foci') { out.push(e); continue; }
    const group = e.group === 'foci' ? data.foci?.items ?? [] : [...(data.jewelry?.rings ?? []), ...(data.jewelry?.amulets ?? [])];
    const items = group.filter((r) => (r.minFloor ?? 1) <= floor && !r.kitOnly); // kitOnly: an item only a starting kit has (none now)
    if (!items.length) continue;
    const total = items.reduce((a, r) => a + r.weight, 0);
    for (const r of items) out.push({ id: r.id, weight: (e.weight * r.weight) / total });
  }
  return out;
}

// One of each per run (Eric 2026-12-26): rings, amulets, staffs and foci (a staff takes both hands; two of
// the same ring or amulet are no use). Wands can repeat. uniques: { ids, taken } (game.js state.run.uniques;
// taken: those already placed anywhere this run, as loot, in a chest or crate, or as a monster's drop).
export function uniqueIds(data) {
  const staffs = (data.magic?.items ?? []).filter((m) => m.kind === 'staff');
  return new Set([...(data.jewelry?.rings ?? []), ...(data.jewelry?.amulets ?? []), ...staffs, ...(data.foci?.items ?? [])].map((d) => d.id)); // foci too (Eric 2026-12-31)
}
// The table without what this run has already given out (all of it if that would leave nothing).
export function available(table, uniques) {
  if (!uniques?.taken.size) return table;
  const left = table.filter((e) => !uniques.taken.has(e.id));
  return left.length ? left : table;
}
// Marks an item as given, if it's one of the once-per-run kind.
export function noteGiven(itemId, uniques) {
  if (uniques?.ids.has(itemId)) uniques.taken.add(itemId);
}
// An item from the table, not one already given this run. record false: only looking (Treasure Hunter).
export function pickLoot(rng, table, uniques, record = true) {
  const itemId = rng.weighted(available(table, uniques)).id;
  if (record) noteGiven(itemId, uniques);
  return itemId;
}

// open: [[x,y]...] walkable tiles; floor: floor number.
export function placeLoot(data, rng, open, floor, reserved) {
  const { config } = data;
  const table = lootTable(data, floor);
  const spots = open.filter(([x, y]) => !reserved.has(key(x, y)));
  const take = () => spots.splice(rng.int(0, spots.length - 1), 1)[0];
  const loot = [];
  const enchantRng = rng.fork('enchant'); // own stream: enchantments don't move anything else
  const curseRng = rng.fork('curse');

  const itemCount = table.length ? rng.range(config.floors.itemsPerFloor) : 0;
  for (let i = 0; i < itemCount && spots.length; i++) {
    const [x, y] = take();
    const itemId = pickLoot(rng, table, data.uniques);
    loot.push({ x, y, itemId, upgrade: rollEnchant(data, enchantRng, itemId), curse: rollCurse(data, curseRng, itemId) });
  }

  // Gold piles: each rolls its look and amount from treasure.json (coins ... hoard).
  const piles = rng.range(config.gold.pilesPerFloor);
  for (let i = 0; i < piles && spots.length; i++) {
    const [x, y] = take();
    loot.push({ x, y, ...rollGold(rng, data, floor) });
  }
  return loot;
}
