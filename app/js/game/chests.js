// Chest runtime: opening (setting off an unknown trap first), disarming a known trap, and burning.
// A chest's trap lives in state.traps on the chest's tile (origin "chest"), so light, Search,
// disarming and setting it off from a distance all work exactly like floor traps.
// state.chests = [{ x, y, type (treasure.json chest type), contents: [{ itemId } | { gold, look }] }]
//
// ctx is game.js's context (state, data, text, log, catalog, spawnLoot, ...).

import { key, getCell, setCell } from './grid.js?v=0.20.31';
import { trapAt, trigger, moveIntoKnownTrap, alert } from './traps.js?v=0.20.31';
import { rollDamage } from './combat.js?v=0.20.31';
import { chestType } from './treasure.js?v=0.20.31';

export const chestAt = (state, x, y) => state.chests?.find((c) => c.x === x && c.y === y) ?? null;

// Fire on the chest's tile destroys any scrolls inside.
function burnScrolls(ctx, chest) {
  const { state, catalog, text, log } = ctx;
  if (!state.env.get(key(chest.x, chest.y))?.burning) return;
  const before = chest.contents.length;
  chest.contents = chest.contents.filter((c) => !c.itemId || !['scroll', 'book'].includes(catalog.get(c.itemId)?.look)); // paper burns: scrolls and books
  if (chest.contents.length < before && state.visible?.has(key(chest.x, chest.y))) log(text.log.chestScrollsBurn);
}

function spill(ctx, chest, openCell) {
  const { state } = ctx;
  burnScrolls(ctx, chest);
  if (getCell(state.grid, chest.x, chest.y) === 'chest' && openCell) {
    setCell(state.grid, chest.x, chest.y, openCell);
    (state.openChests ??= []).push({ x: chest.x, y: chest.y, type: chest.type }); // its look, opened (renderer)
  }
  for (const c of chest.contents) ctx.spawnLoot(chest.x, chest.y, c);
  state.chests = state.chests.filter((ch) => ch !== chest);
}

// The player moves into a chest. Returns null if there's no chest there, else whether a turn was used.
export function moveIntoChest(ctx, x, y) {
  const { state, text, log } = ctx;
  const chest = chestAt(state, x, y);
  if (!chest) return null;
  if (!unlock(ctx, chest)) return chest.lockTried; // still locked: a blow at the lock used a turn, a key-only lock didn't
  const trap = trapAt(state, x, y);
  if (trap?.known) return moveIntoKnownTrap(ctx, x, y); // disarm first
  if (trap) trigger(ctx, trap, state.player);
  const empty = !chest.contents.length;
  spill(ctx, chest, 'chest-open');
  if (!state.dead) log(empty ? text.log.chestEmpty : text.log.chestOpen);
  ctx.sound?.('chest');
  ctx.award?.('chest', `${x},${y}`);
  return true;
}

// A locked chest (treasure.json lock): your key opens it (used up); without one you hammer at the
// lock with your weapon (lock.hp), every blow waking monsters within lock.noise. Returns true once open.
function unlock(ctx, chest) {
  const { state, data, text, log, catalog } = ctx;
  const type = chestType(data, chest.type);
  const lock = type?.lock;
  chest.lockTried = false;
  if (!lock || chest.unlocked) return true;
  const name = type.name;
  const keyName = catalog.get(lock.key)?.name ?? lock.key;
  // The key ring (player.keys); the pack too, for anything put there before keys had a ring.
  const ring = [state.player.keys ?? [], state.player.pack].find((list) => list.some((it) => it.id === lock.key));
  if (ring) {
    ring.splice(ring.findIndex((it) => it.id === lock.key), 1);
    chest.unlocked = true;
    log(text.log.chestUnlocked, { chest: name, key: keyName });
    ctx.sound?.('unlock');
    return true;
  }
  if (!lock.hp) { // a lock only its key opens (the Gold Key): a click, and a word over it (Eric)
    log(text.log.chestNeedsKey, { chest: name, key: keyName });
    ctx.sound?.('click');
    ctx.popup?.({ x: chest.x, y: chest.y, text: text.popups.needsKey, kind: 'status', id: `chest:${chest.x},${chest.y}` });
    return false;
  }
  const stats = state.player.stats;
  chest.lockHp = (chest.lockHp ?? lock.hp) - rollDamage(ctx.rng, stats.damage, stats.upgrade);
  chest.lockTried = true;
  if (lock.noise) alert(state, chest.x, chest.y, lock.noise);
  ctx.sound?.('hammer');
  if (chest.lockHp > 0) { log(text.log.chestLocked, { chest: name, hp: chest.lockHp }); return false; }
  chest.unlocked = true;
  log(text.log.chestSmashed, { chest: name });
  return true;
}

// A burning chest bursts open: its trap goes off, scrolls burn, the rest spills out.
export function burnChests(ctx) {
  const { state, text, log } = ctx;
  for (const chest of [...(state.chests ?? [])]) {
    const burning = state.env.get(key(chest.x, chest.y))?.burning;
    if (!burning && getCell(state.grid, chest.x, chest.y) === 'chest') continue;
    const trap = trapAt(state, chest.x, chest.y);
    if (trap) trigger(ctx, trap, null);
    if (state.visible?.has(key(chest.x, chest.y))) log(text.log.chestBurnsOpen);
    spill(ctx, chest, null);
  }
}
