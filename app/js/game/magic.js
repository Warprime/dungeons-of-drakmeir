// Wands and staffs (bolts of fire, frost, lightning) and ranged weapons (sling, bow, crossbow).
// ctx: same as consumables.js plus env.

import { trace } from './projectiles.js?v=0.20.30';
import { itemName, maxCharges } from './items.js?v=0.20.30';
import { rollDamage, applyArmor, throughIncorporeal, weakenedBlow, slayerBonus } from './combat.js?v=0.20.30';
import { getCell, key } from './grid.js?v=0.20.30';

import { monsterAt, distanceTo } from './creatures.js?v=0.20.30';
import { DIRS_8 } from './grid.js?v=0.20.30';
import { canEnter } from './movement.js?v=0.20.30';
import { shotPerks, afterShotHit } from './ranger.js?v=0.20.30';
import { focusHit } from './combat-traits.js?v=0.20.30';

// Cosmetic: where a sling stone skips to after it hits (deterministic, no RNG use).
function bounceTile(state, [x, y]) {
  const options = DIRS_8.map(([dx, dy]) => [x + dx, y + dy]).filter(([bx, by]) => canEnter(state, bx, by));
  return options.length ? options[state.run.turn % options.length] : null;
}

// ---------- wands & staffs ----------

export function boltPath(state, data, x, y, seenOnly = false) {
  return trace(state, x, y, { range: data.magic.range, pierce: false, intoWalls: true, seenOnly });
}

// Tiles a bolt would affect beyond the impact tile (for the aim preview).
export function boltArea(ctx, element, impact) {
  if (!impact) return [];
  const [x, y] = impact;
  if (element === 'lightning') return ctx.env.conductiveRegion(ctx.state, x, y);
  if (element === 'fire') return ctx.env.burnRegion(ctx.state, x, y);
  return [impact];
}

// The wands and staffs in your hands (Eric 2026-12-26: only those recharge and glow).
export function heldWands(player, catalog) {
  return [player.equip?.rightHand, player.equip?.leftHand].filter((i) => i && catalog.get(i.id)?.kind === 'wand');
}
// A wand or staff you carry, in the pack or in a hand (both can zap).
export function wandByUid(player, catalog, uid) {
  return [...player.pack, ...heldWands(player, catalog)].find((i) => i.uid === uid) ?? null;
}

export function zap(ctx, uid, x, y) {
  const { state, data, catalog, log, text } = ctx;
  const item = wandByUid(state.player, catalog, uid);
  const entry = item && catalog.get(item.id);
  if (entry?.kind !== 'wand') return false;
  if (item.charges <= 0) { log(text.log.noCharges, { item: itemName(ctx.catalog, item, state) }); return false; }
  const shot = boltPath(state, data, x, y);
  if (!shot.impact) return false;
  const gear = state.player.gear ?? {};
  if (gear.saveCharge > 0 && ctx.rng.chance(gear.saveCharge)) log(text.log.hourglassCharge); // Hourglass: no charge used
  else item.charges -= 1;
  const wasUnknown = state.appearances?.has(item.id) && !state.identified.has(item.id);
  log(text.log.zap, { item: wasUnknown ? state.appearances.get(item.id).label : entry.name });
  ctx.sound?.('zap');
  if (wasUnknown) { state.identified.add(item.id); log(text.log.identified, { item: entry.name }); }

  const def = entry.def;
  ctx.fx({ kind: def.element, path: shot.path, end: shot.impact });
  const [ix, iy] = shot.impact;
  const target = monsterAt(state, ix, iy);
  const result = ctx.applyElement(def.element, ix, iy); // lightning: damages everyone in connected water
  const shocked = result?.electrified?.some(([ex, ey]) => ex === ix && ey === iy);

  if (target && target.hp > 0 && !shocked) {
    const mdef = ctx.monsterDef(target);
    const base = def.damage + (state.player.wandDamage ?? 0); // Wand Mastery
    const dealt = def.element === 'fire' ? Math.round(base * (mdef.fireTaken ?? 1)) : base; // Kindling undead
    target.hp -= dealt; // magic ignores armor
    target.aware = true;
    if (def.element === 'fire') ctx.markBurned(target);
    if (target.hp <= 0) {
      ctx.killMonster(target, text.log.playerKills);
      if (gear.killCharge > 0 && item.charges < maxCharges(entry, item)) { // Ember Stone: a zap kill gives a charge back
        item.charges = Math.min(maxCharges(entry, item), item.charges + gear.killCharge);
        log(text.log.emberCharge, { item: itemName(ctx.catalog, item, state) });
      }
    } else {
      log(text.log.boltHits, { monster: mdef.name, damage: dealt });
      if (def.holdTurns) { target.held = def.holdTurns; target.heldBy = 'frost'; log(text.log.frozenInPlace, { monster: mdef.name }); }
      focusHit(ctx, target); // a focus in the off hand (foci.json): Hex Doll, Bone Talisman, Snare Fetish
    }
    // Chain Rune: the bolt jumps to one creature next to its target (the first found round it), for half.
    const next = gear.chainZap > 0 ? DIRS_8.map(([dx, dy]) => monsterAt(state, ix + dx, iy + dy)).find((o) => o && o !== target && o.hp > 0) : null;
    if (next) {
      const ndef = ctx.monsterDef(next);
      const half = Math.ceil(base * gear.chainZap);
      const jump = def.element === 'fire' ? Math.round(half * (ndef.fireTaken ?? 1)) : half;
      next.hp -= jump;
      next.aware = true;
      if (def.element === 'fire') ctx.markBurned(next);
      log(text.log.chainZap, { monster: ndef.name, damage: jump });
      if (next.hp <= 0) ctx.killMonster(next, text.log.playerKills);
    }
  }
  return true;
}

// Eric 2026-12-31: only the Ring of Mana recharges wands and staffs: the ones in your hands regain one
// charge every rechargeSteps squares you walk (steps, not turns, so waiting does nothing; in the pack
// they keep their progress but don't gain). Without the ring nothing recharges. Perks (docs/perk-plan.md):
// Attunement raises every wand's and staff's most charges, held or not (attuneWands, every turn);
// Mana Charge: rechargePercent of the steps (80, then 60: 15 -> 12 -> 9). stepped: you walked a square.
export function rechargeStaffs(state, catalog, stepped = false) {
  const p = state.player;
  const held = heldWands(p, catalog);
  attuneWands(state, catalog);
  if (!stepped) return;
  for (const item of held) {
    const every = Math.round((p.gear?.rechargeSteps ?? 0) * (p.rechargePercent || 100) / 100);
    if (!every || item.charges >= maxCharges(catalog.get(item.id), item)) continue;
    item.recharge = (item.recharge ?? 0) + 1;
    if (item.recharge >= every) { item.charges += 1; item.recharge = 0; }
  }
}

// Attunement: every wand and staff you carry gains the new charges at once (also the moment you take
// the perk: game.js perk:choose, so the pack shows them before your next turn; Eric 2026-12-31).
export function attuneWands(state, catalog) {
  const p = state.player;
  for (const item of [...p.pack, ...heldWands(p, catalog)]) {
    if (catalog.get(item.id).kind !== 'wand') continue;
    const attune = (p.maxCharges ?? 0) - (item.attuned ?? 0);
    if (attune > 0) { item.charges += attune; item.attuned = p.maxCharges; }
  }
}

// ---------- ranged weapons ----------

// seenOnly: the aim preview (see trace).
export function shotPath(state, x, y, seenOnly = false) {
  const r = state.player.stats.ranged;
  return trace(state, x, y, { range: r.range, pierce: r.piercing ? true : state.player.gear?.skullPierce ?? false, intoWalls: false, seenOnly }); // Arcane Skull: through 1
}

function ammoLost(state, x, y) {
  const s = state.env.get(key(x, y));
  const cell = getCell(state.grid, x, y);
  return !!s?.burning || (cell === 'water-deep' && !s?.frozen);
}

function dropAmmo(state, ammo, x, y) {
  if (ammoLost(state, x, y)) return;
  const pile = state.items.find((i) => i.ammo === ammo && i.x === x && i.y === y);
  if (pile) pile.count += 1;
  else state.items.push({ x, y, ammo, count: 1 });
}

export function shoot(ctx, x, y) {
  const { state, data, text, log } = ctx;
  const p = state.player;
  const r = p.stats.ranged;
  if (!r) return false;
  const ammoName = text.ammoNames[r.ammo] ?? r.ammo;
  const weapon = p.stats.rangedItem;

  if (r.reloadTurns && weapon.unloaded) {
    weapon.unloaded = false;
    log(text.log.reloading);
    return true; // reloading takes the turn
  }
  if (r.ammo !== 'unlimited' && (p.quiver[r.ammo] ?? 0) <= 0) { log(text.log.noAmmo, { ammo: ammoName }); return false; }

  const shot = shotPath(state, x, y);
  if (!shot.impact) return false;
  if (r.ammo !== 'unlimited') p.quiver[r.ammo] -= 1;
  if (r.reloadTurns) weapon.unloaded = true;
  log(text.log.shoot);

  for (const m of shot.hits) {
    const mdef = ctx.monsterDef(m);
    // Slings are weak point-blank: no room to swing (unless Point Blank). The Ranger's perks (ranger.js):
    // Point Blank and Steady Aim add, Ambush makes a sneak hit.
    const perks = shotPerks(state, data, m, distanceTo(m, p.x, p.y), r, weapon);
    const pointBlank = perks.weak;
    if (perks.ambush && !pointBlank) { log(text.log.sneak); ctx.sound?.('sneak'); }
    // Marksman and the Slayers add to a shot; Piercing Shot gets past armor.
    const roll = pointBlank ? r.pointBlankDamage : perks.ambush || rollDamage(ctx.rng, r.damage, weapon.upgrade ?? 0);
    const raw = roll + (p.rangedDamage ?? 0) + slayerBonus(p, m, mdef) + perks.bonus;
    const armor = Math.max(0, (mdef.armor ?? 0) - (p.shotPierce ?? 0));
    const dealt = weakenedBlow(p, throughIncorporeal(mdef, pointBlank ? raw : applyArmor(raw, armor, data.config.combat, ctx.rng), (weapon.upgrade ?? 0) > 0));
    m.hp -= dealt;
    m.aware = true;
    m.lastKnown = [p.x, p.y];
    afterShotHit(state, m);
    if (m.hp <= 0) ctx.killMonster(m, text.log.playerKills);
    else if (m.pinned > 0 && p.pinShot) log(text.log.shotPins, { ammo: ammoName.replace(/s$/, ''), monster: mdef.name, damage: dealt });
    else log(text.log.shotHits, { ammo: ammoName.replace(/s$/, ''), monster: mdef.name, damage: dealt });
    if (m.hp > 0) focusHit(ctx, m); // a focus in the off hand (foci.json): Hex Doll, Bone Talisman
  }
  if (!shot.hits.length) {
    log(text.log.shotMisses, { ammo: ammoName.replace(/s$/, '') });
    ctx.landed?.(shot.impact[0], shot.impact[1]); // a stone or arrow can set off a trap
  }
  // Where it stops: the creature it hit (the last of them with the Arcane Skull, once it has hit two), else the end of the line.
  const skull = !r.piercing && p.gear?.skullPierce > 0;
  const stopper = shot.hits.length && !r.piercing && (!skull || shot.hits.length > p.gear.skullPierce) ? shot.hits[shot.hits.length - 1] : null;
  const end = stopper ? [stopper.x, stopper.y] : shot.impact;
  ctx.fx({ kind: r.ammo === 'unlimited' ? 'stone' : r.ammo === 'bolt' ? 'quarrel' : 'arrow', path: shot.path, end, bounce: r.bounces ? bounceTile(state, end) : null });
  if (r.ammo !== 'unlimited') {
    const [lx, ly] = end;
    dropAmmo(state, r.ammo, lx, ly);
  }
  return true;
}

// The quiver fills when you first get a weapon that uses it, and refills on the stairs.
export function fillQuiver(state, catalog, data, onlyEmpty) {
  const p = state.player;
  const owned = [...p.pack, ...Object.values(p.equip).filter(Boolean)]
    .map((i) => catalog.get(i.id))
    .filter((e) => e.kind === 'ranged' && e.def.ammo !== 'unlimited');
  const filled = new Set();
  for (const e of owned) {
    const ammo = e.def.ammo;
    const cap = data.config.quiver.capacity;
    if (onlyEmpty && p.quiver[ammo] !== undefined) continue;
    if ((p.quiver[ammo] ?? 0) < cap) { p.quiver[ammo] = cap; filled.add(ammo); }
  }
  return [...filled];
}

export { itemName };
