// Rings and amulets (data/jewelry.json): what the ones you wear add up to, what happens when you
// put one on, and their per-turn effects (Regeneration, Vigilance). Effects use the same words as
// perks, so progression.js adds them in alongside perk ranks.

import { chebyshev } from './grid.js?v=0.15.0';
import { itemName } from './items.js?v=0.15.0';

export const JEWELRY_SLOTS = ['amulet', 'ring1', 'ring2'];
const isJewelry = (catalog, item) => ['ring', 'amulet'].includes(catalog.get(item?.id)?.kind);

// Totals of everything worn: { effects: { key: sum }, cancelled: [ids] }. Two of the same item
// cancel each other out (curses and all): "the duplicated magic cancels each other out" (Eric).
export function jewelryEffects(player, catalog, data) {
  const worn = JEWELRY_SLOTS.map((s) => player.equip[s]).filter(Boolean);
  const count = {};
  for (const it of worn) count[it.id] = (count[it.id] ?? 0) + 1;
  const curses = new Map((data.jewelry?.curses.list ?? []).map((c) => [c.id, c]));
  const effects = {};
  const add = (fx) => { for (const [k, v] of Object.entries(fx ?? {})) effects[k] = (effects[k] ?? 0) + v; };
  for (const it of worn) {
    if (count[it.id] > 1) continue;
    add(catalog.get(it.id).def.effects);
    if (it.curse) add(curses.get(it.curse)?.effects);
  }
  return { effects, cancelled: Object.keys(count).filter((id) => count[id] > 1) };
}

// Putting one on tells you what it is, and any curse.
export function onPutOn(ctx, item) {
  const { state, catalog, data, log, text } = ctx;
  if (!isJewelry(catalog, item)) return;
  const wasUnknown = !state.identified.has(item.id);
  state.identified.add(item.id);
  const curseSeen = !!item.curseHidden;
  item.curseHidden = false;
  if (wasUnknown) log(text.log.jewelryRevealed, { item: catalog.get(item.id).name, description: catalog.get(item.id).def.description });
  if (curseSeen) log(text.log.jewelryCursed, { curse: state.curseNames.get(item.curse), description: state.curseText.get(item.curse) });
  if (jewelryEffects(state.player, catalog, data).cancelled.includes(item.id)) log(text.log.jewelryCancel);
}

// Once per player turn: Regeneration heals, Vigilance finds traps.
export function jewelryTurn(ctx) {
  const { state, log, text } = ctx;
  const p = state.player;
  const fx = p.gear ?? {};
  const turn = state.run.turn;
  if (fx.regen > 0 && p.hp < p.maxHp && turn % fx.regen === 0 && turn - (p.hurtTurn ?? -99) > 1) {
    p.hp += 1;
  }
  if (fx.trapSense > 0) {
    let found = false;
    for (const t of state.traps) {
      if (!t.known && chebyshev(t.x, t.y, p.x, p.y) <= fx.trapSense) { t.known = true; found = true; }
    }
    if (found) log(text.log.trapSensed);
  }
}

export { isJewelry, itemName };
