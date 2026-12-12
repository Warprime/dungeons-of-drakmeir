// Item catalog (built from the data files) and item instances.
// Catalog entry: { id, name, kind, slot, hands?, family?, def }
//   kind: 'weapon' | 'armor' | 'shield' | 'light' | 'consumable'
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
  for (const c of data.consumables) add(c, 'consumable', null, { look: c.read ? 'scroll' : 'consumable' });
  return catalog;
}

export function createItemFactory() {
  let next = 1;
  return {
    make(id, upgrade = 0) { return { uid: `i${next++}`, id, upgrade }; },
    reset() { next = 1; },
  };
}

// Display name including upgrade, e.g. "Mace +1".
export function itemName(catalog, item) {
  const entry = catalog.get(item.id);
  return item.upgrade ? `${entry.name} +${item.upgrade}` : entry.name;
}

// Which visuals.items look to use for an item.
export function itemLookKey(catalog, item) {
  return catalog.get(item.id).kind;
}
