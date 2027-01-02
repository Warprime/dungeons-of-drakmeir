// Promoted monsters: any monster can become a champion, unique or boss (promotions.json).
// A promoted monster gets its own copy of its stats in m.def (game.js monsterDef() returns it),
// so every log line, attack and behaviour check picks up the boosted stats and the new name.
// All rolls use the seeded promotion stream: same seed, same champions, same boss name.

import { generateName, titleFor } from './names.js?v=0.20.38';
import { format, markProper } from '../util/format.js?v=0.20.38';
import { isUndead } from './undead-profile.js?v=0.20.38';

const scale = (n, mult) => Math.max(1, Math.round(n * mult));

// Followers a Packmaster can lead: its own faction, its size or smaller.
function packOf(ctx, def) {
  const order = Object.keys(ctx.factions.sizeClasses ?? {});
  const rank = (d) => order.indexOf(d.sizeClass);
  return ctx.monsters.filter((d) => d.faction === def.faction && rank(d) <= rank(def)).map((d) => d.id);
}

// floor: a trait with minFloor is never given on a shallower floor (Draining: floor 4, Eric).
export const traitAllowedOn = (trait, floor) => !trait?.minFloor || floor >= trait.minFloor;

function traitFits(ctx, def, trait, tierId, floor) {
  if (!traitAllowedOn(trait, floor)) return false;
  if (trait.factions && !trait.factions.includes(def.faction)) return false;
  if (trait.materials && !trait.materials.includes(def.material)) return false;
  if ((trait.notMonsters ?? []).includes(def.id)) return false;
  if (trait.tiers && !trait.tiers.includes(tierId)) return false;
  if ((trait.requires ?? []).some((f) => def[f] == null)) return false;
  if ((trait.excludesIf ?? []).some((f) => def[f] != null)) return false;
  if (trait.leader && packOf(ctx, def).length === 0) return false;
  return true;
}

// A trait with variants (Spellcaster: fire, storm, frost) becomes the one variant this monster rolled.
function pickVariant(rng, [id, t]) {
  if (!t.variants) return [id, t];
  const v = t.variants[Math.floor(rng.next() * t.variants.length)];
  return [id, { ...t, ...v, set: { ...(t.set ?? {}), ...(v.set ?? {}) }, variant: v.id }];
}

function rollTraits(ctx, rng, def, tier, tierId, floor) {
  const count = tier.traits ?? 0;
  const pool = Object.entries(ctx.promotions.traits)
    .filter(([id, t]) => !id.startsWith('_') && !t.roleOnly && !(tier.excludeTraits ?? []).includes(id) && traitFits(ctx, def, t, tierId, floor));
  const chosen = [];
  while (chosen.length < count && pool.length) {
    const pick = pickVariant(rng, pool.splice(Math.floor(rng.next() * pool.length), 1)[0]);
    chosen.push(pick);
    // Traits that clash (conflictsWith: Regenerating and Draining) leave the pool once one is in.
    for (let i = pool.length - 1; i >= 0; i--) if (clashes(pool[i], [pick])) pool.splice(i, 1);
  }
  return addPowers(ctx, rng, def, tierId, chosen, floor);
}

// A trait with powers (Undead) brings one of them, picked at random among those that fit and
// don't clash with a trait it already has (Regenerating and Draining; Shambling and Swift).
function addPowers(ctx, rng, def, tierId, chosen, floor) {
  for (const [, t] of [...chosen]) {
    if (!t.powers) continue;
    const have = new Set(chosen.map(([id]) => id));
    const fits = t.powers.map((id) => [id, ctx.promotions.traits[id]])
      .filter(([id, p]) => p && !have.has(id) && !clashes([id, p], chosen) && traitFits(ctx, def, { ...p, tiers: null }, tierId, floor));
    if (fits.length) chosen.push(pickVariant(rng, fits[Math.floor(rng.next() * fits.length)]));
  }
  return chosen;
}

// Does trait [id, t] clash with any of these (either side's conflictsWith)?
function clashes([id, t], chosen) {
  return chosen.some(([cid, c]) => (t.conflictsWith ?? []).includes(cid) || (c.conflictsWith ?? []).includes(id));
}

// Builds the promoted copy of the monster's data.
function derive(ctx, base, tier, traits) {
  const d = structuredClone(base);
  const mods = [tier, ...traits.map(([, t]) => t)];
  const product = (field) => mods.reduce((p, mod) => p * (mod[field] ?? 1), 1);
  const sum = (field) => mods.reduce((s, mod) => s + (mod[field] ?? 0), 0);
  for (const [, t] of traits) {
    for (const [field, value] of Object.entries(t.set ?? {})) {
      if (value === null) delete d[field];
      else d[field] = structuredClone(value);
    }
    if (t.leader) d.group = { role: 'leader', recruits: packOf(ctx, base), ...t.leader };
    // Venomous on a monster that already has venom: its own venom, stronger (a Venomous Giant Spider).
    if (t.venomMultIfVenomous && base.venom) d.venom = { ...base.venom, perTurn: base.venom.perTurn * t.venomMultIfVenomous };
  }
  d.hp = scale(base.hp, product('hpMult'));
  const dm = product('damageMult');
  d.damage = base.damage.map((n) => scale(n, dm) + sum('damageBonus'));
  d.armor = (base.armor ?? 0) + sum('armorBonus');
  if (sum('sightBonus')) d.senses = { ...d.senses, sight: (d.senses?.sight ?? ctx.factions.ranges.sight) + sum('sightBonus') };
  if (d.regeneration && tier.regenMult) d.regeneration = { ...d.regeneration, perTurn: scale(d.regeneration.perTurn, tier.regenMult) };
  return d;
}

// Depth bonus (promotions.json depth): deeper champions, uniques and bosses are stronger. It is added
// to the tier's health and damage multipliers (x1.8 -> x2.8 at +1.0), not multiplied on top of them, and
// it never adds traits, so it can't stack into something unbeatable.
export function depthBonus(promotions, tierId, floor) {
  const d = promotions.depth;
  if (!d || !(d.tiers ?? []).includes(tierId)) return 0;
  return Math.min(d.maxBonus ?? Infinity, Math.max(0, (floor ?? 1) - d.fromFloor) * d.perFloor);
}

// ctx: { monsters, names, promotions, factions }
// fixedTrait: a role's trait (camp Shaman) instead of rolled ones. floor: for the depth bonus.
export function promote(ctx, m, base, tierId, rng, fixedTrait = null, floor = 1) {
  const bonus = depthBonus(ctx.promotions, tierId, floor);
  const tierData = ctx.promotions.tiers[tierId];
  if (!tierData) return;
  const tier = bonus ? { ...tierData, hpMult: (tierData.hpMult ?? 1) + bonus, damageMult: (tierData.damageMult ?? 1) + bonus } : tierData;
  const fixed = fixedTrait && ctx.promotions.traits[fixedTrait];
  const traits = base.noTraits ? [] : fixed ? addPowers(ctx, rng, base, tierId, [pickVariant(rng, [fixedTrait, fixed])], floor) : rollTraits(ctx, rng, base, tier, tierId, floor);
  const d = derive(ctx, base, tier, traits);
  const personal = tier.named ? generateName(rng, ctx.names, base) : null;
  const title = tier.titled ? titleFor(ctx.names, base) : null;
  const adjective = traits[0]?.[1].adjective;
  const nameFormat = traits[0]?.[1].nameFormat ?? ctx.names.champion; // 'Goblin Firecaller' or 'Brutal Goblin'
  d.baseName = base.name;
  d.name = personal ?? (adjective ? format(nameFormat, { adjective, monster: base.name }) : base.name);
  if (personal) markProper(personal);
  Object.assign(m, {
    def: d, hp: d.hp, maxHp: d.hp, tier: tier.look ?? m.tier ?? null, group: d.group ?? null,
    promo: { tier: tierId, label: tier.label, name: personal, title, traits: traits.map(([id, t]) => (t.variant ? `${id}:${t.variant}` : id)) },
  });
  if (d.moveEvery !== undefined) m.moveEvery = d.moveEvery; // Spider Mimic: no longer slow; Shambling: slow
  if (isUndead(d)) { m.asleep = false; m.wades = true; } // the undead never sleep and walk through deep water
}

// Promotes this floor's boss and rolls champions and uniques (dungeon file 'promotions').
export function promoteFloor(ctx, dungeon, monsters, rng, floor) {
  const defOf = (m) => ctx.monsters.find((d) => d.id === m.type);
  // Bosses with boss-only stats (bosses.json bossBase) promote from those; lore.js does the same.
  for (const m of monsters) if (m.boss) promote(ctx, m, m.bossBase ? { ...defOf(m), ...m.bossBase } : defOf(m), m.promoteTo ?? 'boss', rng, m.bossTrait ?? null, floor);
  for (const m of monsters) if (m.roleTrait) promote(ctx, m, defOf(m), 'role', rng, m.roleTrait); // camp Shamans
  for (const m of monsters) if (m.championTrait) promote(ctx, m, defOf(m), 'champion', rng, m.championTrait, floor); // a court's champions (the Rat Lord's)
  // Depth variants (monsters.json depthMods): deeper Mimics are Armored, Spider, Venomous or Hungry;
  // with a chance, only some are (1 in 3 Alligators is Swift, Protected, Tough or Strong).
  for (const m of monsters) {
    const mods = defOf(m)?.depthMods;
    if (!mods || m.promo || floor < mods.fromFloor) continue;
    const chance = mods.chanceByFloor?.[floor] ?? mods.chance; // a floor of its own (floor 1's zombies)
    if (chance != null && !rng.chance(chance)) continue;
    const allowed = mods.mods.filter((x) => traitAllowedOn(ctx.promotions.traits[x.trait], floor)); // Hungry Mimics from floor 4
    if (!allowed.length) continue;
    const mod = rng.weighted(allowed);
    promote(ctx, m, defOf(m), 'mod', rng, mod.trait, floor);
    m.depthMod = true;
  }

  const rules = dungeon.promotions;
  if (!rules) return;
  const eligible = monsters.filter((m) => {
    const def = defOf(m);
    return !m.boss && !m.risen && !m.roleTrait && !m.championTrait && !m.noRandomPromo && !m.depthMod && !(rules.exclude ?? []).includes(m.type) && !(rules.excludeSizes ?? []).includes(def.sizeClass);
  });
  const u = rules.unique;
  if (u && floor >= (u.minFloor ?? 1)) {
    for (let i = 0; i < (u.maxPerFloor ?? 1) && eligible.length; i++) {
      if (!rng.chance(u.chancePerFloor)) continue;
      const m = eligible.splice(Math.floor(rng.next() * eligible.length), 1)[0];
      promote(ctx, m, defOf(m), 'unique', rng, null, floor);
    }
  }
  const c = rules.champion;
  if (c && floor >= (c.minFloor ?? 1)) {
    for (const m of eligible) if (rng.chance(c.chance)) promote(ctx, m, defOf(m), 'champion', rng, null, floor);
  }
}

// Inspect line: "Vorrak Bone-Cracker, Troll Chieftain" / "Old Gnasher (Bear)" / "Brutal Goblin".
export function fullName(m, def) {
  if (!m.promo?.name) return def.name;
  if (m.promo.title === '') return m.promo.name; // a boss that goes by its name alone (names.json titles.nameOnly)
  return m.promo.title ? `${m.promo.name}, ${m.promo.title}` : `${m.promo.name} (${def.baseName})`;
}
