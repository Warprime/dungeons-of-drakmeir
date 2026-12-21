// Keys (Eric): a locked chest (treasure.json chest type lock) opens with its key. Each floor's keys
// are carried by a Unique or Champion on that floor; with none, one monster is made a Champion to
// carry it. On the first floor (and when no monster can carry it) the key is in another chest
// instead, or lying somewhere on the floor. A carrier drops its key when it dies, however it dies
// (creatures.js removeDead queues it in state.keyDrops). Settings: treasure.json keys, keyCarriers.

import { chestType } from './treasure.js?v=0.19.75';
import { promote } from './promotion.js?v=0.19.75';
import { getCell, key } from './grid.js?v=0.19.75';
import { monsterAt } from './creatures.js?v=0.19.75';

// After the floor's monsters are promoted. ctx: { state, data, promoCtx, monsterDef }; rng: the floor's own.
export function placeKeys(ctx, rng, floor) {
  const { state, data } = ctx;
  const rules = data.treasure.keyCarriers;
  for (const chest of state.chests ?? []) {
    const lock = chestType(data, chest.type)?.lock;
    if (!lock || lock.carriedBy === 'boss') continue; // the Gold Key: the boss carries it
    const carrier = floor >= (rules.fromFloor ?? 2) ? pickCarrier(ctx, rng, rules, floor) : null;
    if (carrier) { carrier.keyItem = lock.key; continue; }
    hideKey(state, data, rng, chest, lock.key);
  }
  // The boss carries the key to its own chest (the Dragon Chest's Gold Key).
  const boss = state.monsters.find((m) => m.boss);
  const bossChest = (state.chests ?? []).find((c) => chestType(data, c.type)?.lock?.carriedBy === 'boss');
  if (boss && bossChest) boss.keyItem = chestType(data, bossChest.type).lock.key;
}

// A Unique or Champion without a key; else a monster made a Champion for it.
function pickCarrier(ctx, rng, rules, floor) {
  const { state, data, promoCtx, monsterDef } = ctx;
  const free = (m) => m.hp > 0 && !m.boss && !m.disguised && !m.keyItem && !m.risen;
  const promoted = state.monsters.filter((m) => free(m) && rules.tiers.includes(m.promo?.tier));
  if (promoted.length) return rng.pick(promoted);
  const exclude = data.dungeon.promotions?.exclude ?? [];
  const excludeSizes = data.dungeon.promotions?.excludeSizes ?? [];
  const plain = state.monsters.filter((m) => free(m) && !m.promo && !m.roleTrait && !m.depthMod
    && !exclude.includes(m.type) && !excludeSizes.includes(monsterDef(m).sizeClass));
  if (!plain.length) return null;
  const m = rng.pick(plain);
  promote(promoCtx, m, monsterDef(m), rules.promoteTo, rng, null, floor);
  return m;
}

// No carrier: the key is in another chest (not a locked one), else on a free floor square.
function hideKey(state, data, rng, locked, keyId) {
  const others = (state.chests ?? []).filter((c) => c !== locked && !chestType(data, c.type)?.lock);
  if (others.length) { rng.pick(others).contents.push({ itemId: keyId }); return; }
  const spots = [];
  for (let y = 1; y < state.grid.height - 1; y++) {
    for (let x = 1; x < state.grid.width - 1; x++) {
      if (getCell(state.grid, x, y) !== 'floor' || (x === state.player.x && y === state.player.y)) continue;
      if (state.items.some((i) => i.x === x && i.y === y) || monsterAt(state, x, y)) continue;
      spots.push([x, y]);
    }
  }
  if (spots.length) { const [x, y] = rng.pick(spots); (state.keyDrops ??= []).push({ x, y, id: keyId, quiet: true }); }
}

// Keys dropped this turn (carriers that died) go on the floor. spawnKey(x, y, id) adds the item.
export function dropKeys(state, spawnKey, log, text, nameOf) {
  for (const d of state.keyDrops ?? []) {
    spawnKey(d.x, d.y, d.id);
    if (!d.quiet && state.visible?.has(key(d.x, d.y))) log(text.log.keyDropped, { monster: d.monster, key: nameOf(d.id) });
  }
  state.keyDrops = [];
}
