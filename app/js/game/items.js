// Item catalog (built from the data files) and item instances.
// Catalog entry: { id, name, kind, slot, hands?, family?, def }
//   kind: 'weapon' | 'armor' | 'shield' | 'light' | 'consumable' | 'focus' (and more below)
// Instance: { uid, id, upgrade }

export function buildCatalog(data) {
  const catalog = new Map();
  const add = (def, kind, slot, extra = {}) => catalog.set(def.id, { id: def.id, name: def.name, kind, slot, def, ...extra });

  for (const w of data.weapons.melee) add(w, 'weapon', 'hand', { hands: w.hands, family: w.family });
  for (const a of data.armor.body) add(a, 'armor', 'body');
  for (const a of data.armor.helmet ?? []) add(a, 'armor', 'helmet');
  for (const a of data.armor.boots ?? []) add(a, 'armor', 'boots');
  add(data.armor.shield, 'shield', 'hand', { hands: 1 });
  for (const l of data.lightSources) if (l.slot === 'hand') add(l, 'light', 'hand', { hands: 1 });
  for (const c of data.consumables) add(c, 'consumable', null, { look: c.read ? 'scroll' : c.look ?? 'consumable' });
  for (const r of data.weapons.ranged) add(r, 'ranged', 'hand', { hands: r.hands });
  for (const m of data.magic.items) add(m, 'wand', 'hand', { look: 'wand', hands: m.hands ?? 1 }); // held: recharges and glows (magic.js)
  for (const r of data.jewelry?.rings ?? []) add(r, 'ring', 'ring', { look: 'ring' });
  for (const a of data.jewelry?.amulets ?? []) add(a, 'amulet', 'amulet', { look: 'amulet' });
  for (const f of data.foci?.items ?? []) add(f, 'focus', 'hand', { hands: 1 }); // off hand only (foci.json)
  for (const k of data.treasure?.keys ?? []) add(k, 'key', null, { look: k.id }); // keys to locked chests (treasure.json)
  // Books (books.js): one for each perk a book can teach, named after it ("Book of Cleave").
  const books = data.progression?.perks.books;
  for (const id of books ? Object.keys(data.progression.perks.list).filter((p) => !(books.exclude ?? []).includes(p)) : []) {
    const perk = data.progression.perks.list[id];
    add({ id: `book-${id}`, name: books.name.replace('{perk}', perk.name), description: books.description.replace('{perk}', perk.name).replace('{description}', perk.description) }, 'book', null, { look: 'book', perk: id });
  }
  return catalog;
}

// Fresh instance with any per-item state (wand charges).
export function newItem(factory, catalog, id, upgrade = 0) {
  const item = factory.make(id, upgrade);
  const entry = catalog.get(id);
  if (entry?.kind === 'wand' && !entry.def.endless) { item.charges = entry.def.charges; item.recharge = 0; } // Magic Missile: no charges
  return item;
}

// Is this a potion, wand, ring or amulet whose identity the player hasn't learned yet?
export function isUnknown(state, catalog, item) {
  const entry = catalog.get(item.id);
  const identifiable = (entry.kind === 'consumable' && entry.look !== 'scroll' && !entry.def.alwaysIdentified)
    || entry.kind === 'wand' || entry.kind === 'ring' || entry.kind === 'amulet';
  return identifiable && !!state?.appearances?.has(item.id) && !state.identified.has(item.id);
}

export function createItemFactory() {
  let next = 1;
  return {
    make(id, upgrade = 0) { return { uid: `i${next++}`, id, upgrade }; },
    reset() { next = 1; },
  };
}

// What an Upgrade scroll can take: gear (+1 damage or armor) and wands and staffs (+1 to their most charges,
// and that charge at once; Eric 2026-12-25). Up to config.combat.upgradeCap either way.
const UPGRADE_KINDS = new Set(['weapon', 'armor', 'shield', 'ranged', 'wand']);
export function canUpgrade(catalog, item) {
  return UPGRADE_KINDS.has(catalog.get(item.id)?.kind);
}

// A wand's or staff's most charges: its own, + Attunement, + upgrades.
export function maxCharges(entry, item) {
  if (entry.def.endless) return 0; // the Wand of Magic Missile never runs out
  return entry.def.charges + (item.attuned ?? 0) + (item.upgrade ?? 0);
}

// Magical: wands, staffs, rings, amulets, and enchanted gear (shown blue, and glows on the floor).
const MAGIC_KINDS = new Set(['wand', 'ring', 'amulet']);
export function isMagical(catalog, item) {
  return MAGIC_KINDS.has(catalog.get(item.id)?.kind) || (item.upgrade ?? 0) > 0;
}

// Shown red (Eric): a curse you know of, or Arcane Knowledge sensed something wrong with it.
export function looksBad(item) {
  return item.sensed === 'harmful' || (!!item.curse && !item.curseHidden);
}

// Anything an Identify scroll can teach you: unknown potions, wands and jewelry, gear with a
// hidden enchantment, or jewelry whose curse you haven't seen yet.
export function needsIdentify(state, catalog, item) {
  return isUnknown(state, catalog, item) || !!item.hidden || !!item.curseHidden;
}

// Display name: "Mace +1", "Wand of Fire (2/3)", or "Amber Potion" while unidentified.
export function itemName(catalog, item, state = null) {
  const entry = catalog.get(item.id);
  const tag = item.sensed && state?.sensedTags && needsIdentify(state, catalog, item) ? ` (${state.sensedTags[item.sensed]})` : '';
  if (isUnknown(state, catalog, item)) return state.appearances.get(item.id).label + tag;
  let name = item.upgrade && !item.hidden ? `${entry.name} +${item.upgrade}` : entry.name;
  if (entry.kind === 'wand' && !entry.def.endless) name += ` (${item.charges}/${maxCharges(entry, item)})`; // + Attunement, upgrades
  if (item.curse && !item.curseHidden && state?.curseNames) name += ` (${state.curseNames.get(item.curse)})`;
  name += tag;
  return name;
}

// Which visuals.items look to use for an item.
export function itemLookKey(catalog, item) {
  return catalog.get(item.id).kind;
}
