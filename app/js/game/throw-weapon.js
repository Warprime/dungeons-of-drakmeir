// Throwing a weapon from the pack (Eric 2026-12-24: throw daggers and spears as real weapons).
// Daggers, spears and hand axes (weapons.json thrown: true) hit for their own damage, upgrades
// included; any other weapon thrown hits for 1, like a rock. Same reach as a thrown potion
// (config.throwRange), a turn. Armor stops it as it stops a shot; the Slayers add, Piercing Shot
// gets past armor. It lands where it hit (or where it came down) for you to pick up again; you walk
// onto it and take it back as you would any item. Deep water swallows it.

import { throwPath } from './consumables.js?v=0.20.36';
import { itemName } from './items.js?v=0.20.36';
import { monsterAt } from './creatures.js?v=0.20.36';
import { rollDamage, applyArmor, throughIncorporeal, weakenedBlow, slayerBonus } from './combat.js?v=0.20.36';
import { getCell, key } from './grid.js?v=0.20.36';

export const isWeapon = (entry) => entry?.kind === 'weapon' || entry?.kind === 'ranged';

export function throwWeapon(ctx, uid, x, y) {
  const { state, data, catalog, log, text } = ctx;
  const p = state.player;
  const item = p.pack.find((i) => i.uid === uid);
  const entry = item && catalog.get(item.id);
  if (!isWeapon(entry)) return false;
  const shot = throwPath(state, data, x, y);
  if (!shot.impact) return false;
  const name = itemName(catalog, item, state);
  log(text.log.throwWeapon, { item: name });
  p.pack = p.pack.filter((i) => i !== item);
  ctx.fx({ kind: 'flask', path: shot.path, end: shot.impact, look: item.id }); // its own picture, spinning

  const [ix, iy] = shot.impact;
  const m = monsterAt(state, ix, iy);
  if (m) {
    const mdef = ctx.monsterDef(m);
    m.disguised = false; // a Mimic: hit, it shows itself
    m.asleep = false; m.aware = true; m.lastKnown = [p.x, p.y];
    const raw = entry.def.thrown ? rollDamage(ctx.rng, entry.def.damage, item.upgrade ?? 0) + slayerBonus(p, m, mdef) : 1;
    const armor = Math.max(0, (mdef.armor ?? 0) - (p.shotPierce ?? 0));
    const dealt = weakenedBlow(p, throughIncorporeal(mdef, applyArmor(raw, armor, data.config.combat, ctx.rng), (item.upgrade ?? 0) > 0));
    m.hp -= dealt;
    ctx.sound?.('thud');
    if (m.hp <= 0) ctx.killMonster(m, text.log.playerKills);
    else log(text.log.thrownHits, { item: name, monster: mdef.name, damage: dealt });
  } else {
    ctx.landed?.(ix, iy); // it can set off a trap where it comes down
  }
  const s = state.env.get(key(ix, iy));
  if (getCell(state.grid, ix, iy) === 'water-deep' && !s?.frozen) { log(text.log.thrownSinks, { item: name }); return true; }
  if (!m) log(text.log.thrownLands, { item: name });
  state.items.push({ x: ix, y: iy, item });
  return true;
}

// Throwing the torch in your hand (Eric 2026-12-31: to light oil from a distance instead of walking up
// to it). Only fire lights (torches; a lantern would break). Same reach and path as a thrown flask; it
// does no damage, lands where it stops (at a creature's feet if it hits one) and keeps burning there,
// lighting what burns on that square (oil, webs) and any gas, as the Burn command does. Water puts it
// out. You walk over and pick it up again.
export function heldTorch(state, catalog) {
  return ['light'].find((s) => { // the light slot (equipment.js)
    const def = state.player.equip[s] && catalog.get(state.player.equip[s].id)?.def;
    return def?.staysLitWhenDropped && def.element === 'fire';
  }) ?? null;
}

export function throwTorch(ctx, x, y) {
  const { state, data, catalog, log, text } = ctx;
  const p = state.player;
  const slot = heldTorch(state, catalog);
  if (!slot) return false;
  const shot = throwPath(state, data, x, y);
  if (!shot.impact) return false;
  const item = p.equip[slot];
  const name = itemName(catalog, item, state);
  log(text.log.torchThrow, { item: name });
  ctx.fx({ kind: 'flask', path: shot.path, end: shot.impact, look: `${item.id}.lit` });
  p.equip[slot] = null;
  ctx.refreshStats();
  const [ix, iy] = shot.impact;
  const m = monsterAt(state, ix, iy);
  if (m) {
    m.disguised = false; m.asleep = false; m.aware = true; m.lastKnown = [p.x, p.y];
    log(text.log.torchBounces, { item: name, monster: ctx.monsterDef(m).name });
  } else {
    ctx.landed?.(ix, iy); // it can set off a trap where it comes down
  }
  const s = state.env.get(key(ix, iy));
  const wet = (state.terrain[getCell(state.grid, ix, iy)]?.waterDepth ?? 0) >= 1 && !s?.frozen;
  state.items.push({ x: ix, y: iy, item, dropped: true, lit: !wet });
  if (wet) { log(text.log.torchDoused, { item: name }); return true; }
  if (!m) log(text.log.torchLands, { item: name });
  if (ctx.env.props(state, ix, iy).flammable) ctx.applyElement('fire', ix, iy);
  else if (ctx.gasAt?.(state, ix, iy) > 0) ctx.env.flame(state, ix, iy, { intensity: 1, turns: 1 });
  return true;
}
