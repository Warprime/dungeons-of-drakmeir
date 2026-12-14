// The monsters' turn: each monster acts (monster-ai.js decides, this resolves what it did:
// attacks, ranged shots, hurled rocks, webs, spells, fights between monsters, eating).
// Split out of game.js (v0.16.0). game.js passes its helpers in; state and vision change every
// floor, so they are fetched fresh each turn.

import { EventBus } from '../core/event-bus.js?v=0.17.5';
import { getCell, key, chebyshev } from './grid.js?v=0.17.5';
import { line } from './projectiles.js?v=0.17.5';
import { isVisible, removeDead } from './creatures.js?v=0.17.5';
import { runMonsterTurn } from './monster-ai.js?v=0.17.5';
import { rollDamage, applyArmor } from './combat.js?v=0.17.5';
import { CAST_EVENTS, resolveCast, sweepRisen, makeRisen, chantBonus } from './monster-casting.js?v=0.17.5';

export function createMonsterTurns(deps) {
  const { data, beats, log, show, sound, bump, monsterDef, damagePlayer, killMonster, applyElement, dropCarriedLight, disguiseName } = deps;
  const { config, text } = data;
  let state;
  let vision;

  // Life Drain trait: heals part of the damage it deals.
  function drainLife(monster, def, dealt) {
    if (!def.lifeDrain || dealt <= 0 || monster.hp >= monster.maxHp) return;
    const amount = Math.min(monster.maxHp - monster.hp, Math.max(1, Math.round(dealt * def.lifeDrain)));
    monster.hp += amount;
    if (isVisible(state, monster)) log(text.log.lifeDrain, { monster: def.name, amount });
  }

  function monsterAttacks(monster, ranged = false) {
    const def = monsterDef(monster);
    if (!ranged) { bump(monster.id, monster.x, monster.y, state.player.x, state.player.y); sound('bite'); }
    const raw = rollDamage(state.combatRng, def.damage) + chantBonus(monster, data); // a Shaman's War Chant
    const taken = applyArmor(raw, state.player.stats.armor, config.combat, state.combatRng);
    log(ranged ? text.log.slingHits : text.log.monsterHits, { attacker: def.name, monster: def.name, damage: taken });
    damagePlayer(taken, def.name);
    drainLife(monster, def, taken);
    if (ranged) return;
    // On-hit effects.
    if (def.venom && taken > 0) { // Venomous: a new bite restarts the poison
      if (!state.player.conditions.poison) log(text.log.poisoned, { monster: def.name });
      state.player.conditions.poison = { ...def.venom };
    }
    if (def.paralyzeTurns && !monster.cooldown) {
      state.player.held = def.paralyzeTurns;
      state.player.heldBy = 'paralysis';
      monster.cooldown = def.paralyzeCooldown ?? 0;
      log(text.log.paralyzed, { monster: def.name });
    }
    // Mimic: only the first bite clamps you; after that you can tear free and run (it's slow).
    if (def.biteHoldTurns && !(def.biteHoldFirstOnly && monster.clampedOnce)) {
      monster.clampedOnce = true;
      state.player.held = Math.max(state.player.held, def.biteHoldTurns);
      state.player.heldBy = 'bite';
      log(text.log.bitten, { monster: def.name });
    }
  }

  // Bleeding and drowning tick at the start of a monster's turn.
  function monsterConditions(m) {
    const def = monsterDef(m);
    const seen = state.visible?.has(key(m.x, m.y));
    let dmg = 0;
    if (m.bleeding) {
      dmg += m.bleeding.damagePerTurn;
      if (--m.bleeding.turns <= 0) delete m.bleeding;
    }
    if (m.darkVision && --m.darkVision.turns <= 0) delete m.darkVision;
    if (m.regen) {
      m.hp = Math.min(m.maxHp, m.hp + m.regen.perTurn);
      if (--m.regen.turns <= 0) delete m.regen;
    }
    // Natural regeneration (Troll), unless recently burned.
    if (def.regeneration && m.hp < m.maxHp) {
      const justHurt = def.regeneration.pausedWhenHurt && state.run.turn - (m.attackedTurn ?? -99) <= 1;
      if (m.burned > 0) m.burned -= 1;
      else if (!justHurt) {
        const amount = Math.min(def.regeneration.perTurn, m.maxHp - m.hp);
        m.hp += amount;
        if (!m.regenAnnounced && seen) { m.regenAnnounced = true; log(text.log.trollRegen, { monster: def.name, amount }); }
      }
    }
    const cell = getCell(state.grid, m.x, m.y);
    if (cell === 'water-deep' && !state.env.get(key(m.x, m.y))?.frozen) {
      dmg += data.elements.water.drownDamage;
      if (seen) log(text.log.drown, { monster: def.name, damage: data.elements.water.drownDamage });
    }
    if (!dmg) return;
    m.hp -= dmg;
    if (m.hp <= 0) { if (seen) killMonster(m, text.log.monsterDies); else dropCarriedLight(m, def); }
  }

  // Helpers for promotion-trait abilities (monster-casting.js).
  const castCtx = () => ({
    state, data, text, log, show, sound, line, damagePlayer, applyElement,
    rollDamage: (range) => rollDamage(state.combatRng, range),
    applyArmor: (raw) => applyArmor(raw, state.player.stats.armor, config.combat, state.combatRng),
    isVisible: (m) => isVisible(state, m),
    nameOf: (m) => monsterDef(m).name,
    hurtMonster: (m, dmg) => { m.hp -= dmg; if (m.hp <= 0) killMonster(m, text.log.monsterDies); },
    makeRisen: (necro, corpse) => {
      const risen = makeRisen(data, necro, corpse);
      if (!risen) return null;
      state.corpses = state.corpses.filter((c) => c !== corpse);
      state.monsters.push(risen);
      return risen;
    },
  });

  function monstersAct() {
    // A Necromancer's risen fall when it dies; bodies in fire burn (can't be raised).
    for (const o of sweepRisen(state, state.env)) if (isVisible(state, o)) log(text.log.risenFall, { monster: monsterDef(o).name });
    for (const monster of state.monsters) {
      if (monster.hp <= 0 || state.dead) continue;
      beats.open(state);
      actMonster(monster);
      beats.close(state, monster);
    }
    removeDead(state);
  }

  function actMonster(monster) {
    {
      monsterConditions(monster);
      if (monster.hp <= 0) return;
      const def = monsterDef(monster);
      for (const event of runMonsterTurn(state, monster, vision, def, state.envRng)) {
        const name = def.name;
        if (event.type === 'notice' && !monster.hidden) log(text.log.monsterNotices, { monster: name });
        if (event.type === 'wake') log(text.log.wakes, { monster: name });
        // Seen where it broke (it has already started running).
        if (event.type === 'flee' && state.visible?.has(key(...event.from))) log(text.log.monsterFlees, { monster: name });
        if (event.type === 'rally' && isVisible(state, monster)) log(text.log.homeRally, { monster: name, home: monster.home.name });
        if (event.type === 'regroup' && isVisible(state, monster)) log(text.log.homeRegroup, { monster: name });
        if (event.type === 'reveal') sound('ambush');
        if (event.type === 'reveal') log(text.log.mimicReveal, { item: disguiseName(monster) ?? name });
        if (event.type === 'attack') monsterAttacks(monster);
        if (CAST_EVENTS.has(event.type)) resolveCast(castCtx(), monster, def, event);
        if (event.type === 'maul') monsterFights(monster, def, event.target);
        if (event.type === 'eat') monsterEats(monster, def, event.corpse);
        // Show the stone or web flying at you.
        if (event.type === 'ranged' || event.type === 'web' || event.type === 'hurl') {
          const p = state.player;
          show('fx:shot', {
            kind: event.type === 'web' ? 'web' : 'stone', from: [monster.x, monster.y],
            path: line(monster.x, monster.y, p.x, p.y).slice(1), end: [p.x, p.y], enemy: true,
          });
        }
        if (event.type === 'ranged') monsterAttacks(monster, true);
        if (event.type === 'hurl') {
          const taken = applyArmor(rollDamage(state.combatRng, def.hurl.damage), state.player.stats.armor, config.combat, state.combatRng);
          log(text.log.monsterHurls, { monster: def.name, damage: taken });
          damagePlayer(taken, def.name);
        }
        if (event.type === 'web') {
          state.player.held = def.webShot.holdTurns;
          state.player.heldBy = 'web';
          log(text.log.webbed, { monster: name });
        }
        if (event.type !== 'attack') EventBus.emit('travel:interrupt');
      }
    }
  }

  // One monster attacks another (see hunting.js). You see it if either is in view; a kill
  // out of sight but close by is heard as a shriek.
  function monsterFights(attacker, def, target) {
    const tdef = monsterDef(target);
    const damage = applyArmor(rollDamage(state.combatRng, def.damage) + chantBonus(attacker, data), tdef.armor, config.combat, state.combatRng);
    target.hp -= damage;
    target.foe = attacker.id; // it fights back
    target.attackedBy = attacker.id; // its friends may join in (stance: defends)
    target.attackedTurn = state.run.turn;
    target.asleep = false;
    drainLife(attacker, def, damage);
    const seen = isVisible(state, attacker) || isVisible(state, target);
    if (seen) { bump(attacker.id, attacker.x, attacker.y, target.x, target.y); sound('bite'); }
    if (target.hp > 0) {
      if (seen) log(text.log.monsterBites, { attacker: def.name, target: tdef.name, damage });
      return;
    }
    if (seen) log(text.log.monsterKills, { attacker: def.name, target: tdef.name });
    else if (chebyshev(attacker.x, attacker.y, state.player.x, state.player.y) <= config.hunting.shriekRadius) {
      log(text.log.shriek);
      sound('shriek');
    }
    dropCarriedLight(target, tdef);
    if (attacker.foe === target.id) attacker.foe = null;
    // It eats its kill on the spot if that's its food (no body left); otherwise the body stays.
    if (def.feed && eatsType(def, target.type)) { attacker.feeding = def.feed.turns; target.eaten = true; }
  }

  const eatsType = (def, type) => def.diet === 'any' || (Array.isArray(def.diet) && def.diet.includes(type));

  // A monster eats a body (scavengers, and the wounded). The body is gone.
  function monsterEats(monster, def, corpse) {
    if (!state.corpses.includes(corpse)) return;
    state.corpses = state.corpses.filter((c) => c !== corpse);
    monster.feeding = def.feed?.turns ?? 2;
    if (isVisible(state, monster)) {
      log(text.log.monsterEats, { monster: def.name, corpse: monsterDef({ type: corpse.type }).name });
      sound('bite');
    }
  }


  return {
    // Everyone takes their turn, one beat each; the dead are cleared away at the end.
    monstersAct() {
      state = deps.getState();
      vision = deps.getVision();
      monstersAct();
    },
  };
}
