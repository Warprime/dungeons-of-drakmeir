// Eating: feeding after a kill or at a body, and finding food. Who hunts whom is in
// behaviour.js (stances). Monster data: diet, eatsCorpses ('always' | 'wounded'),
// senses.smell (scavengers smell bodies through walls), feed { turns, healPerTurn }.

import { distanceTo } from './creatures.js?v=0.19.48';

// A feeding monster stays put, eats, and heals. Returns true while it's feeding.
export function feed(m, def) {
  if (!(m.feeding > 0)) return false;
  m.feeding -= 1;
  m.hp = Math.min(m.maxHp, m.hp + (def.feed?.healPerTurn ?? 0));
  return true;
}

const eats = (def, type) => def.diet === 'any' || (Array.isArray(def.diet) && def.diet.includes(type));

// The nearest body this monster would eat right now, or null.
// Scavengers (eatsCorpses: 'always') smell food up to corpseSense tiles away, through walls.
// Others (eatsCorpses: 'wounded') only look for food when hurt, and must see it.
export function findFood(state, m, def, vision) {
  if (!state.corpses?.length || !def.eatsCorpses) return null;
  const smell = def.eatsCorpses === 'always';
  if (!smell && m.hp >= m.maxHp * (state.rules?.woundedBelow ?? 0.6)) return null;
  const radius = smell ? def.senses?.smell ?? 10 : def.senses?.sight ?? 6;
  let best = null;
  let bestDist = Infinity;
  for (const c of state.corpses) {
    if (!eats(def, c.type) || (m.side && c.side === m.side)) continue; // never eats its own homemates
    const d = distanceTo(m, c.x, c.y);
    if (d > radius || (!smell && !vision.canSee(m.x, m.y, c.x, c.y, radius))) continue;
    if (d < bestDist) { best = c; bestDist = d; }
  }
  return best;
}
