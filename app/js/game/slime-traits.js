// Slime traits (Eric 2026-12-18; promotions.json splitting, bursting, trailing; slime champions,
// uniques and bosses). Trailing is poison.js's trail. Both run at the end of each turn (game.js):
//   Splitting (def.splits): the first time it drops below `below` of its health it splits in two,
//     each with half of what's left; the new one gives no XP (progression.js killXp: splitOff).
//   Bursting (def.burstGas): when it dies, gas puffs over the squares round it (creatures.js
//     removeDead queues state.bursts); thick gas can be lit like any other.

import { puffGas } from './gas.js?v=0.20.16';
import { makeMonster } from './floor-monsters.js?v=0.20.16';
import { DIRS_8 } from './grid.js?v=0.20.16';
import { monsterAt, isVisible } from './creatures.js?v=0.20.16';
import { canEnter } from './movement.js?v=0.20.16';

// ctx: { state, data, text, log, monsterDef }
export function splitSlimes(ctx) {
  const { state, text, log, monsterDef } = ctx;
  for (const m of [...state.monsters]) {
    const def = monsterDef(m);
    const sp = def.splits;
    if (!sp || m.hp <= 0 || m.hasSplit || m.hp >= m.maxHp * sp.below || m.hp < 2) continue;
    m.hasSplit = true; // once only, even with no room (then it just doesn't)
    const spot = DIRS_8.map(([dx, dy]) => [m.x + dx, m.y + dy])
      .find(([x, y]) => canEnter(state, x, y, m) && !monsterAt(state, x, y) && !(state.player.x === x && state.player.y === y));
    if (!spot) continue;
    const half = Math.floor(m.hp / 2);
    const copy = makeMonster(def, `${m.id}-split`, spot[0], spot[1], m.habitats);
    Object.assign(copy, {
      def, hp: half, maxHp: m.maxHp, tier: m.tier, promo: m.promo, side: m.side ?? null, foe: m.foe ?? null,
      aware: m.aware, lastKnown: m.lastKnown, hasSplit: true, splitOff: true, keyItem: null, carries: null,
    });
    m.hp -= half;
    state.monsters.push(copy);
    if (isVisible(state, m) || isVisible(state, copy)) log(text.log.slimeSplits, { monster: def.name });
  }
}

export function burstSlimes(ctx) {
  const { state, data, text, log } = ctx;
  for (const b of state.bursts ?? []) {
    puffGas(state, data, b.x, b.y, b.gas.density, b.gas.radius, b.gas.shape);
    if (state.visible?.has(`${b.x},${b.y}`)) log(text.log[b.gas.log] ?? text.log.slimeBursts, { monster: b.name });
  }
  state.bursts = [];
}
