// Creature footprint helpers. Most creatures fill one tile; bosses can be size 2 (2×2).
// Every "is there a monster here?" check goes through these so big creatures work everywhere.

import { key } from './grid.js?v=0.20.17';
import { makeMonster } from './floor-monsters.js?v=0.20.17';
import { isUndead } from './undead-profile.js?v=0.20.17';

export const sizeOf = (m) => m.size ?? 1;

export function occupies(m, x, y) {
  const s = sizeOf(m);
  return x >= m.x && x < m.x + s && y >= m.y && y < m.y + s;
}

// The creature's tile nearest to (x, y): where a blow from there lands, and which way it travels.
export function nearestTile(m, x, y) {
  const s = sizeOf(m);
  return [Math.min(Math.max(x, m.x), m.x + s - 1), Math.min(Math.max(y, m.y), m.y + s - 1)];
}

export function tilesOf(m) {
  const s = sizeOf(m);
  const tiles = [];
  for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) tiles.push([m.x + dx, m.y + dy]);
  return tiles;
}

export function monsterAt(state, x, y) {
  return state.monsters.find((m) => m.hp > 0 && occupies(m, x, y)) ?? null;
}

// Chebyshev distance from the nearest tile of the creature to (x, y).
export function distanceTo(m, x, y) {
  const s = sizeOf(m);
  const dx = x < m.x ? m.x - x : x >= m.x + s ? x - (m.x + s - 1) : 0;
  const dy = y < m.y ? m.y - y : y >= m.y + s ? y - (m.y + s - 1) : 0;
  return Math.max(dx, dy);
}

export function isVisible(state, m) {
  return tilesOf(m).some(([x, y]) => state.visible?.has(key(x, y)));
}

// Removes dead monsters, leaving a body where each fell (see data: monsters.json "corpse").
// No body if it fell through the floor, was eaten whole, or is a slime.
// A dead leader's followers rout: they flee in fear for the leader's routTurns.
// Riders (monsters.json "split"): rider and mount share health. Low enough, the weaker part
// dies and drops its body, and the survivor carries on alone with what health is left (Eric).
function splitRider(state, m) {
  const def = m.def ?? state.rules?.defs.get(m.type);
  const s = def?.split;
  if (!s) return;
  if (m.hp <= 0) { // killed outright: both bodies drop
    if (!m.fell && !m.eaten) state.corpses.push({ x: m.x, y: m.y, type: s.falls, side: m.side ?? null });
    m.type = s.survivor; // the normal death below leaves the mount's body
    return;
  }
  if (m.hp > m.maxHp * s.at) return;
  const survivor = state.rules.defs.get(s.survivor);
  state.corpses.push({ x: m.x, y: m.y, type: s.falls, side: m.side ?? null });
  const fresh = makeMonster(survivor, m.id, m.x, m.y, m.habitats);
  const hp = m.hp;
  const keep = { drop: m.drop, side: m.side, home: m.home, nest: m.nest, aware: m.aware, lastKnown: m.lastKnown, foe: m.foe, leader: m.leader, attackedBy: m.attackedBy, attackedTurn: m.attackedTurn };
  for (const k of Object.keys(m)) delete m[k];
  Object.assign(m, fresh, keep, { hp: Math.min(fresh.hp, hp) });
  (state.splits ??= []).push({ fell: s.falls, survivor: s.survivor, x: m.x, y: m.y, monster: m });
}

export function removeDead(state) {
  state.corpses ??= [];
  for (const m of state.monsters) {
    if (m.def?.split || state.rules?.defs.get(m.type)?.split) splitRider(state, m);
    if (m.hp > 0) continue;
    // A key carrier drops its key however it died (keys.js dropKeys puts it on the floor).
    // What it carried (drops.js) falls where it died, unless it fell down a hole.
    if (m.drop && !m.fell) { (state.lootDrops ??= []).push({ x: m.x, y: m.y, drop: m.drop, monster: m.def?.name ?? state.rules?.defs.get(m.type)?.name }); m.drop = null; }
    if (m.keyItem) { (state.keyDrops ??= []).push({ x: m.x, y: m.y, id: m.keyItem, monster: m.def?.name ?? state.rules?.defs.get(m.type)?.name }); m.keyItem = null; }
    if (m.group?.onDeath === 'rout') {
      const followers = state.monsters.filter((o) => o.hp > 0 && o.leader === m.id);
      for (const o of followers) { o.leader = null; if (!isUndead(o.def ?? state.rules?.defs.get(o.type))) o.status = { ...(o.status ?? {}), fear: m.group.routTurns }; } // the undead never flee
      if (followers.length) (state.routs ??= []).push({ type: m.type, name: m.def?.name, boss: !!m.boss });
    }
    // Bursting (a slime trait): its gas puffs out at the end of the turn (slime-traits.js).
    const bdef = m.def ?? state.rules?.defs.get(m.type);
    if (bdef?.burstGas && !m.eaten) (state.bursts ??= []).push({ x: m.x, y: m.y, gas: bdef.burstGas, name: bdef.name });
    if (m.fell || m.eaten || m.leavesCorpse === false) continue;
    // tier/traits/size/faceX: for the body's picture (the creature's own look, lying on its side).
    // again: Rises Again (an undead power): the body gets back up once (undead.js).
    const again = m.def?.risesAgain && !m.roseAgain ? { def: m.def, tier: m.tier, promo: m.promo, side: m.side ?? null } : null;
    state.corpses.push({ x: m.x, y: m.y, type: m.type, side: m.side ?? null, tier: m.promo?.tier ?? null, traits: m.promo?.traits ?? null, size: m.size ?? 1, faceX: m.faceX ?? null, as: m.mimicLook ?? null, again, fellTurn: state.run?.turn ?? 0 });
  }
  state.monsters = state.monsters.filter((m) => m.hp > 0);
}
