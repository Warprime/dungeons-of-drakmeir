// Damage formula (docs/balance.md §1, §18):
//   dealt = weapon roll + upgrade;  taken = dealt - what armor blocks, minimum config.combat.minDamageTaken.
// What armor blocks depends on config.combat.armorModel (Eric 2026-12-13, after the armor investigation):
//   'random'  each hit, armor blocks a random amount from 0 up to its value (default)
//   'flat'    armor blocks its full value every hit (the old rule: 4 armor made most monsters do 1)
//   'percent' damage × 10 / (10 + armor)
//   'perPoints' every config.combat.armorPerPoint armor stops 1 damage, every hit (Eric 2026-12-23: armor 10 stops 3);
//               the points left over are a chance of 1 more (Eric 2026-12-31: armor 4 stops 1, and 2 a third of the time)

// Incorporeal (the Ghost: monsters.json incorporeal.mundaneMult): ordinary weapons and claws do part
// of their damage (Eric 2026-12-21: half). magic: a weapon with a bonus; spells, fire and holy water
// don't come through here and always do full damage.
export function throughIncorporeal(def, dealt, magic = false) {
  if (!def?.incorporeal || magic || dealt <= 0) return dealt;
  return Math.max(1, Math.floor(dealt * def.incorporeal.mundaneMult));
}

// Weakened (the Banshee's Wail, Eric 2026-12-22): while it lasts your blows and shots do part of their
// damage (player.conditions.weakened: { turns, mult }; mult 0.5 is Claude's), at least 1.
export function weakenedBlow(player, dealt) {
  const w = player?.conditions?.weakened;
  if (!w || dealt <= 0) return dealt;
  return Math.max(1, Math.floor(dealt * w.mult));
}

export function rollDamage(rng, damageRange, upgrade = 0) {
  return rng.range(damageRange) + upgrade;
}

// Does armor stop this attack? Not fire, frost or lightning (config.combat.armorSkips: armor stops
// weapons, never magic; Eric 2026-12-23), nor anything marked ignoresArmor.
export const armorStops = (attack, combat) => !attack?.ignoresArmor && !(combat.armorSkips ?? []).includes(attack?.element);

// combat: config.combat; rng: the seeded combat stream (only the random model uses it).
export function applyArmor(rawDamage, armor, combat, rng) {
  const a = Math.max(0, armor ?? 0);
  const min = combat.minDamageTaken ?? 1;
  if (!a) return Math.max(min, rawDamage);
  if (combat.armorModel === 'flat') return Math.max(min, rawDamage - a);
  if (combat.armorModel === 'percent') return Math.max(min, Math.round((rawDamage * 10) / (10 + a)));
  if (combat.armorModel === 'perPoints') { // every armorPerPoint stops 1; the points left over are that many chances in armorPerPoint of 1 more (Eric 2026-12-31)
    const per = combat.armorPerPoint ?? 3;
    const whole = Math.floor(a / per);
    const rest = a - whole * per;
    return Math.max(min, rawDamage - whole - (rest > 0 && rng.int(1, per) <= rest ? 1 : 0));
  }
  return Math.max(min, rawDamage - rng.int(0, a));
}

// What the Slayers add against monster m (def: its monsters.json entry): a family's Bane, and Giant
// Killer against bosses, uniques and champions (Eric 2026-12-31).
const CHAMPIONS = ['champion', 'unique', 'boss'];
export function slayerBonus(p, m, def) {
  return (p.slayers?.[def.family] ?? 0) + (p.championDamage && (m?.boss || CHAMPIONS.includes(m?.promo?.tier)) ? p.championDamage : 0);
}
