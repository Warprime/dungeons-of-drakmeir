// Wands and staffs (bolts of fire, frost, lightning) and ranged weapons (sling, bow, crossbow).
// ctx: same as consumables.js plus env.

import { trace } from './projectiles.js?v=0.20.37';
import { itemName, maxCharges } from './items.js?v=0.20.37';
import { rollDamage, applyArmor, throughIncorporeal, weakenedBlow, slayerBonus } from './combat.js?v=0.20.37';
import { getCell, key } from './grid.js?v=0.20.37';

import { monsterAt, distanceTo } from './creatures.js?v=0.20.37';
import { DIRS_8 } from './grid.js?v=0.20.37';
import { canEnter } from './movement.js?v=0.20.37';
import { shotPerks, afterShotHit } from './ranger.js?v=0.20.37';
import { focusHit } from './combat-traits.js?v=0.20.37';

// Cosmetic: where a sling stone skips to after it hits (deterministic, no RNG use).
function bounceTile(state, [x, y]) {
  const options = DIRS_8.map(([dx, dy]) => [x + dx, y + dy]).filter(([bx, by]) => canEnter(state, bx, by));
  return options.length ? options[state.run.turn % options.length] : null;
}

// ---------- wands & staffs ----------

// A wand that never runs out (Eric 2027-01-01: the Wand of Magic Missile, the Mage's kit; magic.json endless).
export const isEndless = (entry) => !!entry?.def?.endless;
// How far a wand's bolt reaches: its own range (Magic Missile), else magic.json range.
export const boltRange = (data, def) => def?.range ?? data.magic.range;

export function boltPath(state, data, x, y, seenOnly = false, range = data.magic.range) {
  return trace(state, x, y, { range, pierce: false, intoWalls: true, seenOnly });
}

// The squares within r of (x, y), (x, y) itself left out.
function around(x, y, r) {
  const out = [];
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx || dy) out.push([x + dx, y + dy]);
  return out;
}

// Tiles a bolt would affect beyond the impact tile (for the aim preview): what the element spreads
// through (water for lightning, what burns for fire), and a burst round the impact (def.burst).
export function boltArea(ctx, def, impact) {
  if (!impact) return [];
  const [x, y] = impact;
  const spread = def.element === 'lightning' ? ctx.env.conductiveRegion(ctx.state, x, y)
    : def.element === 'fire' ? ctx.env.burnRegion(ctx.state, x, y) : [impact];
  if (!def.burst) return spread;
  const seen = new Set(spread.map(([a, b]) => key(a, b)));
  return [...spread, ...[impact, ...around(x, y, def.burst)].filter(([a, b]) => !seen.has(key(a, b)))];
}

// The wands and staffs in your hands (Eric 2026-12-26: only those recharge and glow).
export function heldWands(player, catalog) {
  return [player.equip?.rightHand, player.equip?.leftHand].filter((i) => i && catalog.get(i.id)?.kind === 'wand');
}
// A wand or staff you carry, in the pack or in a hand (both can zap).
export function wandByUid(player, catalog, uid) {
  return [...player.pack, ...heldWands(player, catalog)].find((i) => i.uid === uid) ?? null;
}

// Zap (Eric 2027-01-01): the bolt hits what it reaches for the wand's damage (Magic Missile: a roll,
// + its upgrade). Fire bursts round the impact (def.burst squares), lightning jumps on to creatures
// near its target (def.chain jumps, + the Chain Rune's), each for half (rounded up). A staff's burst or
// chain reaches one step further. Frost holds what it hits (a staff's burst holds too).
export function zap(ctx, uid, x, y) {
  const { state, data, catalog, log, text } = ctx;
  const item = wandByUid(state.player, catalog, uid);
  const entry = item && catalog.get(item.id);
  if (entry?.kind !== 'wand') return false;
  const endless = isEndless(entry);
  if (!endless && item.charges <= 0) { log(text.log.noCharges, { item: itemName(ctx.catalog, item, state) }); return false; }
  const def = entry.def;
  const shot = boltPath(state, data, x, y, false, boltRange(data, def));
  if (!shot.impact) return false;
  const gear = state.player.gear ?? {};
  if (endless) { /* never runs out */ }
  else if (gear.saveCharge > 0 && ctx.rng.chance(gear.saveCharge)) log(text.log.hourglassCharge); // Hourglass: no charge used
  else item.charges -= 1;
  const wasUnknown = state.appearances?.has(item.id) && !state.identified.has(item.id);
  log(text.log.zap, { item: wasUnknown ? state.appearances.get(item.id).label : entry.name });
  ctx.sound?.('zap');
  if (wasUnknown) { state.identified.add(item.id); log(text.log.identified, { item: entry.name }); }

  const fxKind = def.fx ?? def.element;
  ctx.fx({ kind: fxKind, path: shot.path, end: shot.impact });
  const [ix, iy] = shot.impact;
  const target = monsterAt(state, ix, iy);
  const result = def.element === 'magic' ? null : ctx.applyElement(def.element, ix, iy); // lightning: damages everyone in connected water
  const shocked = result?.electrified?.some(([ex, ey]) => ex === ix && ey === iy);
  const base = (Array.isArray(def.damage) ? rollDamage(ctx.rng, def.damage, endless ? item.upgrade ?? 0 : 0) : def.damage)
    + (state.player.wandDamage ?? 0); // Wand Mastery
  const half = Math.ceil(base / 2);
  const hit = new Set(); // each creature once (a big one fills several squares)
  let recharged = false;
  const hurt = (m, amount, how) => { // how: 'bolt' (what it hit), 'burst' or 'chain'
    const first = how === 'bolt';
    hit.add(m);
    const mdef = ctx.monsterDef(m);
    amount += slayerBonus(state.player, m, mdef); // the Banes and Giant Killer: every creature the zap hurts (Eric 2027-01-01)
    const dealt = def.element === 'fire' ? Math.round(amount * (mdef.fireTaken ?? 1)) : amount; // Kindling undead
    m.hp -= dealt; // magic ignores armor
    m.aware = true;
    if (def.element === 'fire') ctx.markBurned(m);
    if (m.hp <= 0) {
      ctx.killMonster(m, text.log.playerKills);
      if (!endless && !recharged && gear.killCharge > 0 && item.charges < maxCharges(entry, item)) { // Ember Stone: a zap kill gives a charge back
        recharged = true;
        item.charges = Math.min(maxCharges(entry, item), item.charges + gear.killCharge);
        log(text.log.emberCharge, { item: itemName(ctx.catalog, item, state) });
      }
      return;
    }
    log(first ? text.log.boltHits : how === 'chain' ? text.log.chainZap : text.log.boltSplash, { monster: mdef.name, damage: dealt });
    if (def.holdTurns && (first || def.burst)) { m.held = def.holdTurns; m.heldBy = 'frost'; log(text.log.frozenInPlace, { monster: mdef.name }); }
    if (first) focusHit(ctx, m); // a focus in the off hand (foci.json): Hex Doll, Bone Talisman, Snare Fetish
  };

  const struck = target && target.hp > 0 && !shocked ? target : null;
  if (struck) hurt(struck, base, 'bolt');
  // The burst: everything round the impact (you too, if you stand that close).
  if (def.burst) {
    ctx.areaFx?.({ kind: fxKind, at: [ix, iy], radius: def.burst });
    for (const [bx, by] of around(ix, iy, def.burst)) {
      if (bx === state.player.x && by === state.player.y) { log(text.log.burstYou, { damage: half }); ctx.damagePlayer(half, entry.name, def.element === 'magic' ? null : def.element); continue; }
      const m = monsterAt(state, bx, by);
      if (m && m.hp > 0 && !hit.has(m) && m !== struck) hurt(m, half, 'burst');
    }
  }
  // The chain: from the creature it hit on to the nearest one within 2 squares not yet struck, and on.
  const jumps = struck ? (def.chain ?? 0) + (gear.chainJumps ?? 0) : 0;
  let from = struck;
  for (let j = 0; j < jumps; j++) {
    const next = state.monsters
      .filter((o) => o.hp > 0 && !hit.has(o) && !o.disguised && distanceTo(o, from.x, from.y) <= 2)
      .sort((a, b) => distanceTo(a, from.x, from.y) - distanceTo(b, from.x, from.y))[0];
    if (!next) break;
    ctx.fx({ kind: fxKind, from: [from.x, from.y], path: [[next.x, next.y]], end: [next.x, next.y] });
    hurt(next, half, 'chain');
    from = next;
  }
  return true;
}

// Eric 2027-01-01: only the Mana Charge perk recharges wands and staffs: the ones in your hands regain one
// charge every rechargeSteps squares you walk (10, then 8 at rank 2; steps, not turns, so waiting does
// nothing; in the pack they keep their progress but don't gain). Without the perk nothing recharges (the
// Wand of Magic Missile never runs out). Attunement raises every wand's and staff's most charges, held or
// not (attuneWands, every turn). stepped: you walked a square.
export function rechargeStaffs(state, catalog, stepped = false) {
  const p = state.player;
  const held = heldWands(p, catalog);
  attuneWands(state, catalog);
  if (!stepped) return;
  for (const item of held) {
    const every = p.rechargeSteps ?? 0;
    if (!every || isEndless(catalog.get(item.id)) || item.charges >= maxCharges(catalog.get(item.id), item)) continue;
    item.recharge = (item.recharge ?? 0) + 1;
    if (item.recharge >= every) { item.charges += 1; item.recharge = 0; }
  }
}

// Attunement: every wand and staff you carry gains the new charges at once (also the moment you take
// the perk: game.js perk:choose, so the pack shows them before your next turn; Eric 2026-12-31).
// A rank that goes away (a Book of Attunement dropped: Eric 2027-01-01) takes its charges back: the
// most goes down, and a charge you hadn't used goes with it. One the wand no longer has is owed
// (attuneDebt) and paid first out of the next rank, so dropping and taking back the book never adds charges.
export function attuneWands(state, catalog) {
  const p = state.player;
  const want = p.maxCharges ?? 0;
  for (const item of [...p.pack, ...heldWands(p, catalog)]) {
    if (catalog.get(item.id).kind !== 'wand' || isEndless(catalog.get(item.id))) continue;
    const attune = want - (item.attuned ?? 0);
    if (!attune) continue;
    if (attune > 0) {
      const pay = Math.min(item.attuneDebt ?? 0, attune);
      item.charges += attune - pay;
      item.attuneDebt = (item.attuneDebt ?? 0) - pay;
    } else {
      const take = Math.min(item.charges, -attune);
      item.charges -= take;
      item.attuneDebt = (item.attuneDebt ?? 0) + (-attune - take);
    }
    if (!item.attuneDebt) delete item.attuneDebt;
    item.attuned = want;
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
  const ammoOne = text.ammoOne?.[r.ammo] ?? ammoName.replace(/s$/, ''); // one of them: a knife, not a 'knive'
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
  log(r.throws ? text.log.throwKnife : text.log.shoot);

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
    else if (m.pinned > 0 && p.pinShot) log(text.log.shotPins, { ammo: ammoOne, monster: mdef.name, damage: dealt });
    else log(text.log.shotHits, { ammo: ammoOne, monster: mdef.name, damage: dealt });
    if (m.hp > 0) focusHit(ctx, m); // a focus in the off hand (foci.json): Hex Doll, Bone Talisman
  }
  if (!shot.hits.length) {
    log(text.log.shotMisses, { ammo: ammoOne });
    ctx.landed?.(shot.impact[0], shot.impact[1]); // a stone or arrow can set off a trap
  }
  // Where it stops: the creature it hit (the last of them with the Arcane Skull, once it has hit two), else the end of the line.
  const skull = !r.piercing && p.gear?.skullPierce > 0;
  const stopper = shot.hits.length && !r.piercing && (!skull || shot.hits.length > p.gear.skullPierce) ? shot.hits[shot.hits.length - 1] : null;
  const end = stopper ? [stopper.x, stopper.y] : shot.impact;
  ctx.fx({ kind: r.ammo === 'unlimited' ? 'stone' : r.ammo === 'bolt' ? 'quarrel' : r.ammo === 'knife' ? 'knife' : 'arrow', look: r.flyLook, path: shot.path, end, bounce: r.bounces ? bounceTile(state, end) : null }); // flyLook: a thrown knife spins
  if (r.ammo !== 'unlimited') {
    const [lx, ly] = end;
    dropAmmo(state, r.ammo, lx, ly);
  }
  return true;
}

// How many of an ammo the quiver holds (config.quiver: throwing knives have their own most).
export const quiverCap = (data, ammo) => data.config.quiver.capacityByAmmo?.[ammo] ?? data.config.quiver.capacity;

// The quiver fills when you first get a weapon that uses it, and refills on the stairs.
export function fillQuiver(state, catalog, data, onlyEmpty) {
  const p = state.player;
  const owned = [...p.pack, ...Object.values(p.equip).filter(Boolean)]
    .map((i) => catalog.get(i.id))
    .filter((e) => e.kind === 'ranged' && e.def.ammo !== 'unlimited');
  const filled = new Set();
  for (const e of owned) {
    const ammo = e.def.ammo;
    const cap = quiverCap(data, ammo);
    if (onlyEmpty && p.quiver[ammo] !== undefined) continue;
    if ((p.quiver[ammo] ?? 0) < cap) { p.quiver[ammo] = cap; filled.add(ammo); }
  }
  return [...filled];
}

export { itemName };
