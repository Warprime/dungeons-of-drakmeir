// Treasure (Eric's treasure sheet, data/treasure.json): gold piles and chest types. Both roll down a
// list from rarest to most common; the first roll that succeeds wins, so the rarest always keeps its
// own chance however long the list gets. Chests only roll among the types allowed on the floor, and
// the most common one allowed always succeeds. Deterministic (seeded rng).

// The first entry whose chance roll succeeds; the last one always does.
export function rollDown(rng, list) {
  for (let i = 0; i < list.length - 1; i++) if (rng.chance(list[i].chance)) return list[i];
  return list[list.length - 1];
}

const floorScale = (data, floor) => 1 + (data.treasure.gold.bonusPerFloor ?? 0) * (Math.max(1, floor) - 1);

// A gold pile: its look (coins ... hoard) and the amount that look holds on this floor. scale: a
// part of a pile (a smashed crate holds half).
export function rollGold(rng, data, floor, scale = 1) {
  const pile = rollDown(rng, data.treasure.gold.piles);
  return { gold: Math.max(1, Math.round(rng.range(pile.amount) * floorScale(data, floor) * scale)), look: pile.id };
}

// The look for a fixed amount of gold (a den's stash): the biggest pile it would fill on this floor.
export function goldLook(data, amount, floor = 1) {
  const base = amount / floorScale(data, floor);
  const piles = data.treasure.gold.piles; // rarest first
  return (piles.find((p) => base >= p.amount[0]) ?? piles[piles.length - 1]).id;
}

export const chestType = (data, id) => data.treasure.chests.types.find((t) => t.id === id) ?? null;

// The chest types that can turn up on this floor (rarest first). Boss-only chests never roll.
export function chestTypesFor(data, floor) {
  return data.treasure.chests.types.filter((t) => !t.bossOnly && t.floors
    && floor >= t.floors[0] && (t.floors[1] == null || floor <= t.floors[1]));
}

// A chest type for this floor. bonus: floors deeper (goblin camps and boss lairs: campFloorBonus).
export function rollChest(rng, data, floor, bonus = 0) {
  return rollDown(rng, chestTypesFor(data, floor + bonus));
}

// A Mimic takes the look of a chest that would turn up on this floor; when it wakes it becomes the
// matching mimic (treasure.json chests mimic -> sprite look mimic.<mimic>).
export function disguiseAsChest(rng, data, m, floor) {
  const type = rollChest(rng, data, floor);
  Object.assign(m, { disguised: true, disguisedAs: 'chest', chestLook: type.id, mimicLook: type.mimic ?? null });
}
