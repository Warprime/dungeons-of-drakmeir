// Potions (drink / throw), scrolls (read), identification, and the player's timed conditions.
// ctx: { state, data, catalog, text, log, refreshStats, applyElement, killMonster, damagePlayer,
//        monsterDef, eqConfig }

import { slayerBonus } from './combat.js?v=0.20.35';
import { itemName, isUnknown, needsIdentify, canUpgrade } from './items.js?v=0.20.35';
import { trace } from './projectiles.js?v=0.20.35';
import { monsterAt } from './creatures.js?v=0.20.35';
import { getCell, setCell, key, DIRS_8 } from './grid.js?v=0.20.35';

import { isUndead } from './undead-profile.js?v=0.20.35'; // healing hurts every undead, the risen too
import { tickCorrodedPlayer } from './acid.js?v=0.20.35';
import { throwWeapon } from './throw-weapon.js?v=0.20.35';

function takeFromPack(state, uid) {
  const item = state.player.pack.find((i) => i.uid === uid);
  if (item) state.player.pack = state.player.pack.filter((i) => i !== item);
  return item;
}

function identify(ctx, item) {
  const { state, catalog, log, text } = ctx;
  if (!isUnknown(state, catalog, item)) return;
  state.identified.add(item.id);
  log(text.log.identified, { item: catalog.get(item.id).name });
}

// Arcane Knowledge perk, on picking up an unknown item: rank 1 senses whether it's harmful
// (a drink-harmful potion, a cursed ring or amulet); rank 2 identifies it outright.
export function arcanePickup(ctx, item) {
  const { state, catalog, log, text } = ctx;
  const rank = state.player.arcane ?? 0;
  if (!rank || !needsIdentify(state, catalog, item)) return;
  if (rank >= 2) {
    state.identified.add(item.id);
    item.hidden = false;
    const curseSeen = !!item.curseHidden;
    item.curseHidden = false;
    log(text.log.arcaneKnows, { item: itemName(catalog, item, state) });
    if (curseSeen) log(text.log.arcaneCurse, { curse: state.curseNames.get(item.curse), description: state.curseText.get(item.curse) });
    return;
  }
  if (item.sensed) return;
  const def = catalog.get(item.id).def;
  const name = itemName(catalog, item, state); // before the tag goes on
  item.sensed = item.curse || def?.drinkHarmful ? 'harmful' : 'safe';
  log(item.sensed === 'harmful' ? text.log.senseHarmful : text.log.senseSafe, { item: name });
}

// Alchemist perk: potions work better on you. Helpful drinks heal more and last longer;
// a harmful one (drinking Flame) ends sooner; thrown potions hurt more and last longer.
function alchemy(p, effect, mode) {
  const b = p.potionBonus ?? 0;
  if (!b) return effect;
  const up = (n) => Math.round(n * (1 + b));
  const out = { ...effect };
  if (mode === 'harmful') { if (out.turns) out.turns = Math.max(1, Math.round(out.turns * (1 - b))); return out; }
  if (mode === 'drink' && out.heal) out.heal = up(out.heal);
  if (mode === 'throw' && out.undeadDamage) out.undeadDamage = up(out.undeadDamage);
  if (out.turns) out.turns = up(out.turns);
  return out;
}

export function drink(ctx, uid) {
  const { state, catalog, log, text } = ctx;
  const item = state.player.pack.find((i) => i.uid === uid);
  const def = item && catalog.get(item.id).def;
  if (!def?.drink) return false;
  log(text.log.drink, { item: itemName(catalog, item, state) });
  ctx.sound?.('drink');
  takeFromPack(state, uid);
  identify(ctx, item);

  const p = state.player;
  const d = alchemy(p, def.drink, def.drinkHarmful ? 'harmful' : 'drink');
  if (d.heal) {
    const before = p.hp;
    p.hp = Math.min(p.maxHp, p.hp + d.heal);
    log(text.log.heal, { amount: p.hp - before });
    if (p.conditions.poison) { delete p.conditions.poison; log(text.log.poisonCured); } // healing cures poison
  }
  if (d.healPerTurn) { p.conditions.regen = { perTurn: d.healPerTurn, turns: d.turns }; log(text.log.regen); }
  if (d.setGlow) { p.conditions.glow = { value: d.setGlow, turns: d.turns }; ctx.refreshStats(); log(text.log.glowUp); }
  if (d.burnSelf) { p.conditions.burning = { perTurn: d.burnSelf, turns: d.turns }; log(text.log.burnSelf); }
  if (d.darkVision) { p.conditions.darkVision = { radius: d.darkVision, turns: d.turns }; log(text.log.darkVisionOn); }
  if (d.curePoison && p.conditions.poison) { delete p.conditions.poison; log(text.log.poisonCured); }
  if (d.poisonImmune) { p.conditions.poisonImmune = { turns: d.poisonImmune }; log(text.log.antidoteOn); } // the Antidote
  ctx.castFx?.({ id: `drink:${item.id}`, x: p.x, y: p.y }); // render/fx-traps.js: sprites.json fxCasts
  return true;
}

// Where a thrown flask lands: the first creature in the way, else the target, else just before a wall.
export function throwPath(state, data, x, y, seenOnly = false) {
  return trace(state, x, y, { range: data.config.throwRange, pierce: false, intoWalls: false, seenOnly });
}

export function throwItem(ctx, uid, x, y) {
  const { state, data, catalog, log, text } = ctx;
  const item = state.player.pack.find((i) => i.uid === uid);
  const def = item && catalog.get(item.id).def;
  if (!def?.throw) return throwWeapon(ctx, uid, x, y); // a weapon (throw-weapon.js), else nothing to throw
  const shot = throwPath(state, data, x, y);
  if (!shot.impact) return false;
  log(text.log.throw, { item: itemName(catalog, item, state) });
  // look: its picture in flight (an unknown potion looks like its colour)
  ctx.fx({ kind: 'flask', path: shot.path, end: shot.impact, look: state.appearances?.get(item.id)?.sprite ?? item.id });
  takeFromPack(state, uid);
  identify(ctx, item);
  log(text.log.shatter);

  const [ix, iy] = shot.impact;
  const t = alchemy(state.player, def.throw, 'throw');
  const target = monsterAt(state, ix, iy);
  if (target) target.aware = true;

  if (target && (t.heal || t.healPerTurn)) {
    const mdef = ctx.monsterDef(target);
    if (isUndead(mdef)) {
      const dmg = t.undeadDamage ?? (t.undeadDamageInstead ? t.healPerTurn * t.turns : 0);
      if (dmg) hurtMonster(ctx, target, dmg + slayerBonus(state.player, target, mdef), text.log.undeadHurt); // Undead Bane, Giant Killer
    } else if (t.heal) {
      target.hp = Math.min(target.maxHp, target.hp + t.heal);
      log(text.log.monsterHealed, { monster: mdef.name });
    } else {
      target.regen = { perTurn: t.healPerTurn, turns: t.turns };
      log(text.log.monsterHealed, { monster: mdef.name });
    }
  }
  if (t.glow) {
    const lightDef = data.lightSources.find((l) => l.id === 'glow-pool');
    state.groundLights.push({ x: ix, y: iy, source: 'glow-pool', turnsLeft: t.turns, total: t.turns, glow: t.glow ?? lightDef.glow });
  }
  if (t.giveDarkVision) {
    // The misuse: everything nearby can now see you in the dark.
    for (const [dx, dy] of [[0, 0], ...DIRS_8]) {
      const m = monsterAt(state, ix + dx, iy + dy);
      if (m && !m.darkVision) {
        m.darkVision = { radius: t.giveDarkVision, turns: t.turns };
        log(text.log.monsterDarkVision, { monster: ctx.monsterDef(m).name });
      }
    }
  }
  if (t.fireBurst) {
    // Full flame where it lands, half flame around it. Flammable tiles catch fire properly.
    ctx.env.flame(state, ix, iy, { intensity: t.centerIntensity, turns: t.turns, byPlayer: true });
    for (const [dx, dy] of DIRS_8) ctx.env.flame(state, ix + dx, iy + dy, { intensity: t.ringIntensity, turns: t.turns, byPlayer: true });
  }
  if (t.oilSplash) oilSplash(ctx, t, ix, iy);
  ctx.landed?.(ix, iy); // a flask can set off a trap
  return true;
}

// Oil Flask: oil where it lands. Plain, scorched and wet floor become oil; other squares you can walk
// on get a coat (environment.js coatOil). It doesn't light itself, unless the splash touches a fire:
// a square of it on or next to a campfire, a brazier (t.lightsFrom) or a burning square (Eric 2026-12-23).
function oilSplash(ctx, t, ix, iy) {
  const { state, log, text, env } = ctx;
  const squares = t.oilSplash.map(([dx, dy]) => [ix + dx, iy + dy]);
  const soaked = [];
  for (const [x, y] of squares) {
    const cell = getCell(state.grid, x, y);
    if (t.onto.includes(cell)) {
      setCell(state.grid, x, y, 'oil');
      const s = state.env.get(key(x, y));
      if (s?.wet) delete s.wet; // oil over the wet
    }
    if (getCell(state.grid, x, y) === 'oil' || env.coatOil(state, x, y, t)) soaked.push([x, y]);
  }
  log(text.log.oilSplash);
  const fire = (x, y) => (t.lightsFrom ?? []).includes(getCell(state.grid, x, y)) || env.isBurning(state, x, y);
  const touches = squares.some(([x, y]) => [[0, 0], ...DIRS_8].some(([dx, dy]) => fire(x + dx, y + dy)));
  if (!touches || !soaked.length) return;
  for (const [x, y] of soaked) env.flame(state, x, y, { intensity: 1, turns: 2 });
  log(text.log.oilCatches);
}

function hurtMonster(ctx, m, damage, template) {
  const def = ctx.monsterDef(m);
  m.hp -= damage;
  m.aware = true;
  if (m.hp <= 0) ctx.killMonster(m, ctx.text.log.playerKills);
  else ctx.log(template, { monster: def.name, damage });
}

// A scroll is used up, unless Scholar keeps it (player.scrollKeep: the chance; seeded, ctx.rng).
function useScroll(ctx, uid) {
  if (ctx.state.player.scrollKeep && ctx.rng.chance(ctx.state.player.scrollKeep)) { ctx.log(ctx.text.log.scrollKept); return; }
  takeFromPack(ctx.state, uid);
}

// Upgrade scroll: +1 to a weapon, armor or shield (equipped or in the pack), or to a wand's or staff's most
// charges (and it gains that charge at once, like Attunement; Eric 2026-12-25), up to the cap.
export function read(ctx, uid, targetUid) {
  const { state, data, catalog, log, text } = ctx;
  const scroll = state.player.pack.find((i) => i.uid === uid);
  const def = scroll && catalog.get(scroll.id).def;
  if (!def?.read) return false;
  const all = [...state.player.pack, ...Object.values(state.player.equip).filter(Boolean)];
  const target = all.find((i) => i.uid === targetUid);
  if (def.read.identify) {
    if (!target || !needsIdentify(state, catalog, target)) return false;
    useScroll(ctx, uid);
    if (target.hidden) {
      target.hidden = false;
      log(text.log.enchantRevealed, { item: itemName(catalog, target, state) });
      return true;
    }
    state.identified.add(target.id);
    const curseSeen = !!target.curseHidden;
    target.curseHidden = false; // jewelry: the scroll shows its curse too
    log(text.log.identifiedScroll, { item: itemName(catalog, target, state) });
    if (curseSeen) log(text.log.jewelryCursed, { curse: state.curseNames.get(target.curse), description: state.curseText.get(target.curse) });
    return true;
  }
  if (!target || !canUpgrade(catalog, target)) return false;
  if ((target.upgrade ?? 0) >= data.config.combat.upgradeCap) { log(text.inventory.maxUpgrade); return false; }
  useScroll(ctx, uid);
  target.upgrade = (target.upgrade ?? 0) + def.read.upgrade;
  if (catalog.get(target.id).kind === 'wand' && !catalog.get(target.id).def.endless) target.charges += def.read.upgrade; // Magic Missile: +1 damage instead (magic.js zap)
  ctx.refreshStats();
  log(text.log.read, { item: itemName(catalog, target, state) });
  ctx.sound?.('read');
  return true;
}

// The player's timed conditions, once per player turn.
export function tickPlayerConditions(ctx) {
  const { state, log, text } = ctx;
  const p = state.player;
  const c = p.conditions;
  if (c.regen) {
    p.hp = Math.min(p.maxHp, p.hp + c.regen.perTurn);
    if (--c.regen.turns <= 0) delete c.regen;
  }
  if (c.darkVision && --c.darkVision.turns <= 0) {
    delete c.darkVision;
    log(text.log.darkVisionOff);
  }
  if (c.glow && --c.glow.turns <= 0) {
    delete c.glow;
    ctx.refreshStats();
    log(text.log.glowFades);
  }
  if (c.poisonImmune && --c.poisonImmune.turns <= 0) { delete c.poisonImmune; log(text.log.antidoteOff); }
  if (c.weakened && --c.weakened.turns <= 0) { delete c.weakened; log(text.log.weakenedOff); } // the Banshee's Wail
  if (c.poison) { // Venomous bites
    log(text.log.poisonHurts, { damage: c.poison.perTurn });
    ctx.damagePlayer(c.poison.perTurn, text.death.poison, 'poison');
    if (--c.poison.turns <= 0) delete c.poison;
  }
  tickCorrodedPlayer(ctx); // acid (the Acid Drake): water washes it off
  if (c.burning) {
    const cell = getCell(state.grid, p.x, p.y);
    if (state.terrain[cell].material === 'water') {
      delete c.burning; // water puts you out
    } else {
      log(text.log.youBurn, { damage: c.burning.perTurn });
      ctx.damagePlayer(c.burning.perTurn, text.death.fire, 'fire');
      if (--c.burning.turns <= 0) delete c.burning;
    }
  }
}

// Shuffled potion looks for this run (same for everyone on a daily seed).
export function assignAppearances(state, data, catalog, rng, text, format) {
  const looks = [...data.config.identification.appearances];
  for (let i = looks.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [looks[i], looks[j]] = [looks[j], looks[i]];
  }
  state.appearances = new Map();
  state.identified = new Set();
  const unknown = data.consumables.filter((c) => !c.alwaysIdentified && !c.read).map((c) => c.id);
  unknown.forEach((id, i) => {
    const look = looks[i % looks.length];
    state.appearances.set(id, { label: format(text.unknownPotion, { appearance: look.name }), color: look.color, sprite: `potion.${look.name.toLowerCase()}` });
    // Eric 2026-12-19: every potion known from the start (config identification.potionsKnown). They
    // keep a look all the same: the colour is their picture. Same rng draws either way.
    if (data.config.identification.potionsKnown) state.identified.add(id);
  });
  // Wands get common woods, staffs rare materials.
  const woods = data.config.identification.wandLooks;
  for (const kind of ['wand', 'staff']) {
    const pool = [...woods[kind]];
    for (let i = pool.length - 1; i > 0; i--) { const j = rng.int(0, i); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    data.magic.items.filter((m) => m.kind === kind).forEach((m, i) => {
      const material = pool[i % pool.length];
      state.appearances.set(m.id, { label: format(text.unknownWand, { material, kind: text.wandKinds[kind] }), sprite: `${kind}.${material.toLowerCase()}` });
    });
  }
  // Rings and amulets get metals and stones (after the wands, so their looks stay the same).
  const j = data.jewelry;
  if (!j) return;
  for (const [list, looks, label, kind] of [[j.rings, data.config.identification.ringLooks, text.unknownRing, 'ring'], [j.amulets, data.config.identification.amuletLooks, text.unknownAmulet, 'amulet']]) {
    const pool = [...looks];
    for (let i = pool.length - 1; i > 0; i--) { const k = rng.int(0, i); [pool[i], pool[k]] = [pool[k], pool[i]]; }
    list.forEach((r, i) => state.appearances.set(r.id, { label: format(label, { material: pool[i % pool.length] }), sprite: `${kind}.${pool[i % pool.length].toLowerCase()}` }));
  }
  state.curseNames = new Map(j.curses.list.map((c) => [c.id, c.name]));
  state.sensedTags = text.sensedTags; // Arcane Knowledge rank 1 (arcanePickup)
  state.curseText = new Map(j.curses.list.map((c) => [c.id, c.description]));
}

export { key };
