// Sneak attacks (Eric 2026-12-16). Anyone can make one, with any weapon, on a creature that is off
// guard: it doesn't know you're there (asleep or unaware), or it's busy with something else. The busy
// states that count are listed in weapons.json (sneakAttack.offGuard).
// A sneak hit does the weapon's max damage (enchantment and Strong count) + the Sneak Attack perk;
// a dagger then multiplies it (families.dagger.sneakAttack.multiplier). Only the first hit you ever
// land on a creature can be a sneak hit (m.struck).
// With a dagger in the off hand and another weapon in the main hand, you sneak-stab with the dagger
// (Eric 2026-12-16: "you can only achieve the max effect of the off hand"): its damage, its x3, and
// only its ability (no bleed from the sword).

import { PLAYER } from './behaviour.js?v=0.19.40';

// What each busy state looks like on a creature.
const BUSY = {
  feeding: (m) => m.feeding > 0,
  // Its foe is another creature still alive, or it bit one this turn or last.
  fighting: (m, state) => (!!m.foe && m.foe !== PLAYER && state.monsters.some((o) => o.id === m.foe && o.hp > 0))
    || (state.run?.turn ?? 0) - (m.fightTurn ?? -99) <= 1,
  held: (m) => m.held > 0,
  fleeing: (m) => !!m.broken,
  groggy: (m) => !!m.groggy,
};

// Why this creature is off guard ('asleep', 'unaware', or a busy state), or null.
export function offGuard(state, m, rules) {
  if (m.asleep) return 'asleep';
  if (!m.aware) return m.alerted > 0 ? 'alerted' : 'unaware';
  for (const name of rules?.offGuard ?? []) if (BUSY[name]?.(m, state)) return name;
  return null;
}

// What a sneak hit on this creature would do right now (before its armor), or 0.
// hand: 'main' (the main-hand hit, which carries every held weapon's ability) or 'off' (the off-hand
// weapon striking on its own: Dual Wielding).
export function sneakDamage(state, weapons, m, hand = 'main') {
  const s = state.player.stats;
  if (!s || m.struck || !offGuard(state, m, weapons.sneakAttack)) return 0;
  const by = sneakHand(s, weapons, hand);
  if (!by) return 0;
  const off = by === 'off' ? s.off : null;
  const max = off ? off.damage[1] + off.upgrade : s.damage[1] + (s.upgrade ?? 0);
  const family = off ? off.family : s.mainFamily;
  const mult = weapons.families[family]?.trait === 'sneakAttack' ? weapons.families.dagger.sneakAttack.multiplier : 1;
  return (max + (s.sneakBonus ?? 0)) * mult;
}

// Which weapon makes a sneak hit for this swing: 'main', 'off', or null (no off-hand weapon).
// A main-hand swing stabs with an off-hand dagger instead when the main weapon isn't one.
export function sneakHand(s, weapons, hand = 'main') {
  if (hand === 'off') return s.off ? 'off' : null;
  const dagger = (f) => weapons.families[f]?.trait === 'sneakAttack';
  return !dagger(s.mainFamily) && s.off && dagger(s.off.family) ? 'off' : 'main';
}

// What your next blow on this creature would do as a sneak hit (for the mark over its head and
// inspect): the off hand's, at its share, while Dual Wielding waits for it (state.offhand).
export function sneakPreview(state, weapons, m) {
  if (!state.offhand) return sneakDamage(state, weapons, m);
  const d = sneakDamage(state, weapons, m, 'off');
  const share = state.player.stats.offHandStrike ?? 1;
  return d && share < 1 ? Math.max(1, Math.floor(d * share)) : d;
}
