// Undead rising (Eric 2026-12-17): the body of a creature that dies gets one roll, when it falls, to
// rise as undead some turns later. Settings: state.undeadRising (config.json undeadRising, a dungeon's
// own undeadRising on top: future level types change the odds). Never a burned body (fire before it
// rises stops it too), a creature marked neverRises (monsters.json: slimes), a boss, champion or
// unique (undeadRising.neverTiers, Eric), or a 2x2 body.
// Bodies already lying on the floor when you arrive stay dead. The risen are like a Necromancer's
// with no master: reduced health, hunt only you, never flee, don't bleed, leave no body, give no XP.
// Rolls: the floor's own stream (state.undeadRng).

import { key } from './grid.js?v=0.20.32';
import { monsterAt } from './creatures.js?v=0.20.32';
import { makeMonster, risenDef } from './floor-monsters.js?v=0.20.32';
import { PLAYER } from './behaviour.js?v=0.20.32';

// New bodies get their one roll: those that will rise get riseAt (the turn they get up), counted from the
// turn the body fell (fellTurn): a body you kill falls after this turn's roll, and would otherwise rise a turn late.
export function rollNewBodies(state, data) {
  const s = state.undeadRising;
  for (const b of state.corpses ?? []) {
    if (b.riseChecked) continue;
    b.riseChecked = true;
    const fell = b.fellTurn ?? state.run.turn;
    if (b.again && !b.burned) { b.riseAt = fell + b.again.def.risesAgain.turns; continue; } // Rises Again: always
    if (!s?.chance || b.burned || (s.neverTiers ?? []).includes(b.tier) || (b.size ?? 1) > 1) continue;
    const def = data.monsters.find((d) => d.id === b.type);
    if (!def || def.neverRises) continue;
    if (state.undeadRng.next() < s.chance) b.riseAt = fell + s.turns;
  }
}

// Tomb niches (floor-gen.js, dungeon features.nicheBodies): a body laid in a wall niche has
// wake: { radius, chance }. The first turn you come within radius it gets one roll; if it wakes it gets
// up next turn (the motes show meanwhile) as the plain monster it was (full health, gives XP, knows
// where you are). Burned, it stays down.
export function wakeEntombed(state) {
  const p = state.player;
  for (const b of state.corpses ?? []) {
    if (!b.wake || b.wakeRolled || b.riseAt != null || b.burned) continue;
    if (Math.max(Math.abs(b.x - p.x), Math.abs(b.y - p.y)) > b.wake.radius) continue;
    b.wakeRolled = true;
    if (state.undeadRng.next() < b.wake.chance) b.riseAt = state.run.turn + 1;
  }
}

// Bodies whose time has come get up, once their square is free. Returns the new risen.
export function riseBodies(state, data) {
  const s = state.undeadRising;
  const risen = [];
  for (const b of [...(state.corpses ?? [])]) {
    if (b.riseAt == null) continue;
    if (b.burned || state.env.get(key(b.x, b.y))?.burning) { delete b.riseAt; continue; } // burned: it stays down
    if (state.run.turn < b.riseAt || monsterAt(state, b.x, b.y) || (state.player.x === b.x && state.player.y === b.y)) continue;
    if (b.again) { rise(state, data, b, againMonster(data, b), risen); continue; }
    const base = data.monsters.find((d) => d.id === b.type);
    if (!base) { delete b.riseAt; continue; }
    if (b.wake) { // entombed: the monster itself
      const m = makeMonster(base, `entombed-${b.x}-${b.y}`, b.x, b.y, data.config.monsterHabitats.default);
      Object.assign(m, { aware: true, lastKnown: [state.player.x, state.player.y], faceX: b.faceX ?? null });
      rise(state, data, b, m, risen);
      continue;
    }
    const def = risenDef(base, s.hpMult, data.text.risenName, data.config.undeadRising?.moveEvery);
    def.wanders = true; // drifts about when it hasn't found you (monster-ai.js), like the shamblers
    const m = makeMonster(def, `undead-${b.x}-${b.y}-${state.run.turn}`, b.x, b.y, data.config.monsterHabitats.default);
    Object.assign(m, { def, hp: def.hp, maxHp: def.hp, side: 'shamblers', foe: PLAYER, leavesCorpse: false, carries: null, risen: true, raisedBody: true, faceX: b.faceX ?? null });
    rise(state, data, b, m, risen);
  }
  return risen;
}

function rise(state, data, b, m, risen) {
  m.rising = true; // getting up is its turn (Eric 2027-01-01): it acts from the next one (monster-turns.js)
  state.corpses = state.corpses.filter((c) => c !== b);
  state.monsters.push(m);
  risen.push(m);
}

// Rises Again: the same undead (its name, tier and powers) back up at part of its health, hunting you.
// It leaves a body that stays down, and gives no XP this time (raisedBody).
function againMonster(data, b) {
  const { def: was, tier, promo, side } = b.again;
  const def = structuredClone(was);
  const hp = Math.max(1, Math.round(def.hp * def.risesAgain.hpMult));
  delete def.risesAgain;
  const m = makeMonster(def, `again-${b.x}-${b.y}`, b.x, b.y, data.config.monsterHabitats.default);
  Object.assign(m, { def, hp, maxHp: def.hp, tier, promo, side, foe: PLAYER, aware: true, carries: null, roseAgain: true, raisedBody: true, faceX: b.faceX ?? null });
  if (def.moveEvery !== undefined) m.moveEvery = def.moveEvery;
  return m;
}
