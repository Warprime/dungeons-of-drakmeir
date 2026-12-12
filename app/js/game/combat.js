// Damage formula (docs/balance.md §1):
//   dealt = weapon roll + upgrade;  taken = dealt - armor, minimum config.combat.minDamageTaken.

export function rollDamage(rng, damageRange, upgrade = 0) {
  return rng.range(damageRange) + upgrade;
}

export function applyArmor(rawDamage, armor, minDamage) {
  return Math.max(minDamage, rawDamage - armor);
}
