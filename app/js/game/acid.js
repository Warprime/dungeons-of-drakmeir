// Acid (the Acid Drake's breath; Eric 2026-12-21, rules Claude's suggestion, Eric approved).
// A hit leaves you (or a monster) Corroded: a little damage every turn for a few turns. Any water
// washes it off at once: step into a puddle, a channel, a pool. Acid that lands on dry ground
// lies there as a pool for a while (state.acid: key -> { x, y, left, total }); stepping onto one,
// or standing in it, corrodes you again. Acid that lands on water fizzles away. Unlike poison it
// burns everything: the undead, slimes, an Antidote doesn't help.
//   corroded: { perTurn, turns }

import { key, getCell } from './grid.js?v=0.19.85';
import { tilesOf } from './creatures.js?v=0.19.85';

// Keeps the stronger and the longer of two (a pool never shortens a fresh splash).
const longer = (was, c) => ({ perTurn: Math.max(c.perTurn, was?.perTurn ?? 0), turns: Math.max(c.turns, was?.turns ?? 0) });

export const isWet = (state, x, y) => state.terrain[getCell(state.grid, x, y)]?.material === 'water';

// Returns 'new' or 'again'.
export function corrodePlayer(state, c) {
  const was = state.player.conditions.corroded;
  state.player.conditions.corroded = longer(was, c);
  return was ? 'again' : 'new';
}

export function corrodeMonster(m, c) { m.corroded = longer(m.corroded, c); }

// Acid splashed on a square: a pool for turns turns that corrodes (corroded) whatever stands in it,
// unless it's water (it fizzles) or rock.
export function splashAcid(state, x, y, turns, corrode) {
  const t = state.terrain[getCell(state.grid, x, y)];
  if (!t || t.blocksSight || t.material === 'water') return false;
  (state.acid ??= new Map()).set(key(x, y), { x, y, left: turns, total: turns, corrode });
  return true;
}

// Each turn, with the slime trails: anything standing in a pool is corroded (the pool's own
// strength, kept on the square), then the pools dry up a turn. ctx: { state, text, log }.
export function tickAcid(ctx) {
  const { state, text, log } = ctx;
  if (!state.acid?.size) return;
  const p = state.player;
  const here = state.acid.get(key(p.x, p.y));
  if (here && !state.dead && !p.gear?.waterWalking && corrodePlayer(state, here.corrode) === 'new') log(text.log.acidPool);
  for (const m of state.monsters) {
    if (m.hp <= 0 || m.def?.movement?.includes('fly') || m.def?.acidProof) continue; // acidProof: the Acid Drake
    const pool = tilesOf(m).map(([x, y]) => state.acid.get(key(x, y))).find(Boolean);
    if (pool) corrodeMonster(m, pool.corrode);
  }
  for (const [k, a] of state.acid) if (--a.left <= 0) state.acid.delete(k);
}

// Your Corroded, once a turn (consumables.js, with poison and burning). ctx: { state, text, log, damagePlayer }.
export function tickCorrodedPlayer(ctx) {
  const { state, text, log } = ctx;
  const p = state.player;
  const c = p.conditions.corroded;
  if (!c) return;
  if (isWet(state, p.x, p.y)) { delete p.conditions.corroded; log(text.log.acidWashed); return; }
  log(text.log.acidHurts, { damage: c.perTurn });
  ctx.damagePlayer(c.perTurn, text.death.acid, 'acid');
  if (--c.turns <= 0) delete p.conditions.corroded;
}

// A monster's Corroded, at the start of its turn (monster-turns.js monsterConditions): the damage
// it takes, 0 when any of its squares is in water (washed off).
export function corrodedDamage(state, m) {
  const c = m.corroded;
  if (!c) return 0;
  if (tilesOf(m).some(([x, y]) => isWet(state, x, y))) { delete m.corroded; return 0; }
  if (--c.turns <= 0) delete m.corroded;
  return c.perTurn;
}
