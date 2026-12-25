// The run's water, planned from the seed alone before any floor is built, so every floor can be
// rebuilt on its own (save codes) and still agree with the floors above and below it:
// a sinkhole on floor N is a waterfall on floor N+1, at the same spot.
// Each run rolls a water style (dungeon.water.styles): dry, pools only, small streams, or flooded.
// Settings: dungeon.water (docs/balance.md §15). Floors use it in floor-water.js.

import { createRng, hashString } from '../core/rng.js?v=0.19.99';

// The water settings for one style: the style's own values replace the shared ones.
export function styleConfig(water, styleId) {
  const style = water?.styles?.find((s) => s.id === styleId);
  return style ? { ...water, ...style } : water;
}

// Returns one entry per floor (index 0 = floor 1), or nulls if the dungeon has no water settings:
// { style, pools, flow, waterfalls: [[x,y]], sinks: [[x,y]], edgeRiver, floodPct }
// pools: the old round pools may appear. flow: rivers/lakes/waterfalls are built (floor-water.js).
// The run's water style id (null if the dungeon has no water settings). The story uses it too.
export function waterStyle(water, seed) {
  if (!water?.styles) return null;
  return createRng(hashString(`${seed}:water`)).weighted(water.styles).id;
}

export function planWater(water, seed, totalFloors, width, height) {
  if (!water) return Array(totalFloors).fill(null);
  const rng = createRng(hashString(`${seed}:water`));
  const style = rng.weighted(water.styles); // same first roll as waterStyle()
  const w = styleConfig(water, style.id);
  // Flowing water stops at lastFloor, and (notBottom) never reaches the last floor of the run.
  let lastFlow = style.flow ? totalFloors : 0;
  if (style.flow && w.lastFloor) lastFlow = Math.min(lastFlow, w.lastFloor);
  if (style.flow && w.notBottom) lastFlow = Math.min(lastFlow, totalFloors - 1);
  const floors = [];
  let above = [];
  const m = w.sinkMargin;
  const pctFor = (n) => w.floodPercent[Math.min(n - 1, w.floodPercent.length - 1)];
  for (let n = 1; n <= totalFloors; n++) {
    const base = { style: style.id, pools: !!style.pools, flow: n <= lastFlow, waterfalls: [], sinks: [], edgeRiver: false, floodPct: 0 };
    if (!base.flow) { floors.push(base); above = []; continue; }
    const f = { ...base, waterfalls: above, floodPct: Math.min(rng.range(pctFor(n)), w.maxFloodPercent) };
    if (n === 1) {
      // The top floor has a single source: a river or a lake.
      if (rng.weighted(w.firstFloorSource).value === 'river') f.edgeRiver = true;
      else f.floodPct = rng.range(w.firstFloorLake);
    } else {
      f.edgeRiver = rng.chance(w.riverChance);
    }
    // A floor drains into the one below when that one floods (its water has to come from
    // somewhere: a waterfall), and otherwise sometimes. With no river to feed the sinkhole,
    // a stream runs from this floor's lowest water down into it (floor-water.js).
    const nextFlows = n < lastFlow;
    const nextFloods = nextFlows && pctFor(n + 1)[1] > 0;
    const hasWater = f.edgeRiver || f.waterfalls.length || f.floodPct > 0;
    if (nextFlows && hasWater && (nextFloods || rng.chance(w.sinkChance))) {
      f.sinks = [[rng.int(m, width - 1 - m), rng.int(m, height - 1 - m)]];
    }
    floors.push(f);
    above = f.sinks;
  }
  return floors;
}
