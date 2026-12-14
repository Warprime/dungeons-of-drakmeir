// Damage formula (docs/balance.md §1, §18):
//   dealt = weapon roll + upgrade;  taken = dealt - what armor blocks, minimum config.combat.minDamageTaken.
// What armor blocks depends on config.combat.armorModel (Eric 2026-12-13, after the armor investigation):
//   'random'  each hit, armor blocks a random amount from 0 up to its value (default)
//   'flat'    armor blocks its full value every hit (the old rule: 4 armor made most monsters do 1)
//   'percent' damage × 10 / (10 + armor)

export function rollDamage(rng, damageRange, upgrade = 0) {
  return rng.range(damageRange) + upgrade;
}

// combat: config.combat; rng: the seeded combat stream (only the random model uses it).
export function applyArmor(rawDamage, armor, combat, rng) {
  const a = Math.max(0, armor ?? 0);
  const min = combat.minDamageTaken ?? 1;
  if (!a) return Math.max(min, rawDamage);
  if (combat.armorModel === 'flat') return Math.max(min, rawDamage - a);
  if (combat.armorModel === 'percent') return Math.max(min, Math.round((rawDamage * 10) / (10 + a)));
  return Math.max(min, rawDamage - rng.int(0, a));
}
