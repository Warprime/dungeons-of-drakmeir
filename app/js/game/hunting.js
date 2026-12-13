// Monsters hunting each other. Who hunts whom is monster data (data/monsters.json):
//   hunts: [monster ids] or "any"      always hunts these (Giant Spider: rats, bats, goblins)
//   huntRadius: tiles                  how far it notices prey (in line of sight, any light)
//   webSense: tiles                    also notices anything caught in a web this far away
//   huntsWhenWounded: { below, prey }  hunts these only below this fraction of health (goblins)
//   feed: { turns, healPerTurn }       after a kill it stops to eat and heals
// Anything attacked by a monster fights back (m.foe). A feeding monster doesn't chase you,
// but still bites if you're right next to it.

import { distanceTo } from './creatures.js?v=0.7.1';

const RETALIATE_RADIUS = 6; // how far a wounded monster will chase whoever hurt it

function preyIds(m, def) {
  const ids = new Set(def.hunts === 'any' ? ['*'] : def.hunts ?? []);
  const w = def.huntsWhenWounded;
  if (w && m.hp < m.maxHp * w.below) for (const id of w.prey) ids.add(id);
  return ids;
}

// The nearest monster this one wants to attack, or null.
export function findPrey(state, m, def, vision) {
  const ids = preyIds(m, def);
  const radius = def.huntRadius ?? 0;
  let best = null;
  let bestDist = Infinity;
  for (const other of state.monsters) {
    if (other === m || other.hp <= 0 || other.disguised || other.boss) continue;
    const isFoe = m.foe === other.id;
    const wanted = isFoe || ids.has('*') || ids.has(other.type);
    if (!wanted) continue;
    const d = distanceTo(m, other.x, other.y);
    const reach = isFoe ? Math.max(radius, RETALIATE_RADIUS) : radius;
    const caught = def.webSense && other.held > 0 && other.heldBy === 'web' && d <= def.webSense;
    if (!caught && (d > reach || !vision.canSee(m.x, m.y, other.x, other.y, reach))) continue;
    if (d < bestDist) { best = other; bestDist = d; }
  }
  return best;
}

// A feeding monster stays put, eats, and heals. Returns true while it's feeding.
export function feed(m, def) {
  if (!(m.feeding > 0)) return false;
  m.feeding -= 1;
  m.hp = Math.min(m.maxHp, m.hp + (def.feed?.healPerTurn ?? 0));
  return true;
}
