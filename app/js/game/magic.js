// Wands and staffs (bolts of fire, frost, lightning) and ranged weapons (sling, bow, crossbow).
// ctx: same as consumables.js plus env.

import { trace } from './projectiles.js?v=0.20.27';
import { itemName, maxCharges } from './items.js?v=0.20.27';
import { rollDamage, applyArmor, throughIncorporeal, weakenedBlow } from './combat.js?v=0.20.27';
import { getCell, key } from './grid.js?v=0.20.27';

import { monsterAt, distanceTo } from './creatures.js?v=0.20.27';
import { DIRS_8 } from './grid.js?v=0.20.27';
import { canEnter } from './movement.js?v=0.20.27';
import { shotPerks, afterShotHit } from './ranger.js?v=0.20.27';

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
  item.charges -= 1;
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
    if (target.hp <= 0) ctx.killMonster(target, text.log.playerKills);
    else {
      log(text.log.boltHits, { monster: mdef.name, damage: dealt });
      if (def.holdTurns) { target.held = def.holdTurns; target.heldBy = 'frost'; log(text.log.frozenInPlace, { monster: mdef.name }); }
    }
  }
  return true;
}

// Wands and staffs in your hands regain one charge every rechargeTurns (Eric 2026-12-26; in the pack
// they keep their progress but don't gain). Perks (docs/perk-plan.md): Attunement raises every wand's
// and staff's most charges, held or not (each gains the new charge at once, the first turn it's yours);
// Mana Charge: rechargePercent of the turns (80, then 60: 60 -> 48 -> 36).
export function rechargeStaffs(state, catalog) {
  const p = state.player;
  const held = heldWands(p, catalog);
  for (const item of [...p.pack, ...held]) {
    if (catalog.get(item.id).kind !== 'wand') continue;
    const def = catalog.get(item.id).def;
    const attune = (p.maxCharges ?? 0) - (item.attuned ?? 0);
    if (attune > 0) { item.charges += attune; item.attuned = p.maxCharges; }
    if (!held.includes(item)) continue;
    const every = Math.round((def.rechargeTurns ?? 0) * (p.rechargePercent || 100) / 100);
    if (!every || item.charges >= maxCharges(catalog.get(item.id), item)) continue;
    item.recharge = (item.recharge ?? 0) + 1;
    if (item.recharge >= every) { item.charges += 1; item.recharge = 0; }
  }
}

// ---------- ranged weapons ----------

// seenOnly: the aim preview (see trace).
export function shotPath(state, x, y, seenOnly = false) {
  const r = state.player.stats.ranged;
  return trace(state, x, y, { range: r.range, pierce: !!r.piercing, intoWalls: false, seenOnly });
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
    const raw = roll + (p.rangedDamage ?? 0) + (p.slayers?.[mdef.family] ?? 0) + perks.bonus;
    const armor = Math.max(0, (mdef.armor ?? 0) - (p.shotPierce ?? 0));
    const dealt = weakenedBlow(p, throughIncorporeal(mdef, pointBlank ? raw : applyArmor(raw, armor, data.config.combat, ctx.rng), (weapon.upgrade ?? 0) > 0));
    m.hp -= dealt;
    m.aware = true;
    m.lastKnown = [p.x, p.y];
    afterShotHit(state, m);
    if (m.hp <= 0) ctx.killMonster(m, text.log.playerKills);
    else if (m.pinned > 0 && p.pinShot) log(text.log.shotPins, { ammo: ammoName.replace(/s$/, ''), monster: mdef.name, damage: dealt });
    else log(text.log.shotHits, { ammo: ammoName.replace(/s$/, ''), monster: mdef.name, damage: dealt });
  }
  if (!shot.hits.length) {
    log(text.log.shotMisses, { ammo: ammoName.replace(/s$/, '') });
    ctx.landed?.(shot.impact[0], shot.impact[1]); // a stone or arrow can set off a trap
  }
  const end = shot.hits.length && !r.piercing ? [shot.hits[0].x, shot.hits[0].y] : shot.impact;
  ctx.fx({ kind: r.ammo === 'unlimited' ? 'stone' : r.ammo === 'bolt' ? 'quarrel' : 'arrow', path: shot.path, end, bounce: r.bounces ? bounceTile(state, end) : null });
  if (r.ammo !== 'unlimited') {
    const [lx, ly] = shot.hits.length && !r.piercing ? [shot.hits[0].x, shot.hits[0].y] : shot.impact;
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
