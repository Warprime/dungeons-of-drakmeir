// Generated names for promoted monsters (champions, uniques, bosses).
// 'race' styles are a port of Eric's Impossible Codex fantasy name generator
// (src/tools/fantasy-name-generator/generators/procedural.ts), with every roll going
// through the game's seeded RNG so a daily seed gives everyone the same names.
// 'words' styles join word lists from names.json (beasts, vermin, insects, horrors).

import { format } from '../util/format.js?v=0.20.38';

const VOWELS = 'aeiouAEIOU';
const weightOf = (list) => list.map((e) => ({ ...e, weight: e.weight ?? 1 }));

// --- Impossible Codex procedural pools -------------------------------------------------

function hasParts(parts) {
  switch (parts?.pattern) {
    case 'prefix-suffix': return parts.prefixes.length > 0 && parts.suffixes.length > 0;
    case 'single-syllable-swap': return parts.swap_consonants.length > 0;
    case 'concat-three': return parts.start.length > 0 && parts.middle.length > 0 && parts.end.length > 0;
    case 'subpattern-mix': return parts.subpatterns.length > 0;
    default: return false;
  }
}

// Swap the first letter of a single-start seed name (Vrak -> Brak). Cluster starts are skipped.
function swapFirstLetter(rng, seeds, consonants) {
  const swappable = seeds.filter((n) => n.length >= 2 && VOWELS.includes(n.charAt(1)));
  if (!swappable.length) return seeds.length ? rng.pick(seeds) : '';
  const seed = rng.pick(swappable);
  const options = consonants.filter((c) => c.toUpperCase() !== seed.charAt(0).toUpperCase());
  return options.length ? rng.pick(options) + seed.slice(1) : seed;
}

function applyParts(rng, parts, seeds) {
  switch (parts.pattern) {
    case 'prefix-suffix': return rng.pick(parts.prefixes) + rng.pick(parts.suffixes);
    case 'single-syllable-swap': return swapFirstLetter(rng, seeds, parts.swap_consonants);
    case 'concat-three': return rng.pick(parts.start) + rng.pick(parts.middle) + rng.pick(parts.end);
    case 'subpattern-mix': return fromPool(rng, rng.weighted(weightOf(parts.subpatterns)).pool);
    default: return seeds.length ? rng.pick(seeds) : '';
  }
}

export function fromPool(rng, pool) {
  if (!pool) return '';
  if (Array.isArray(pool)) return pool.length ? rng.pick(pool) : '';
  const seeds = pool.seed_values ?? [];
  const procedural = hasParts(pool.parts);
  if (!seeds.length && !procedural) return '';
  if (seeds.length && (!procedural || rng.chance(pool.seed_probability ?? 0.3))) return rng.pick(seeds);
  return applyParts(rng, pool.parts, seeds);
}

function raceName(rng, race) {
  const genders = Object.keys(race.given ?? {});
  if (!genders.length) return '';
  const given = fromPool(rng, race.given[rng.pick(genders)]);
  const types = Object.keys(race.epithets ?? {});
  if (!types.length || !rng.chance(race.epithetChance ?? 1)) return given;
  const epithet = fromPool(rng, race.epithets[rng.pick(types)]);
  return format(race.format ?? '{given} {epithet}', { given, epithet }).replace(/\s{2,}/g, ' ').trim();
}

// Prefix + suffix can stack letters (Brogg + ga = Broggga): never more than two in a row.
function tidy(name) {
  return name.replace(/(.)\1{2,}/g, '$1$1');
}

// --- Word-list styles ------------------------------------------------------------------

function wordsName(rng, style, extra) {
  const { format: pattern } = rng.weighted(weightOf(style.formats));
  return pattern.replace(/\{(\w+)\}/g, (_, list) => rng.pick([...(style[list] ?? []), ...(extra?.[list] ?? [])]));
}

// --- Public ----------------------------------------------------------------------------

export function styleFor(names, def) {
  return names.byMonster?.[def.id] ?? names.byFaction?.[def.faction] ?? null;
}

// A personal name for this monster, or null when no style covers it.
export function generateName(rng, names, def) {
  const style = styleFor(names, def);
  if (names.races?.[style]) return tidy(raceName(rng, names.races[style])) || null;
  if (names.words?.[style]) return wordsName(rng, names.words[style], names.monsterWords?.[def.id]) || null;
  return null;
}

export function titleFor(names, def) {
  const t = names.titles ?? {};
  if (t.nameOnly?.[def.id]) return ''; // goes by its name alone (the Hungering Dark: 'The Endless Abyss')
  return format(def.title ?? t.byMonster?.[def.id] ?? t.byFaction?.[def.faction] ?? t.default ?? '{monster}', { monster: def.name });
}
