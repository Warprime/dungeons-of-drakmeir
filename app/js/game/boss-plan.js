// Which boss waits at the bottom of this run, and how it shapes the dungeon above it
// (Boss Plan, Eric 2026-12-13). The dungeon file's bossPools list bosses by the run's water
// style; bosses.json holds each boss's monster, lair, omens and 'shape' (roster and home
// weights, bodies, wandering monstrosities). One pick per seed, on its own RNG stream, so a
// daily seed gives everyone the same boss.

import { createRng, hashString } from '../core/rng.js?v=0.19.24';
import { waterStyle } from './water-plan.js?v=0.19.24';

// The boss id for a seed, or null when the dungeon has no pools (it keeps its own 'boss' block).
export function pickBoss(data, dungeon, seed) {
  if (!dungeon.bossPools?.length) return null;
  const style = waterStyle(dungeon.water, seed);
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

// The dungeon as this run plays it: the picked boss's setup in 'boss', and its shape applied.
// Everything else reads dungeon.boss / activeRoster / homes as before.
export function runDungeon(data, dungeon, seed) {
  const id = pickBoss(data, dungeon, seed);
  if (!id) return dungeon;
  const setup = data.bosses.bosses[id];
  const shape = setup.shape ?? {};
  const run = { ...dungeon, boss: { ...setup, id } };
  if (shape.rosterWeights || shape.rosterAdd) run.activeRoster = [...reweigh(dungeon.activeRoster, shape.rosterWeights), ...(shape.rosterAdd ?? [])];
  if (shape.homeWeights && dungeon.homes) run.homes = { ...dungeon.homes, types: reweigh(dungeon.homes.types, shape.homeWeights) };
  if (shape.homeMembersAdd) run.homeMembersAdd = shape.homeMembersAdd; // extra members for a home type (floor-homes.js)
  if (shape.corpsesPerFloor && dungeon.features?.corpses) {
    run.features = { ...dungeon.features, corpses: { ...dungeon.features.corpses, perFloor: shape.corpsesPerFloor } };
  }
  if (shape.wanderingChance !== undefined) run.wanderingChancePerFloor = shape.wanderingChance;
  if (shape.wanderingWeights) {
    run.wanderingMonstrosities = Object.entries(shape.wanderingWeights).filter(([, w]) => w > 0).flatMap(([m, w]) => Array(w).fill(m));
  }
  return run;
}
