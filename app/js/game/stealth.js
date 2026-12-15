// Sneak attacks: when a dagger's sneak attack works. A target is off guard while it doesn't know
// you're there (asleep or unaware), or while it's busy with something else. The busy states that
// count are listed in weapons.json (families.dagger.sneakAttack.offGuard); the multiplier is there too.

import { PLAYER } from './behaviour.js?v=0.18.18';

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

// The sneak attack multiplier the hero would get on this creature right now, or 0.
export function sneakMultiplier(state, weapons, m) {
  if (!state.player.stats?.traits?.has('sneakAttack')) return 0;
  const rules = weapons.families.dagger.sneakAttack;
  return offGuard(state, m, rules) ? rules.multiplier : 0;
}
