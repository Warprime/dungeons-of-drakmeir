// The run's variant (dungeon.variants: the Keep is garrisoned or collapsed), from the seed alone, so
// every floor and the boss pick agree and a daily dungeon is the same for everyone. null when the
// dungeon has no variants.

import { createRng, hashString } from '../core/rng.js?v=0.20.13';

export function runVariant(dungeon, seed) {
  if (!dungeon?.variants?.length) return null;
  return createRng(hashString(`${seed}:variant`)).weighted(dungeon.variants).id;
}
