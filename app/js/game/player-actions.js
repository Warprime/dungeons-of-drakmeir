// Inventory actions: pick up, drop, equip, unequip. Each returns true if it used a turn.
// ctx: { state, data, catalog, eqConfig, log, text, refreshStats }

import { equip, unequip, planEquip, slotsFor } from './equipment.js?v=0.20.11';
import { itemName, isMagical } from './items.js?v=0.20.11';
import { onPutOn } from './jewelry.js?v=0.20.11';

export function itemsAt(state, x, y) {
  return state.items.filter((i) => i.x === x && i.y === y);
}

// auto: true when walking onto the tile (skips things the player dropped there).
export function pickUp(ctx, auto) {
  const { state, catalog, eqConfig, log, text } = ctx;
  const { player } = state;
  let took = false;
  for (const ground of itemsAt(state, player.x, player.y)) {
    if (auto && ground.dropped) continue;
    if (ground.gold) {
      player.gold += ground.gold;
      log(text.log.pickupGold, { amount: ground.gold });
      ctx.sound?.('gold');
    } else if (ground.ammo) {
      const cap = ctx.data.config.quiver.capacity;
      const room = Math.max(0, cap - (player.quiver[ground.ammo] ?? 0));
      const take = Math.min(room, ground.count);
      if (!take) continue;
      player.quiver[ground.ammo] = (player.quiver[ground.ammo] ?? 0) + take;
      log(text.log.pickupAmmo, { count: take, ammo: text.ammoNames[ground.ammo] ?? ground.ammo });
      ctx.sound?.('pickup');
      ground.count -= take;
      if (ground.count > 0) { took = true; continue; }
    } else if (catalog.get(ground.item.id)?.kind === 'key') { // keys go on the ring: no pack slot
      (player.keys ??= []).push(ground.item);
      log(text.log.pickup, { item: itemName(catalog, ground.item, state) });
      ctx.sound?.('pickup');
    } else if (player.pack.length < eqConfig.backpackSize) {
      player.pack.push(ground.item);
      log(text.log.pickup, { item: itemName(catalog, ground.item, state) });
      ctx.sound?.('pickup');
      ctx.onPickup?.(ground.item);
      if (!ground.dropped) autoEquip(ctx, ground.item);
    } else {
      log(text.log.packFull, { item: itemName(catalog, ground.item, state) });
      continue;
    }
    state.items = state.items.filter((i) => i !== ground);
    took = true;
  }
  return took;
}

// Picked up into an empty slot, plain gear goes straight on (Eric): weapons, bows, armour, shields
// and torches with nothing magic about them (magic could be cursed; wands, rings and amulets never),
// only where nothing is worn and nothing would be pushed off. A weapon takes the main hand only:
// a second one in the off hand is your choice (Dual Wielding). Costs no extra turn.
const AUTO_KINDS = new Set(['weapon', 'ranged', 'armor', 'shield', 'light']);
function autoEquip(ctx, item) {
  const { state, catalog, eqConfig } = ctx;
  if (!AUTO_KINDS.has(catalog.get(item.id)?.kind) || isMagical(catalog, item) || item.hidden || item.curseHidden || item.cursed) return;
  const slot = slotsFor(catalog, eqConfig, item, state.player)[0];
  if (!slot || state.player.equip[slot]) return;
  const plan = planEquip(state.player, catalog, eqConfig, item, slot);
  if (!plan.ok || plan.displaced.length) return;
  equipItem(ctx, item.uid, slot);
}

// Drop from the pack (uid) or straight from an equipped slot (slot).
// An equipped torch is set down still burning: a light you can leave behind (and it can light oil).
export function drop(ctx, uid, slot = null, litLine = null) {
  const { state, catalog, log, text } = ctx;
  const { player } = state;
  let item;
  if (slot) {
    item = player.equip[slot];
    if (!item) return false;
    player.equip[slot] = null;
  } else {
    item = player.pack.find((i) => i.uid === uid);
    if (!item) return false;
    player.pack = player.pack.filter((i) => i !== item);
  }
  const def = catalog.get(item.id).def;
  const lit = !!slot && !!def.staysLitWhenDropped;
  state.items.push({ x: player.x, y: player.y, item, dropped: true, lit });
  if (slot) ctx.refreshStats();
  if (lit) {
    log(litLine ?? text.log.putDownTorch, { item: itemName(catalog, item, state) });
    if (ctx.env.props(state, player.x, player.y).flammable) ctx.applyElement('fire', player.x, player.y);
  } else {
    log(text.log.drop, { item: itemName(catalog, item, state) });
  }
  return true;
}

export function equipItem(ctx, uid, slot, quiet = false) {
  const { state, catalog, eqConfig, log, text } = ctx;
  const item = state.player.pack.find((i) => i.uid === uid);
  if (!item) return false;
  let plan = planEquip(state.player, catalog, eqConfig, item, slot);
  // A two-handed weapon (bow, greataxe) pushes a held light out of the off hand: a light that
  // keeps burning is set down at your feet, so its glow stays with you instead of going in the pack.
  const light = plan.displaced?.find((s) => s !== slot && state.player.equip[s]
    && catalog.get(state.player.equip[s].id).def.staysLitWhenDropped);
  if (plan.ok && light) {
    const held = state.player.equip[light];
    drop(ctx, null, light, text.log.setDownLight);
    plan = planEquip(state.player, catalog, eqConfig, item, slot);
    if (!plan.ok) { // can't happen (one fewer item to place), but never lose the light
      state.items = state.items.filter((i) => i.item !== held);
      state.player.equip[light] = held;
      ctx.refreshStats();
    }
  }
  if (!plan.ok) {
    log(text.inventory[plan.reason] ?? text.inventory.full);
    return false;
  }
  equip(state.player, catalog, eqConfig, uid, slot);
  ctx.refreshStats();
  if (!quiet) log(text.log.equip, { item: itemName(catalog, item, state) });
  ctx.sound?.('equip');
  // Equipping a magical item shows what it is.
  if (item.hidden) { item.hidden = false; log(text.log.enchantRevealed, { item: itemName(catalog, item, state) }); }
  onPutOn(ctx, item); // rings and amulets: what it is, any curse, duplicates cancelling
  return true;
}

// Holding a bow, crossbow or sling and stepping into a monster: you put it away and draw the best
// melee weapon in your pack as part of the attack, no turn lost (Eric 2026-12-21: players with a sling
// in hand were punching for 1-2). Nothing happens with no melee weapon in the pack, or no room for the
// ranged one (a two-handed weapon would also push out a shield).
// Then (Eric 2026-12-23, the same idea for shields): a torch in the off hand and a shield in the pack,
// the torch is set down still burning on your square and the shield goes on, also free. You pick the
// torch up again yourself.
export function drawMeleeWeapon(ctx) {
  const drew = drawWeapon(ctx);
  return raiseShield(ctx) || drew;
}

function raiseShield(ctx) {
  const { state, catalog, log, text } = ctx;
  const p = state.player;
  const torch = p.equip.leftHand;
  if (!torch || !catalog.get(torch.id)?.def?.staysLitWhenDropped) return false;
  const shield = p.pack.find((i) => catalog.get(i.id)?.kind === 'shield');
  if (!shield) return false;
  const plan = planEquip(p, catalog, ctx.eqConfig, shield, 'leftHand');
  if (!plan.ok || plan.displaced.some((slot) => slot !== 'leftHand')) return false; // a two-handed weapon: no room
  drop(ctx, null, 'leftHand', text.log.torchForShield.replace('{shield}', itemName(catalog, shield, state)));
  return equipItem(ctx, shield.uid, 'leftHand', true);
}

function drawWeapon(ctx) {
  const { state, catalog, log, text } = ctx;
  const p = state.player;
  if (catalog.get(p.equip.rightHand?.id)?.kind !== 'ranged') return false;
  const score = (i) => { const d = catalog.get(i.id).def.damage; return (d[0] + d[1]) / 2 + (i.hidden ? 0 : i.upgrade ?? 0); };
  const best = p.pack.filter((i) => catalog.get(i.id)?.kind === 'weapon').sort((a, b) => score(b) - score(a))[0];
  if (!best) return false;
  const ranged = p.equip.rightHand;
  const plan = planEquip(p, catalog, ctx.eqConfig, best, 'rightHand');
  if (!plan.ok) return false;
  log(text.log.drawWeapon, { ranged: itemName(catalog, ranged, state), item: itemName(catalog, best, state) });
  return equipItem(ctx, best.uid, 'rightHand', true);
}

export function unequipSlot(ctx, slot) {
  const { state, catalog, eqConfig, log, text } = ctx;
  const result = unequip(state.player, eqConfig, slot);
  if (!result.ok) { log(text.inventory.full); return false; }
  ctx.refreshStats();
  log(text.log.unequip, { item: itemName(catalog, result.item, state) });
  return true;
}
