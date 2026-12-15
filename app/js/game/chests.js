// Chest runtime: opening (setting off an unknown trap first), disarming a known trap, and burning.
// A chest's trap lives in state.traps on the chest's tile (origin "chest"), so light, Search,
// disarming and setting it off from a distance all work exactly like floor traps.
// state.chests = [{ x, y, type (treasure.json chest type), contents: [{ itemId } | { gold, look }] }]
//
// ctx is game.js's context (state, data, text, log, catalog, spawnLoot, ...).

import { key, getCell, setCell } from './grid.js?v=0.18.20';
import { trapAt, trigger, moveIntoKnownTrap } from './traps.js?v=0.18.20';

export const chestAt = (state, x, y) => state.chests?.find((c) => c.x === x && c.y === y) ?? null;

// Fire on the chest's tile destroys any scrolls inside.
function burnScrolls(ctx, chest) {
  const { state, catalog, text, log } = ctx;
  if (!state.env.get(key(chest.x, chest.y))?.burning) return;
  const before = chest.contents.length;
  chest.contents = chest.contents.filter((c) => !c.itemId || catalog.get(c.itemId)?.look !== 'scroll');
  if (chest.contents.length < before && state.visible?.has(key(chest.x, chest.y))) log(text.log.chestScrollsBurn);
}

function spill(ctx, chest, openCell) {
  const { state } = ctx;
  burnScrolls(ctx, chest);
  if (getCell(state.grid, chest.x, chest.y) === 'chest' && openCell) setCell(state.grid, chest.x, chest.y, openCell);
  for (const c of chest.contents) ctx.spawnLoot(chest.x, chest.y, c);
  state.chests = state.chests.filter((ch) => ch !== chest);
}

// The player moves into a chest. Returns null if there's no chest there, else whether a turn was used.
export function moveIntoChest(ctx, x, y) {
  const { state, text, log } = ctx;
  const chest = chestAt(state, x, y);
  if (!chest) return null;
  const trap = trapAt(state, x, y);
  if (trap?.known) return moveIntoKnownTrap(ctx, x, y); // disarm first
  if (trap) trigger(ctx, trap, state.player);
  const empty = !chest.contents.length;
  spill(ctx, chest, 'chest-open');
  if (!state.dead) log(empty ? text.log.chestEmpty : text.log.chestOpen);
  ctx.award?.('chest', `${x},${y}`);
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
