// Hazards (split from game.js): fire, toxic gas and shocks hurting you and the monsters each turn,
// burns stopping regeneration, elements put on a square, torches dropped by monsters burning down,
// and damage to you (with god mode and the killer's name). Talks to the rest through deps.

import { EventBus } from '../core/event-bus.js?v=0.20.30';
import { tilesOf, isVisible, removeDead } from './creatures.js?v=0.20.30';
import { key } from './grid.js?v=0.20.30';
import { toxicDamageAt } from './gas.js?v=0.20.30';

// deps: { data, env, log, sound, monsterDef, killMonster, getState }
export function createHazards(deps) {
  const { data, env, log, sound, monsterDef, killMonster, getState } = deps;
  const { text } = data;
  let state;
  const live = (fn) => (...args) => { state = getState(); return fn(...args); };

  // Fire damage stops regeneration (the Troll) for a while.
  function markBurned(m) {
    const def = monsterDef(m);
    if (!def.regeneration) return;
    if (!m.burned && isVisible(state, m)) log(text.log.trollBurned, { monster: def.name });
    m.burned = data.elements.fire.suppressRegenTurns;
  }

  // Second Wind: once per floor, the first time you drop below a quarter of your health (still alive),
  // you heal a share of your max health (player.secondWind).
  function secondWind() {
    const p = state.player;
    if (!p.secondWind || p.hp <= 0 || p.hp >= p.maxHp / 4 || p.secondWindFloor === state.run.floor) return;
    p.secondWindFloor = state.run.floor;
    const amount = Math.min(p.maxHp - p.hp, Math.round(p.maxHp * p.secondWind));
    p.hp += amount;
    log(text.log.secondWind, { amount });
  }

  function damagePlayer(amount, killerName, element = null) {
    // Fire-Hardened, Fire/Storm Ward, Embers, Kindling: player.fireTaken / lightningTaken (1 = full).
    if (element) amount = Math.round(amount * (state.player[`${element}Taken`] ?? 1));
    if (amount <= 0) return;
    const p = state.player;
    p.wardHitTurn = state.run.turn; // Warding Crest: it fills again only after wardRefillTurns without a hit
    if (p.gear?.ward > 0 && p.ward > 0) { // Warding Crest (foci.json): the magic shield soaks it first
      const soak = Math.min(p.ward, amount);
      p.ward -= soak;
      amount -= soak;
      log(p.ward > 0 ? text.log.wardSoaks : text.log.wardBreaks, { damage: soak });
      if (amount <= 0) return;
    }
    p.hp -= amount;
    secondWind();
    if (p.devGod && p.hp <= 0) p.hp = p.maxHp; // Test Arena god mode
    if (p.hp <= 0 && p.gear?.lastChance > 0 && p.lastChanceFloor !== state.run.floor) { // Cat Idol: once a floor
      p.lastChanceFloor = state.run.floor;
      p.hp = 1;
      log(text.log.lastChance);
    }
    state.player.hurtTurn = state.run.turn; // Ring of Regeneration waits a turn after you're hurt
    sound('hurt');
    EventBus.emit('travel:interrupt');
    if (state.player.hp <= 0 && !state.dead) {
      state.dead = true;
      state.killer = killerName;
    }
  }

  // Creatures standing in fire or electrified water take damage.
  function hurtCreaturesInHazards(electrified = []) {
    const shocked = new Set(electrified.map(([x, y]) => key(x, y)));
    const { player } = state;
    const fireHere = env.fireDamageAt(state, player.x, player.y);
    if (fireHere) {
      log(text.log.fireHitsYou, { damage: fireHere });
      damagePlayer(fireHere, text.death.fire, 'fire');
    }
    const toxic = toxicDamageAt(state, data, player.x, player.y);
    if (toxic) {
      log(text.log.gasToxicHurts, { damage: toxic });
      damagePlayer(toxic, text.death.toxicGas);
    }
    if (shocked.has(key(player.x, player.y)) && !player.gear?.waterWalking) { // Water Walking: you're on top of it
      log(text.log.shocked, { damage: env.lightningDamage });
      damagePlayer(env.lightningDamage, text.death.lightning, 'lightning');
    }
    for (const m of state.monsters) {
      if (m.hp <= 0) continue;
      let dmg = 0;
      const tiles = tilesOf(m);
      const fire = Math.max(0, ...tiles.map(([tx, ty]) => env.fireDamageAt(state, tx, ty)));
      const mine = tiles.some(([tx, ty]) => env.playerFire(state, tx, ty)) ? (player.elementalist ?? 0) : 0; // Elementalist
      if (fire) { dmg += Math.round((fire + mine) * (monsterDef(m).fireTaken ?? 1)); markBurned(m); } // Kindling: fire hurts it more
      if (tiles.some(([tx, ty]) => shocked.has(key(tx, ty)))) dmg += env.lightningDamage;
      if (!monsterDef(m).poisonImmune) dmg += Math.max(0, ...tiles.map(([tx, ty]) => toxicDamageAt(state, data, tx, ty)));
      if (!dmg) continue;
      m.hp -= dmg;
      m.aware = true;
      const seen = isVisible(state, m);
      if (m.hp <= 0) { if (seen) killMonster(m, text.log.fireKillsMonster); else dropCarriedLight(m, monsterDef(m)); }
      else if (seen) log(text.log.fireHitsMonster, { monster: monsterDef(m).name, damage: dmg });
    }
    removeDead(state);
  }

  // Applies an element to a tile (torch, and later spells, potions, traps).
  function applyElement(element, x, y) {
    const result = env.applyElement(state, element, x, y);
    if (result?.electrified) hurtCreaturesInHazards(result.electrified);
    return result;
  }

  function dropCarriedLight(monster, def) {
    if (!monster.carries) return;
    const lightDef = data.lightSources.find((l) => l.id === monster.carries);
    if (!lightDef?.droppedBurnTurns) return;
    state.groundLights.push({
      x: monster.x, y: monster.y, source: lightDef.id,
      turnsLeft: lightDef.droppedBurnTurns, total: lightDef.droppedBurnTurns,
    });
    log(text.log.torchDropped, { monster: def.name });
    // Falling on oil, a web or anything else that burns, it lights it (Eric 2026-12-31: a torchbearer
    // killed standing in oil), as your own torch does when you set it down (player-actions.js drop).
    if (lightDef.element === 'fire' && env.props(state, monster.x, monster.y).flammable) applyElement('fire', monster.x, monster.y);
  }

  function burnGroundLights() {
    for (const g of state.groundLights) g.turnsLeft -= 1;
    const burnedOut = state.groundLights.filter((g) => g.turnsLeft <= 0);
    state.groundLights = state.groundLights.filter((g) => g.turnsLeft > 0);
    // Only mention it if the player can see it happen.
    if (burnedOut.some((g) => state.visible?.has(key(g.x, g.y)))) log(text.log.torchOut);
  }

  return {
    markBurned: live(markBurned), damagePlayer: live(damagePlayer), hurtCreaturesInHazards: live(hurtCreaturesInHazards),
    applyElement: live(applyElement), dropCarriedLight: live(dropCarriedLight), burnGroundLights: live(burnGroundLights),
  };
}
