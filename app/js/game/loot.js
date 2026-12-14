// Places items and gold on a floor at generation time (seeded), so a daily seed gives
// every player the same loot in the same places.

import { key } from './grid.js?v=0.12.2';

// open: [[x,y]...] walkable tiles; floor: floor number.
export function placeLoot(data, rng, open, floor, reserved) {
  const { config, dungeon } = data;
  const table = (dungeon.loot ?? []).filter((e) => (e.minFloor ?? 1) <= floor);
  const spots = open.filter(([x, y]) => !reserved.has(key(x, y)));
  const take = () => spots.splice(rng.int(0, spots.length - 1), 1)[0];
  const loot = [];

  const itemCount = table.length ? rng.range(config.floors.itemsPerFloor) : 0;
  for (let i = 0; i < itemCount && spots.length; i++) {
    const [x, y] = take();
    loot.push({ x, y, itemId: rng.weighted(table).id });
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
