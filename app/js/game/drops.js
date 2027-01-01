// Monster drops (Eric 2026-12-21): the tougher monsters carry something you get when they die.
// Decided when the floor is made (seeded, like keys), so a daily dungeon drops the same for everyone
// and replays match. Rules: treasure.json monsterDrops. 'good' items are magic gear: a ring or amulet,
// a wand or staff, a weapon or armor with a bonus, or an Upgrade scroll; others roll on the floor's
// ordinary loot table.

import { lootTable, rollEnchant, rollCurse, isGear, pickLoot, noteGiven } from './loot.js?v=0.20.35';
import { rollGold } from './treasure.js?v=0.20.35';

// Which drop rule a monster falls under (the strongest that fits), or null.
function dropKind(m) {
  if (m.risen) return null; // the risen dead carry nothing
  if (m.boss) return 'boss';
  const tier = m.promo?.tier;
  if (tier === 'unique' || tier === 'champion') return tier;
  if (tier === 'mod' || tier === 'role' || m.wandering) return 'special'; // variants, tribe roles, wandering monsters
  return null;
}

function ordinaryItem(data, rng, table) {
  const itemId = pickLoot(rng, table, data.uniques);
  return { itemId, upgrade: rollEnchant(data, rng, itemId), curse: rollCurse(data, rng, itemId) };
}

function goodItem(data, rng, table, rules) {
  const jewels = new Set([...(data.jewelry?.rings ?? []), ...(data.jewelry?.amulets ?? []), ...(data.foci?.items ?? [])].map((j) => j.id)); // foci count as jewelry here
  const left = data.uniques?.taken.size ? table.filter((e) => !data.uniques.taken.has(e.id)) : table; // one ring, amulet, staff of each a run
  const pools = {
    jewelry: left.filter((e) => jewels.has(e.id)),
    wand: left.filter((e) => /^(wand|staff)-/.test(e.id)),
    enchanted: left.filter((e) => isGear(data, e.id)),
  };
  const kinds = rules.good.filter((g) => (g.id ? true : pools[g.kind]?.length));
  if (!kinds.length) return ordinaryItem(data, rng, table);
  const kind = rng.weighted(kinds);
  if (kind.id) return { itemId: kind.id, upgrade: 0, curse: null };
  const itemId = rng.weighted(pools[kind.kind]).id;
  noteGiven(itemId, data.uniques);
  const upgrade = kind.kind === 'enchanted' ? rng.weighted(rules.enchantedPlus).value : 0;
  return { itemId, upgrade, curse: null }; // a good drop is never cursed
}

// Gives this floor's monsters their drops (m.drop: { itemId, upgrade, curse }). data needs dungeon.
export function assignDrops(monsters, data, rng, floor) {
  const rules = data.treasure?.monsterDrops;
  const table = lootTable(data, floor);
  if (!rules || !table.length) return;
  for (const m of monsters) {
    const rule = rules.tiers[dropKind(m)];
    if (!rule || !rng.chance(rule.chance)) {
      // Tomb Robbers (monsters.json stolen): no item, but a chance of the gold they've lifted.
      const stolen = !m.risen && data.monsters.find((d) => d.id === m.type)?.stolen;
      if (stolen && rng.chance(stolen.goldChance)) m.drop = rollGold(rng, data, floor, stolen.goldScale ?? 1);
      continue;
    }
    m.drop = rng.chance(rule.good ?? 0) ? goodItem(data, rng, table, rules) : ordinaryItem(data, rng, table);
  }
}
