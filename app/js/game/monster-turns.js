// The monsters' turn: each monster acts (monster-ai.js decides, this resolves what it did:
// attacks, ranged shots, hurled rocks, webs, spells, fights between monsters, eating).
// Split out of game.js (v0.16.0). game.js passes its helpers in; state and vision change every
// floor, so they are fetched fresh each turn.

import { EventBus } from '../core/event-bus.js?v=0.20.38';
import { getCell, setCell, key, chebyshev } from './grid.js?v=0.20.38';
import { line } from './projectiles.js?v=0.20.38';
import { isVisible, removeDead, monsterAt, tilesOf, distanceTo, nearestTile } from './creatures.js?v=0.20.38';
import { makeMonster } from './floor-monsters.js?v=0.20.38';
import { knowsTraps } from './traps.js?v=0.20.38';
import { runMonsterTurn } from './monster-ai.js?v=0.20.38';
import { rollDamage, applyArmor, armorStops, throughIncorporeal } from './combat.js?v=0.20.38';
import { canEnter, depthAt } from './movement.js?v=0.20.38';
import { CAST_EVENTS, resolveCast, sweepRisen, makeRisen, chantBonus } from './monster-casting.js?v=0.20.38';
import { BREATH_EVENTS, resolveBreath } from './breath.js?v=0.20.38';
import { growBlob, sweepBlob, makeCell } from './blob.js?v=0.20.38';
import { rollNewBodies, riseBodies, wakeEntombed } from './undead.js?v=0.20.38';
import { poisonPlayer } from './poison.js?v=0.20.38';
import { corrodedDamage } from './acid.js?v=0.20.38';

export function createMonsterTurns(deps) {
  const { data, beats, log, show, sound, bump, monsterDef, damagePlayer, killMonster, applyElement, dropCarriedLight, disguiseName, shovePlayer, spearStrike } = deps;
  const { config, text } = data;
  let state;
  let vision;

  // Draining trait (lifeDrain: { heal }): heals a set amount for each hit that hurts you,
  // never more than the hit did.
  function drainLife(monster, def, dealt) {
    if (!def.lifeDrain || dealt <= 0 || monster.hp >= monster.maxHp) return;
    const amount = Math.min(monster.maxHp - monster.hp, dealt, def.lifeDrain.heal ?? 0);
    if (amount <= 0) return;
    monster.hp += amount;
    if (isVisible(state, monster)) log(text.log.lifeDrain, { monster: def.name, amount });
  }

  function monsterAttacks(monster, ranged = false) {
    const def = monsterDef(monster);
    if (state.player.x !== monster.x) monster.faceX = Math.sign(state.player.x - monster.x); // turns to strike
    if (def.submerge && !ranged) { // a Crocodile shows itself when it strikes
      if (monster.hidden) log(text.log.surfaces, { monster: def.name });
      monster.surfaced = def.submerge.surfacedTurns;
      monster.hidden = false;
    }
    // Ambush (the Wraith): a strike from where you can't see it does more, and shows it for a while.
    const ambush = !!def.ambush && !ranged && monster.hidden;
    if (ambush) {
      log(text.log.ambushStrike, { monster: def.name });
      monster.surfaced = def.ambush.shownTurns;
      monster.hidden = false;
    }
    if (!ranged) { bump(monster.id, monster.x, monster.y, state.player.x, state.player.y); sound(ambush ? 'ambush' : 'bite'); }
    if (state.player.dodge && state.combatRng.chance(state.player.dodge)) { log(text.log.youDodge, { monster: def.name }); return; } // Dodge (perk)
    const raw = (rollDamage(state.combatRng, ranged && def.shotDamage ? def.shotDamage : def.damage) + chantBonus(monster, data)) * (ambush ? def.ambush.mult : 1); // a Shaman's War Chant; shotDamage: its shots hit harder (the Ballista)
    const taken = def.ignoresArmor ? raw : applyArmor(raw, state.player.stats.armor, config.combat, state.combatRng); // a Ghost's chill goes through armor
    log(ranged ? (text.log.shotHitsYou?.[def.shot] ?? text.log.slingHits) : text.log.monsterHits, // the shot's own line: arrow, quarrel (v0.19.90)
        { attacker: def.name, monster: def.name, damage: taken });
    damagePlayer(taken, def.name);
    drainLife(monster, def, taken);
    if (ranged) return;
    // On-hit effects.
    if (def.venom && taken > 0) { // Venomous: a new bite restarts the poison (poison.js; not while an Antidote lasts)
      const got = poisonPlayer(state, def.venom);
      if (got === 'new') log(text.log.poisoned, { monster: def.name });
      else if (got === 'immune') log(text.log.poisonResisted, { monster: def.name });
    }
    if (def.paralyzeTurns && !monster.cooldown) {
      state.player.held = def.paralyzeTurns;
      state.player.heldBy = 'paralysis';
      monster.cooldown = def.paralyzeCooldown ?? 0;
      log(text.log.paralyzed, { monster: def.name });
    }
    if (def.drag && taken > 0 && !state.player.held && !state.dead) dragPlayer(monster, def);
    // Mimic: only the first bite clamps you; after that you can tear free and run (it's slow).
    if (def.biteHoldTurns && !(def.biteHoldFirstOnly && monster.clampedOnce)) {
      monster.clampedOnce = true;
      state.player.held = Math.max(state.player.held, def.biteHoldTurns);
      state.player.heldBy = 'bite';
      log(text.log.bitten, { monster: def.name });
    }
  }

  // A charge (the Stag Beetle, monster-ai.js): it has rushed up beside you; the blow, then you're thrown
  // back def.charge.knockback squares the way it came, as far as open, empty ground goes. Against rock
  // (or anything in the way) right behind you, you're slammed: def.charge.slamDamage more.
  function charge(monster, def, [dx, dy]) {
    if (isVisible(state, monster)) log(text.log.charges, { monster: def.name });
    const hpBefore = state.player.hp;
    monsterAttacks(monster);
    if (state.dead || state.player.hp >= hpBefore) return; // dodged or no harm: it doesn't throw you
    const p = state.player;
    let moved = 0;
    for (let i = 0; i < (def.charge.knockback ?? 1); i++) {
      const x = p.x + dx, y = p.y + dy;
      if (!canEnter(state, x, y) || monsterAt(state, x, y)) break;
      shovePlayer(x, y);
      moved++;
      if (state.dead || p.held) break;
    }
    if (moved) log(text.log.knockedBack, { monster: def.name });
    else if (def.charge.slamDamage) {
      log(text.log.chargeSlam, { monster: def.name, damage: def.charge.slamDamage });
      damagePlayer(def.charge.slamDamage, def.name);
    }
  }

  // Crocodile: pulls you one tile toward deeper water (the deepest free tile next to you that you
  // can stand on; ties go to the one nearest it). Nothing deeper next to you: you stay put.
  function dragPlayer(monster, def) {
    const p = state.player;
    const here = depthAt(state, p.x, p.y);
    let best = null;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = p.x + dx;
        const y = p.y + dy;
        if ((!dx && !dy) || !canEnter(state, x, y) || monsterAt(state, x, y)) continue;
        const depth = depthAt(state, x, y);
        if (depth <= here) continue;
        const near = distanceTo(monster, x, y);
        if (!best || depth > best.depth || (depth === best.depth && near < best.near)) best = { x, y, depth, near };
      }
    }
    if (!best) return;
    log(text.log.dragged, { monster: def.name });
    shovePlayer(best.x, best.y);
  }

  // Bleeding, poison and drowning tick at the start of a monster's turn.
  function monsterConditions(m) {
    const def = monsterDef(m);
    const seen = isVisible(state, m);
    let dmg = 0;
    if (m.bleeding) {
      dmg += m.bleeding.damagePerTurn;
      if (--m.bleeding.turns <= 0) delete m.bleeding;
    }
    if (m.poison) { // coughing in gas (gas.js coughInGas)
      dmg += m.poison.perTurn;
      if (--m.poison.turns <= 0) delete m.poison;
    }
    dmg += corrodedDamage(state, m); // acid (acid.js): washed off in water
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
    // Drowning: only when all of it is in deep water (a big creature with a foot on the bank holds on).
    const sunk = tilesOf(m).every(([x, y]) => getCell(state.grid, x, y) === 'water-deep' && !state.env.get(key(x, y))?.frozen);
    if (sunk && !m.swims && !m.wades) { // swimmers are at home there, waders stand in it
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
    armorStops: (attack) => armorStops(attack, config.combat),
    isVisible: (m) => isVisible(state, m),
    nameOf: (m) => monsterDef(m).name,
    hurtMonster: (m, dmg) => { m.hp -= dmg; if (m.hp <= 0) killMonster(m, text.log.monsterDies); },
    makeRisen: (necro, corpse) => {
      const risen = makeRisen(data, necro, corpse);
      if (!risen) return null;
      risen.rising = true; // getting up is its turn: it acts from the next one
      state.corpses = state.corpses.filter((c) => c !== corpse);
      state.monsters.push(risen);
      return risen;
    },
  });

  // Monster events that concern you wherever the monster is: they stop travel even unseen.
  const ABOUT_YOU = new Set(['notice', 'ranged', 'web', 'hurl', 'charge', 'reveal', 'breathDraw', 'breath']);

  function monstersAct() {
    // A Necromancer's risen fall when it dies; bodies in fire burn (can't be raised).
    for (const o of sweepRisen(state, state.env)) if (isVisible(state, o)) log(text.log.risenFall, { monster: monsterDef(o).name });
    // The dead may rise by themselves (undead.js): new bodies roll once; those whose time has come get up.
    rollNewBodies(state, data);
    wakeEntombed(state);
    for (const o of riseBodies(state, data)) {
      if (!isVisible(state, o)) continue;
      log(text.log.deadRise, { risen: monsterDef(o).name }); // a woken tomb body has no def of its own
      show('fx:cast', { id: 'raise', x: o.x, y: o.y });
    }
    // The Blob: cells cut off from the core, or whose core is dead, shrivel (blob.js).
    const shrivelled = sweepBlob(state).filter((o) => isVisible(state, o)).length;
    if (shrivelled) log(text.log.blobShrivels, { count: shrivelled });
    for (const monster of state.monsters) {
      if (monster.hp <= 0 || state.dead) continue;
      // Just got up (the dead rising, a Necromancer's Raise Dead, a woken tomb body): that was its turn
      // (Eric 2027-01-01: it got up and then attacked or stepped in your way in the same turn).
      if (monster.rising) { monster.rising = false; continue; }
      beats.open(state);
      const wasNear = distanceTo(monster, state.player.x, state.player.y) === 1;
      actMonster(monster);
      // Stepped up beside you: a Spearmaster meets it (combat-traits.js spearStrike).
      if (!wasNear && monster.hp > 0 && !state.dead && distanceTo(monster, state.player.x, state.player.y) === 1) spearStrike?.(monster);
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
        if (event.type === 'frenzy' && isVisible(state, monster)) log(text.log.frenzy, { monster: name });
        if (event.type === 'drum') answerDrum(def);
        if (event.type === 'rallyCall' && isVisible(state, monster)) {
          log(text.log.captainRallies, { monster: name });
          show('fx:popup', { x: monster.x, y: monster.y, text: text.popups.rallied, kind: 'status', id: monster.id });
        } else if (event.type === 'rallyCall' && distanceTo(monster, state.player.x, state.player.y) <= (def.rallies.heard ?? 10)) {
          log(text.log.captainRalliesUnseen); // out of sight, but a roar carries
        }
        if (event.type === 'hatch') hatch(monster, def);
        if (event.type === 'gazeCharge' && isVisible(state, monster)) { // a green pulse, bigger each turn: the warning
          show('fx:cast', { id: `gazeCharge${event.level}`, x: monster.x, y: monster.y });
          if (event.level === 1) log(text.log.gazeCharge, { monster: name });
        }
        if (event.type === 'gaze') stoneGaze(monster, def, event.hits, event.target);
        if (event.type === 'smashStatue') smashStatue(monster, def, event.at);
        if (event.type === 'layTrap') layTrap(monster, def, event.trap, event.at);
        if (event.type === 'obeliskSummon') obeliskSummon(monster, def);
        if (event.type === 'riftSummon') riftSummon(monster, def);
        if (event.type === 'riftCollapse') { // its master is dead (monster-ai.js): it closes, no XP
          monster.hp = 0;
          if (isVisible(state, monster)) log(text.log.riftCollapses, { monster: name });
          dropCarriedLight(monster, def);
        }
        if (event.type === 'obeliskChange') obeliskChange(monster, def, event.target);
        if (event.type === 'grow') grow(monster, def);
        if (event.type === 'reveal') sound('ambush');
        if (event.type === 'reveal') log(text.log[def.revealLine] ?? text.log.mimicReveal, { item: disguiseName(monster) ?? name, monster: name });
        if (event.type === 'attack') monsterAttacks(monster);
        if (event.type === 'charge') charge(monster, def, event.dir);
        if (CAST_EVENTS.has(event.type)) resolveCast(castCtx(), monster, def, event);
        if (BREATH_EVENTS.has(event.type)) resolveBreath(castCtx(), monster, def, event);
        if (event.type === 'maul') monsterFights(monster, def, event.target);
        if (event.type === 'eat') monsterEats(monster, def, event.corpse);
        // Show the stone or web flying at you.
        if (event.type === 'ranged' || event.type === 'web' || event.type === 'hurl') {
          const p = state.player;
          show('fx:shot', {
            kind: event.type === 'web' ? 'web' : def.shot ?? 'stone', from: [monster.x, monster.y], // def.shot: 'arrow' (Skeleton Archer)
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
        // Travel stops for what you can see, or what's aimed at you; not for monsters fighting or
        // feeding out of sight (a long fight elsewhere stopped every step), nor for monsters that
        // never move (the Blob and its cells: Eric 2026-12-16; their bites still stop you).
        // A Mimic still posing as a chest, or a Glass Ooze hidden in poor light, isn't a monster you can see.
        // Why it stopped goes with it (ui/input.js says so when a walk is cut short; Eric 2026-12-29).
        const seen = isVisible(state, monster) && !monster.hidden && !monster.disguised;
        if (event.type !== 'attack' && !def.rooted && (ABOUT_YOU.has(event.type) || seen)) EventBus.emit('travel:interrupt', { why: seen ? 'near' : 'unseen', monster: name });
      }
    }
  }

  // The Blob grows a cell toward you (blob.js), on any free, unburning square it could stand on.
  function grow(core, def) {
    const g = def.blob;
    const cellDef = data.monsters.find((d) => d.id === g.cell);
    if (!cellDef) return;
    const cell = growBlob(state, core, g, {
      canGrow: (x, y) => canEnter(state, x, y) && !monsterAt(state, x, y) && !(state.player.x === x && state.player.y === y) && !state.env.get(key(x, y))?.burning,
      makeCell: (x, y) => {
        const m = makeCell(cellDef, `blob-grown-${state.blobGrown = (state.blobGrown ?? 0) + 1}`, x, y, core, config.monsterHabitats.default);
        Object.assign(m, { aware: true, lastKnown: [state.player.x, state.player.y] });
        return m;
      },
    });
    if (cell && isVisible(state, cell)) log(text.log.blobGrows);
  }

  // An egg sac in the lair hatches (the Brood Mother's hatch): the one nearest you, so the brood
  // comes at you. The newborn is on her side, follows her, and knows where you are.
  function hatch(mother, def) {
    const h = def.hatch;
    const r = state.lair;
    const into = data.monsters.find((d) => d.id === h.into);
    if (!r || !into) return;
    const { player } = state;
    let best = null;
    for (let y = r.y0; y <= r.y1; y++) {
      for (let x = r.x0; x <= r.x1; x++) {
        if (getCell(state.grid, x, y) !== h.terrain || monsterAt(state, x, y)) continue;
        const d = Math.max(Math.abs(x - player.x), Math.abs(y - player.y));
        if (!best || d < best.d) best = { x, y, d };
      }
    }
    if (!best) return;
    setCell(state.grid, best.x, best.y, h.leaves ?? 'floor');
    state.tileHp?.delete(key(best.x, best.y));
    const m = makeMonster(into, `hatch-${state.hatched = (state.hatched ?? 0) + 1}`, best.x, best.y, config.monsterHabitats.default);
    Object.assign(m, { side: mother.side, leader: mother.id, aware: true, lastKnown: [player.x, player.y] });
    const home = state.monsters.find((o) => o.side === mother.side && o.home)?.home;
    if (home) m.home = home;
    m.knowsTraps = knowsTraps(data, into);
    state.monsters.push(m);
    log(state.visible.has(key(best.x, best.y)) ? text.log.hatchSeen : text.log.hatchHeard);
  }

  // The Black Obelisk summons (monster-ai.js): def.obelisk.summon.count of summon.id on free squares
  // next to it (else nearest in its lair), on its side, following it, knowing where you are.
  function obeliskSummon(obelisk, def) {
    const s = def.obelisk.summon;
    const into = data.monsters.find((d) => d.id === s.id);
    if (!into) return;
    const { player } = state;
    const r = state.lair ?? { x0: obelisk.x - 2, x1: obelisk.x + 2, y0: obelisk.y - 2, y1: obelisk.y + 2 };
    const spots = [];
    for (let y = r.y0; y <= r.y1; y++) {
      for (let x = r.x0; x <= r.x1; x++) {
        if (!canEnter(state, x, y) || monsterAt(state, x, y) || (x === player.x && y === player.y)) continue;
        spots.push({ x, y, d: Math.max(Math.abs(x - obelisk.x), Math.abs(y - obelisk.y)) });
      }
    }
    spots.sort((a, b) => a.d - b.d);
    let made = 0;
    for (let n = state.envRng.range(s.count); n > 0 && spots.length; n--) {
      const near = spots.filter((p) => p.d === spots[0].d);
      const at = near[state.envRng.int(0, near.length - 1)];
      spots.splice(spots.indexOf(at), 1);
      const m = makeMonster(into, `summon-${state.summoned = (state.summoned ?? 0) + 1}`, at.x, at.y, config.monsterHabitats.default);
      Object.assign(m, { side: obelisk.side, leader: obelisk.id, aware: true, lastKnown: [player.x, player.y], summoned: true });
      const home = state.monsters.find((o) => o.side === obelisk.side && o.home)?.home;
      if (home) m.home = home;
      m.knowsTraps = knowsTraps(data, into);
      state.monsters.push(m);
      made++;
    }
    if (!made) return;
    const seen = isVisible(state, obelisk);
    if (seen) show('fx:cast', { id: 'obelisk', x: obelisk.x, y: obelisk.y });
    log(seen ? text.log.obeliskSummon : text.log.obeliskSummonHeard, { monster: def.name, summoned: into.name });
  }

  // A rift lets something through (monster-ai.js): one def.rift.summon on a free square beside it (else
  // two squares off), knowing where you are. Summoned: no XP, so a rift can't be farmed.
  function riftSummon(rift, def) {
    const into = data.monsters.find((d) => d.id === def.rift.summon);
    if (!into) return;
    const { player } = state;
    let spots = [];
    for (let r = 1; r <= 2 && !spots.length; r++) {
      for (let y = rift.y - r; y <= rift.y + r; y++) for (let x = rift.x - r; x <= rift.x + r; x++) {
        if (Math.max(Math.abs(x - rift.x), Math.abs(y - rift.y)) !== r) continue;
        if (!canEnter(state, x, y) || monsterAt(state, x, y) || (x === player.x && y === player.y)) continue;
        spots.push([x, y]);
      }
    }
    if (!spots.length) return;
    const [x, y] = spots[state.envRng.int(0, spots.length - 1)];
    const m = makeMonster(into, `summon-${state.summoned = (state.summoned ?? 0) + 1}`, x, y, config.monsterHabitats.default);
    Object.assign(m, { aware: true, lastKnown: [player.x, player.y], summoned: true, riftOf: rift.id });
    m.knowsTraps = knowsTraps(data, into);
    state.monsters.push(m);
    const seen = isVisible(state, rift);
    if (seen) show('fx:cast', { id: 'rift', x: rift.x, y: rift.y });
    log(seen ? text.log.riftSummon : text.log.riftSummonHeard, { monster: def.name, summoned: into.name });
  }

  // A Kobold Trapper sets a trap where it stands (monster-ai.js). Hidden, unless you saw it done.
  function layTrap(m, def, id, [x, y]) {
    const seen = state.visible?.has(key(x, y)) ?? false;
    if (state.traps?.some((t) => t.x === x && t.y === y)) return;
    (state.traps ??= []).push({ id, x, y, known: seen, disarm: 0, laidBy: m.id });
    if (seen) log(text.log.layTrap, { monster: def.name });
  }

  // The Basilisk's stare (monster-ai.js): you turn to stone for def.gaze.stoneTurns (held: every action
  // is spent, game.js applyCommand) if it could see you. Out of its sight, the stare is wasted.
  // target: a creature it was fighting instead of you (Eric: it stares at you or an enemy): stone just the same.
  function stoneGaze(m, def, hits, target = null) {
    const p = state.player;
    if (isVisible(state, m)) show('fx:cast', { id: 'gaze', x: m.x, y: m.y });
    sound('zap');
    if (target) {
      if (!hits || target.hp <= 0) return;
      target.held = def.gaze.stoneTurns;
      target.heldBy = 'stone';
      target.heldAt = null; // nothing to tear free of
      if (isVisible(state, target)) {
        show('fx:cast', { id: 'gaze', x: target.x, y: target.y });
        show('fx:popup', { x: target.x, y: target.y, text: text.popups.stone, kind: 'status', id: target.id });
        log(text.log.gazeHitsMonster, { monster: def.name, target: monsterDef(target).name });
      }
      return;
    }
    if (!hits) {
      if (isVisible(state, m)) log(text.log.gazeMiss, { monster: def.name });
      return;
    }
    show('fx:cast', { id: 'gaze', x: p.x, y: p.y });
    p.held = def.gaze.stoneTurns;
    p.heldBy = 'stone';
    show('fx:popup', { x: p.x, y: p.y, text: text.popups.stone, kind: 'status', id: 'player' });
    log(text.log.gazeHit, { monster: def.name });
  }

  // The Basilisk smashes a statue you hide behind (monster-ai.js): rubble, loud, and the stare's way is open.
  // The screen keeps the statue standing until its lunge (fx:cellHold now, fx:cellRelease in its beat,
  // half a bump in: the blow lands), then shows it break with the crumble sound.
  function smashStatue(m, def, [x, y]) {
    const was = getCell(state.grid, x, y);
    const t = state.terrain[was];
    setCell(state.grid, x, y, t?.brokenTo ?? 'rubble');
    EventBus.emit('fx:cellHold', { x, y, cell: was });
    const [fx, fy] = nearestTile(m, x, y); // the lunge from the square beside it
    bump(m.id, fx, fy, x, y);
    show('fx:cellRelease', { x, y, afterMs: (data.visuals?.animation?.bumpMs ?? 160) / 2,
      cast: { id: `break:${t?.material ?? 'stone'}`, fallback: 'break', x, y, from: [m.x, m.y] }, sfx: 'crumble' });
    if (state.visible?.has(key(x, y)) || isVisible(state, m)) log(text.log.statueSmashed, { monster: def.name });
  }

  // The Black Obelisk's beam (monster-ai.js): the target becomes the next creature up its chain
  // (def.obelisk.changes: rat -> giant rat -> ratman) at that creature's full health, still on its side.
  function obeliskChange(obelisk, def, target) {
    const into = data.monsters.find((d) => d.id === def.obelisk.changes[target.type]);
    if (!into || target.hp <= 0) return;
    const was = monsterDef(target).name;
    const keep = { side: target.side ?? obelisk.side, leader: obelisk.id, home: target.home, summoned: target.summoned, xpAs: target.xpAs ?? target.type };
    const fresh = makeMonster(into, target.id, target.x, target.y, config.monsterHabitats.default);
    for (const k of Object.keys(target)) if (!(k in fresh) && !['faceX'].includes(k)) delete target[k];
    Object.assign(target, fresh, keep, { aware: true, lastKnown: [state.player.x, state.player.y], knowsTraps: knowsTraps(data, into) });
    if (isVisible(state, obelisk) || isVisible(state, target)) {
      show('fx:shot', { kind: 'death', from: [obelisk.x, obelisk.y], path: line(obelisk.x, obelisk.y, target.x, target.y).slice(1), end: [target.x, target.y], enemy: true });
      show('fx:cast', { id: 'obelisk', x: target.x, y: target.y });
    }
    if (isVisible(state, target)) log(text.log.obeliskChange, { monster: def.name, was, now: into.name });
    sound('zap');
  }

  // A war drum (Goblin Drummer): heard anywhere on the floor. Every goblin it calls wakes and comes for you.
  function answerDrum(def) {
    const { player } = state;
    for (const o of state.monsters) {
      if (o.hp <= 0 || o.disguised || !def.drum.calls.includes(o.type)) continue;
      o.asleep = false;
      o.aware = true;
      o.lastKnown = [player.x, player.y];
    }
    // drum.firstLine / againLine: its own sound (the Lantern Scout's whistle), counted on its own.
    const flag = def.drum.firstLine ? `called:${def.id}` : 'drummed';
    const again = flag === 'drummed' ? state.drummed : !!state.calls?.[flag];
    log(text.log[again ? def.drum.againLine : def.drum.firstLine] ?? (again ? text.log.drumAgain : text.log.drumFirst));
    if (flag === 'drummed') state.drummed = true;
    else (state.calls ??= {})[flag] = true;
  }

  // One monster attacks another (see hunting.js). You see it if either is in view; a kill
  // out of sight but close by is heard as a shriek.
  function monsterFights(attacker, def, target) {
    const tdef = monsterDef(target);
    const damage = throughIncorporeal(tdef, applyArmor(rollDamage(state.combatRng, def.damage) + chantBonus(attacker, data), tdef.armor, config.combat, state.combatRng));
    target.hp -= damage;
    target.foe = attacker.id; // it fights back
    target.attackedBy = attacker.id; // its friends may join in (stance: defends)
    target.attackedTurn = state.run.turn;
    target.asleep = false;
    attacker.fightTurn = state.run.turn; // busy fighting: off guard for a sneak attack (stealth.js)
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
    // The Monstrous Gloomcrawler grows with every body it eats (bosses.json feedGrowth).
    if (def.feedGrowth) {
      monster.maxHp += def.feedGrowth;
      monster.hp += def.feedGrowth;
      if (isVisible(state, monster)) log(text.log.monsterGrows, { monster: def.name });
    }
  }


  return {
    // Everyone takes their turn, one beat each; the dead are cleared away at the end.
    monstersAct() {
      state = deps.getState();
      vision = deps.getVision();
      monstersAct();
    },
    // The Necromancer's pit: up to 'count' bodies nearest him rise at once (game.js, on entering his lair).
    raisePit(necro, count) {
      state = deps.getState();
      const ctx = castCtx();
      const bodies = (state.corpses ?? []).filter((b) => !b.burned && !monsterAt(state, b.x, b.y))
        .sort((a, b) => chebyshev(a.x, a.y, necro.x, necro.y) - chebyshev(b.x, b.y, necro.x, necro.y) || a.y - b.y || a.x - b.x)
        .slice(0, count);
      return bodies.map((b) => ctx.makeRisen(necro, b)).filter(Boolean);
    },
  };
}
