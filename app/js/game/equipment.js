// Equipment slots, hand rules and the stats they produce.
// Slots: helmet, body, boots, amulet, ring1, ring2, rightHand (main), leftHand (off), light.
// Two-handed weapons sit in rightHand and leave leftHand empty and unusable.
// light: a torch or lantern has a slot of its own, never a hand (Eric 2026-12-31, "a magic third hand":
// you set it down to fight and pick it up after), so a shield, a second weapon or a bow keeps the light.

export const SLOTS = ['helmet', 'body', 'boots', 'amulet', 'ring1', 'ring2', 'rightHand', 'leftHand', 'light'];

export function emptyEquipment() {
  return Object.fromEntries(SLOTS.map((s) => [s, null]));
}

// Where an item can go. Returns a list of slot names (first = default).
export function slotsFor(catalog, config, item, player = null) {
  const entry = catalog.get(item.id);
  if (!entry) return [];
  if (entry.slot === 'body' || entry.slot === 'helmet' || entry.slot === 'boots' || entry.slot === 'amulet') return [entry.slot];
  if (entry.slot === 'ring') return [...player?.equip.ring1 && !player?.equip.ring2 ? ['ring2', 'ring1'] : ['ring1', 'ring2']];
  if (entry.kind === 'light') return ['light'];
  if (entry.kind === 'shield' || entry.kind === 'focus') return ['leftHand']; // a focus: off hand only (foci.json)
  if (entry.kind === 'ranged') return ['rightHand'];
  if (entry.kind === 'wand') return entry.hands === 2 ? ['rightHand'] : ['rightHand', 'leftHand']; // a staff takes both hands
  if (entry.kind === 'weapon') {
    if (entry.hands === 2) return ['rightHand'];
    return config.offHandAllowed.includes(item.id) ? ['rightHand', 'leftHand'] : ['rightHand'];
  }
  return [];
}

const isTwoHanded = (catalog, item) => !!item && catalog.get(item.id).hands === 2;

// Plans an equip: which equipped items get displaced into the pack.
// Returns { ok, displaced: [slot...], reason }.
export function planEquip(player, catalog, config, item, slot) {
  if (!slotsFor(catalog, config, item, player).includes(slot)) return { ok: false, reason: 'noOffhand' };
  const eq = player.equip;
  const displaced = [];
  if (eq[slot]) displaced.push(slot);
  if (slot === 'rightHand' && isTwoHanded(catalog, item) && eq.leftHand) displaced.push('leftHand');
  if (slot === 'leftHand' && isTwoHanded(catalog, eq.rightHand)) displaced.push('rightHand');
  // The equipped item leaves the pack, freeing one space.
  const free = config.backpackSize - player.pack.length + 1;
  if (displaced.length > free) return { ok: false, reason: 'full' };
  return { ok: true, displaced };
}

export function equip(player, catalog, config, uid, slot) {
  const item = player.pack.find((i) => i.uid === uid);
  if (!item) return { ok: false };
  const plan = planEquip(player, catalog, config, item, slot);
  if (!plan.ok) return plan;
  player.pack = player.pack.filter((i) => i !== item);
  for (const s of plan.displaced) {
    player.pack.push(player.equip[s]);
    player.equip[s] = null;
  }
  player.equip[slot] = item;
  return { ok: true, item };
}

export function unequip(player, config, slot) {
  const item = player.equip[slot];
  if (!item || player.pack.length >= config.backpackSize) return { ok: false };
  player.equip[slot] = null;
  player.pack.push(item);
  return { ok: true, item };
}

// Recomputes everything equipment affects. Writes player.stats and player.light.
export function deriveStats(player, catalog, data) {
  const { config } = data;
  const eq = player.equip;
  const entry = (item) => (item ? catalog.get(item.id) : null);

  const main = entry(eq.rightHand)?.kind === 'weapon' ? eq.rightHand : null;
  const off = entry(eq.leftHand)?.kind === 'weapon' ? eq.leftHand : null;
  // A staff is also a blunt weapon up close (Eric 2026-12-31; magic.json melee). Its upgrade is charges, not damage.
  const staff = !main && entry(eq.rightHand)?.kind === 'wand' ? entry(eq.rightHand).def.melee ?? null : null;
  const mainEntry = entry(main) ?? (staff ? { kind: 'weapon', family: staff.family, hands: 2, def: { damage: staff.damage, attackNoise: staff.attackNoise }, staff: true } : null);
  const damage = mainEntry ? [...mainEntry.def.damage] : [...config.player.unarmedDamage];
  const upgrade = main?.upgrade ?? 0;

  const families = [mainEntry?.family, entry(off)?.family].filter(Boolean);
  const weaponFamilies = data.weapons.families;
  const traits = new Set(families.map((f) => weaponFamilies[f].trait));

  let armor = 0;
  let noise = 0;
  for (const slot of ['helmet', 'body', 'boots', 'leftHand']) {
    const e = entry(eq[slot]);
    if (!e || (e.kind !== 'armor' && e.kind !== 'shield')) continue;
    armor += (e.def.armor ?? 0) + (eq[slot].upgrade ?? 0);
    noise += e.def.noise ?? 0;
  }

  const lightItem = entry(eq.light)?.kind === 'light' ? eq.light : null;
  player.light = lightItem ? entry(lightItem).def : null;
  const glow = player.light ? player.light.glow : 0;

  const rangedEntry = entry(eq.rightHand)?.kind === 'ranged' ? entry(eq.rightHand) : null;

  player.stats = {
    ranged: rangedEntry ? rangedEntry.def : null,
    rangedItem: rangedEntry ? eq.rightHand : null,
    main: mainEntry,
    mainFamily: mainEntry?.family ?? null,
    damage,
    upgrade,
    traits,
    armor,
    noise,
    glow,
    shield: entry(eq.leftHand)?.kind === 'shield',
    armorPieces: Object.values(eq).filter((it) => ['armor', 'shield'].includes(entry(it)?.kind)).length, // Armor Training
    // The off-hand weapon (Dual Wielding strikes with it): its own damage, enchantment and family.
    off: off ? { damage: [...entry(off).def.damage], upgrade: off.upgrade ?? 0, family: entry(off).family, attackNoise: entry(off).def.attackNoise ?? 0 } : null,
    // How far each swing is heard (weapons.json attackNoise); Silent takes some off (progression.js).
    attackNoise: mainEntry ? mainEntry.def.attackNoise ?? 0 : data.weapons.attackNoise?.unarmed ?? 0,
    knockbackDistance: mainEntry?.def.knockbackDistance ?? weaponFamilies.blunt?.knockback.distance ?? 1,
  };
  player.glow = glow;
  player.lightRadius = Math.min(config.light.maxRadius, glow);
}
