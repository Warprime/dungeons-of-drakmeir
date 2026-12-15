// Promoted monsters: any monster can become a champion, unique or boss (promotions.json).
// A promoted monster gets its own copy of its stats in m.def (game.js monsterDef() returns it),
// so every log line, attack and behaviour check picks up the boosted stats and the new name.
// All rolls use the seeded promotion stream: same seed, same champions, same boss name.

import { generateName, titleFor } from './names.js?v=0.18.21';
import { format, markProper } from '../util/format.js?v=0.18.21';

const scale = (n, mult) => Math.max(1, Math.round(n * mult));

// Followers a Packmaster can lead: its own faction, its size or smaller.
function packOf(ctx, def) {
  const order = Object.keys(ctx.factions.sizeClasses ?? {});
  const rank = (d) => order.indexOf(d.sizeClass);
  return ctx.monsters.filter((d) => d.faction === def.faction && rank(d) <= rank(def)).map((d) => d.id);
}

function traitFits(ctx, def, trait, tierId) {
  if (trait.factions && !trait.factions.includes(def.faction)) return false;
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

function rollTraits(ctx, rng, def, tier, tierId) {
  const count = tier.traits ?? 0;
  const pool = Object.entries(ctx.promotions.traits)
    .filter(([id, t]) => !id.startsWith('_') && !t.roleOnly && !(tier.excludeTraits ?? []).includes(id) && traitFits(ctx, def, t, tierId));
  const chosen = [];
  while (chosen.length < count && pool.length) chosen.push(pickVariant(rng, pool.splice(Math.floor(rng.next() * pool.length), 1)[0]));
  return chosen;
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
  }
  d.hp = scale(base.hp, product('hpMult'));
  const dm = product('damageMult');
  d.damage = base.damage.map((n) => scale(n, dm) + sum('damageBonus'));
  d.armor = (base.armor ?? 0) + sum('armorBonus');
  if (sum('sightBonus')) d.senses = { ...d.senses, sight: (d.senses?.sight ?? ctx.factions.ranges.sight) + sum('sightBonus') };
  if (d.regeneration && tier.regenMult) d.regeneration = { ...d.regeneration, perTurn: scale(d.regeneration.perTurn, tier.regenMult) };
  return d;
}

// ctx: { monsters, names, promotions, factions }
// fixedTrait: a role's trait (camp Shaman) instead of rolled ones.
export function promote(ctx, m, base, tierId, rng, fixedTrait = null) {
  const tier = ctx.promotions.tiers[tierId];
  if (!tier) return;
  const fixed = fixedTrait && ctx.promotions.traits[fixedTrait];
  const traits = fixed ? [pickVariant(rng, [fixedTrait, fixed])] : rollTraits(ctx, rng, base, tier, tierId);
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
  if (d.moveEvery !== undefined) m.moveEvery = d.moveEvery; // Spider Mimic: no longer slow
}

// Promotes this floor's boss and rolls champions and uniques (dungeon file 'promotions').
export function promoteFloor(ctx, dungeon, monsters, rng, floor) {
  const defOf = (m) => ctx.monsters.find((d) => d.id === m.type);
  // Bosses with boss-only stats (bosses.json bossBase) promote from those; lore.js does the same.
  for (const m of monsters) if (m.boss) promote(ctx, m, m.bossBase ? { ...defOf(m), ...m.bossBase } : defOf(m), m.promoteTo ?? 'boss', rng, m.bossTrait ?? null);
  for (const m of monsters) if (m.roleTrait) promote(ctx, m, defOf(m), 'role', rng, m.roleTrait); // camp Shamans
  // Depth variants (monsters.json depthMods): deeper Mimics are Armored, Spider, Venomous or Hungry.
  for (const m of monsters) {
    const mods = defOf(m)?.depthMods;
    if (!mods || m.promo || floor < mods.fromFloor) continue;
    const mod = rng.weighted(mods.mods);
    promote(ctx, m, defOf(m), 'mod', rng, mod.trait);
    m.depthMod = true;
  }

  const rules = dungeon.promotions;
  if (!rules) return;
  const eligible = monsters.filter((m) => {
    const def = defOf(m);
    return !m.boss && !m.roleTrait && !m.depthMod && !(rules.exclude ?? []).includes(m.type) && !(rules.excludeSizes ?? []).includes(def.sizeClass);
  });
  const u = rules.unique;
  if (u && floor >= (u.minFloor ?? 1)) {
    for (let i = 0; i < (u.maxPerFloor ?? 1) && eligible.length; i++) {
      if (!rng.chance(u.chancePerFloor)) continue;
      const m = eligible.splice(Math.floor(rng.next() * eligible.length), 1)[0];
      promote(ctx, m, defOf(m), 'unique', rng);
    }
  }
  const c = rules.champion;
  if (c && floor >= (c.minFloor ?? 1)) {
    for (const m of eligible) if (rng.chance(c.chance)) promote(ctx, m, defOf(m), 'champion', rng);
  }
}

// Inspect line: "Vorrak Bone-Cracker, Troll Chieftain" / "Old Gnasher (Bear)" / "Brutal Goblin".
export function fullName(m, def) {
  if (!m.promo?.name) return def.name;
  return m.promo.title ? `${m.promo.name}, ${m.promo.title}` : `${m.promo.name} (${def.baseName})`;
}
