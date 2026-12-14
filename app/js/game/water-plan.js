// The run's water, planned from the seed alone before any floor is built, so every floor can be
// rebuilt on its own (save codes) and still agree with the floors above and below it:
// a sinkhole on floor N is a waterfall on floor N+1, at the same spot.
// Settings: dungeon.water (docs/balance.md §15). Floors use it in floor-water.js.

import { createRng, hashString } from '../core/rng.js?v=0.14.0';

// Returns one entry per floor (index 0 = floor 1), or nulls for a dry run:
// { waterfalls: [[x,y]], sinks: [[x,y]], edgeRiver, floodPct }
export function planWater(water, seed, totalFloors, width, height) {
  const dry = Array(totalFloors).fill(null);
  if (!water) return dry;
  const rng = createRng(hashString(`${seed}:water`));
  if (!rng.chance(water.wetChance)) return dry; // some runs are dry
  const floors = [];
  let above = [];
  const m = water.sinkMargin;
  const pctFor = (n) => water.floodPercent[Math.min(n - 1, water.floodPercent.length - 1)];
  for (let n = 1; n <= totalFloors; n++) {
    const f = { waterfalls: above, sinks: [], edgeRiver: false, floodPct: Math.min(rng.range(pctFor(n)), water.maxFloodPercent) };
    if (n === 1) {
      // The top floor has a single source: a river or a lake.
      if (rng.weighted(water.firstFloorSource).value === 'river') f.edgeRiver = true;
      else f.floodPct = rng.range(water.firstFloorLake);
    } else {
      f.edgeRiver = rng.chance(water.riverChance);
    }
    // A floor drains into the one below when that one floods (its water has to come from
    // somewhere: a waterfall), and otherwise sometimes. With no river to feed the sinkhole,
    // a stream runs from this floor's lowest water down into it (floor-water.js).
    const nextFloods = n < totalFloors && pctFor(n + 1)[1] > 0;
    const hasWater = f.edgeRiver || f.waterfalls.length || f.floodPct > 0;
    if (n < totalFloors && hasWater && (nextFloods || rng.chance(water.sinkChance))) {
      f.sinks = [[rng.int(m, width - 1 - m), rng.int(m, height - 1 - m)]];
    }
    floors.push(f);
    above = f.sinks;
  }
  return floors;
}
