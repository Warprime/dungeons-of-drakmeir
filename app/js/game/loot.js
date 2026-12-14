// Places items and gold on a floor at generation time (seeded), so a daily seed gives
// every player the same loot in the same places.

import { key } from './grid.js?v=0.14.0';

// Found gear is sometimes secretly enchanted (config.identification.enchant). Returns the bonus (0 if none).
const GEAR = (data) => new Set([...data.weapons.melee, ...data.weapons.ranged, ...data.armor.body, ...(data.armor.helmet ?? []), ...(data.armor.boots ?? []), data.armor.shield].map((d) => d.id));
export function rollEnchant(data, rng, id) {
  const e = data.config.identification?.enchant;
  if (!e || !data.weapons || !data.armor || !GEAR(data).has(id) || !rng.chance(e.chance)) return 0;
  return rng.weighted(e.plus).value;
}

// open: [[x,y]...] walkable tiles; floor: floor number.
export function placeLoot(data, rng, open, floor, reserved) {
  const { config, dungeon } = data;
  const table = (dungeon.loot ?? []).filter((e) => (e.minFloor ?? 1) <= floor);
  const spots = open.filter(([x, y]) => !reserved.has(key(x, y)));
  const take = () => spots.splice(rng.int(0, spots.length - 1), 1)[0];
  const loot = [];
  const enchantRng = rng.fork('enchant'); // own stream: enchantments don't move anything else

  const itemCount = table.length ? rng.range(config.floors.itemsPerFloor) : 0;
  for (let i = 0; i < itemCount && spots.length; i++) {
    const [x, y] = take();
    const itemId = rng.weighted(table).id;
    loot.push({ x, y, itemId, upgrade: rollEnchant(data, enchantRng, itemId) });
  }

  const g = config.gold;
  const piles = rng.range(g.pilesPerFloor);
  for (let i = 0; i < piles && spots.length; i++) {
    const [x, y] = take();
    const amount = Math.round(rng.range(g.amount) * (1 + g.bonusPerFloor * (floor - 1)));
    loot.push({ x, y, gold: amount });
  }
  return loot;
}
