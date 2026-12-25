// Poison, on you or on a monster (Eric 2026-12-18: venomous spiders, the Poison Slime and its trail,
// coughing in gas, the Antidote). Every source goes through here, so immunity is checked once:
// you, while an Antidote lasts (player.conditions.poisonImmune); monsters, unless they're living flesh
// (the undead and slimes can't be poisoned). Yours ticks in consumables.js, a monster's in monster-turns.js.

import { isUndead } from './undead-profile.js?v=0.20.10';

// Keeps the stronger and the longer of two poisons (a cough never shortens a bite's poison).
export const longer = (was, p) => ({ perTurn: Math.max(p.perTurn, was?.perTurn ?? 0), turns: Math.max(p.turns, was?.turns ?? 0) });

export const canBePoisoned = (def) => def?.material === 'flesh' && !isUndead(def) && !def.poisonImmune; // poisonImmune: the Venom Drake

// how: 'restart' (a bite: its poison starts again) or 'longer' (a cough, a trail). Returns 'immune', 'new' or 'again'.
export function poisonPlayer(state, p, how = 'restart') {
  const c = state.player.conditions;
  const resist = state.player.poisonResist ?? 0; // Poison Resistance: wears off twice as fast; rank 2 immune
  if (c.poisonImmune || resist >= 2) return 'immune';
  if (resist) p = { ...p, turns: Math.ceil(p.turns / 2) };
  const was = c.poison;
  c.poison = how === 'restart' ? { ...p } : longer(was, p);
  return was ? 'again' : 'new';
}

export function poisonMonster(m, def, p) {
  if (!canBePoisoned(def)) return false;
  m.poison = longer(m.poison, p);
  return true;
}

// Slime trails (the Poison Slime; the Trailing slime trait): a creature with def.trail leaves its
// poison on each square it steps off, for trail.turns turns (state.trails: key -> { x, y, left, total, poison }).
export function leaveTrail(state, def, x, y) {
  if (!def?.trail) return;
  const t = def.trail;
  (state.trails ??= new Map()).set(`${x},${y}`, { x, y, left: t.turns, total: t.turns, poison: t.poison });
}

// Each turn: anything living standing on a trail is poisoned (the longer of its poison and the trail's),
// then the trails fade a turn. ctx: { state, text, log, monsterDef, isVisible, popup }.
export function tickTrails(ctx) {
  const { state, text, log, monsterDef } = ctx;
  if (!state.trails?.size) return;
  const p = state.player;
  const here = state.trails.get(`${p.x},${p.y}`);
  if (here && !state.dead && poisonPlayer(state, here.poison, 'longer') === 'new') log(text.log.trailPoisons);
  for (const m of state.monsters) {
    const t = m.hp > 0 && state.trails.get(`${m.x},${m.y}`);
    if (t) poisonMonster(m, monsterDef(m), t.poison); // slimes and the undead shrug it off
  }
  for (const [k, t] of state.trails) if (--t.left <= 0) state.trails.delete(k);
}

// Each turn: anything living standing in foul water (terrain marked foul: sewers) is poisoned like a
// slime trail (config.json foulWater), kept going while it stays in. Not fliers, not you while you walk
// on the water, not the creatures foulWater.spares names (at home in it). ctx as tickTrails.
// Off unless foulWater.poisons (Eric 2026-12-19: the water stays murky but isn't poison; sewer gas instead).
export function tickFoulWater(ctx) {
  const { state, data, text, log, monsterDef } = ctx;
  const cfg = data.config.foulWater;
  if (!cfg?.poisons) return;
  const foulAt = (x, y) => !!state.terrain[state.grid.cells[y * state.grid.width + x]]?.foul;
  const onFoul = (m) => { // any of its squares (a 2×2 creature has four)
    const s = m.size ?? 1;
    for (let oy = 0; oy < s; oy++) for (let ox = 0; ox < s; ox++) if (foulAt(m.x + ox, m.y + oy)) return true;
    return false;
  };
  const p = state.player;
  if (!state.dead && !p.gear?.waterWalking && foulAt(p.x, p.y) && poisonPlayer(state, cfg.poison, 'longer') === 'new') log(text.log.foulWaterPoisons);
  for (const m of state.monsters) {
    if (m.hp <= 0 || m.flies || cfg.spares?.includes(m.type) || !onFoul(m)) continue;
    poisonMonster(m, monsterDef(m), cfg.poison); // slimes and the undead shrug it off
  }
}
