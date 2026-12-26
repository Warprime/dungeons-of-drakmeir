// Which boss waits at the bottom of this run, and how it shapes the dungeon above it
// (Boss Plan, Eric 2026-12-13). The dungeon file's bossPools list bosses by the run's water
// style (or its variant: run-variant.js); bosses.json holds each boss's monster, lair, omens and 'shape' (roster and home
// weights, bodies, wandering monstrosities). One pick per seed, on its own RNG stream, so a
// daily seed gives everyone the same boss.

import { createRng, hashString } from '../core/rng.js?v=0.20.20';
import { waterStyle } from './water-plan.js?v=0.20.20';
import { runVariant } from './run-variant.js?v=0.20.20';

// The boss id for a seed, or null when the dungeon has no pools (it keeps its own 'boss' block).
export function pickBoss(data, dungeon, seed) {
  if (!dungeon.bossPools?.length) return null;
  const style = runVariant(dungeon, seed) ?? waterStyle(dungeon.water, seed); // the Keep: garrisoned or collapsed
  const pool = dungeon.bossPools.find((p) => !p.styles || p.styles.includes(style)) ?? dungeon.bossPools[0];
  const choices = pool.bosses.filter((b) => b.weight > 0 && data.bosses?.bosses?.[b.id]);
  if (!choices.length) return null;
  return createRng(hashString(`${seed}:boss`)).weighted(choices).id;
}

// Replaces each listed entry's weight; weight 0 drops it. Entries not listed are left alone.
function reweigh(list, weights) {
  if (!weights) return list;
  return list
    .map((e) => (e.id in weights ? { ...e, weight: weights[e.id] } : e))
    .filter((e) => e.weight > 0);
}

// Sizes set in the Sprite Picker (sprites.json actorSpan, Eric 2026-12-20: a creature is 2×2 when
// he sets it so there): a monster's own look gives every one of its kind that size (monsters.json
// size). Boss looks ('troll.boss') are read in runDungeon. Safe to run more than once.
export function applySpans(data) {
  for (const def of data.monsters) {
    const span = data.sprites?.actorSpan?.[def.id];
    if (span) def.size = [span, span];
  }
}

// The dungeon as this run plays it: its variant's setup (dungeon.variantSetup: the Keep's garrisoned
// or collapsed monsters and camps), the picked boss's setup in 'boss', its shape applied, then the
// holders (dungeon.holders: the boss's people hold a garrisoned keep). Everything else reads
// dungeon.boss / activeRoster / homes as before.
export function runDungeon(data, base, seed) {
  const variant = runVariant(base, seed);
  const dungeon = variant && base.variantSetup?.[variant] ? { ...base, ...base.variantSetup[variant], variant } : base;
  const id = pickBoss(data, dungeon, seed);
  if (!id) return dungeon;
  const setup = { ...data.bosses.bosses[id] };
  // Its size (squares across): the Sprite Picker's 2×2 setting for its boss look, else its monster's
  // look (sprites.json actorSpan), else bosses.json size.
  const span = data.sprites?.actorSpan?.[`${setup.monster}.boss`] ?? data.sprites?.actorSpan?.[setup.monster];
  if (span) setup.size = [span, span];
  const shape = setup.shape ?? {};
  const run = { ...dungeon, boss: { ...setup, id } };
  if (shape.rosterWeights || shape.rosterAdd) run.activeRoster = [...reweigh(dungeon.activeRoster, shape.rosterWeights), ...(shape.rosterAdd ?? [])];
  if (shape.homeWeights && dungeon.homes) run.homes = { ...dungeon.homes, types: reweigh(dungeon.homes.types, shape.homeWeights) };
  if (shape.homeMembersAdd) run.homeMembersAdd = shape.homeMembersAdd; // extra members for a home type (floor-homes.js)
  if (shape.corpsesPerFloor && dungeon.features?.corpses) {
    run.features = { ...dungeon.features, corpses: { ...dungeon.features.corpses, perFloor: shape.corpsesPerFloor } };
  }
  if (shape.wanderingChance !== undefined) run.wanderingChancePerFloor = shape.wanderingChance;
  // Holders: the boss's people get multiplier x their weight, and their camp too; the rest raid.
  const holder = dungeon.holders?.byBoss?.[id];
  const group = holder && dungeon.holders.groups?.[holder];
  if (group) {
    const k = dungeon.holders.multiplier;
    run.activeRoster = run.activeRoster.map((e) => (group.monsters.includes(e.id) ? { ...e, weight: e.weight * k } : e));
    if (group.home && run.homes) run.homes = { ...run.homes, types: run.homes.types.map((t) => (t.id === group.home ? { ...t, weight: t.weight * k } : t)) };
    run.holder = holder;
    run.holderBanner = dungeon.holders.bannerByBoss?.[id] ?? group.banner ?? null; // hung in the keep (floor-keep.js)
  }
  if (shape.wanderingWeights) {
    run.wanderingMonstrosities = Object.entries(shape.wanderingWeights).filter(([, w]) => w > 0).flatMap(([m, w]) => Array(w).fill(m));
  }
  return run;
}
