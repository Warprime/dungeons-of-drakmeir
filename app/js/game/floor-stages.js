// Stages: a dungeon whose floors change with depth (the Deep, docs/deep-plan.md: mine tunnels, then
// mine broken into caverns, then caves). dungeon.stages is a list of { upTo, walls, ...overrides }:
// a floor belongs to the first stage whose upTo (share of the run, 0-1) is at least floor / total
// floors, so it works for every run length. The stage's other fields (generator, activeRoster,
// features, secretDoors ...) replace the dungeon's own for that floor; walls names the dungeon whose
// wall style the floor is drawn in (sprites.json dualWalls.byDungeon). Dungeons without stages are
// unchanged: every floor is the dungeon itself.

const NOT_OVERRIDES = new Set(['upTo', 'walls', 'name']);

export function stageOf(dungeon, floor, total) {
  const stages = dungeon?.stages;
  if (!Array.isArray(stages) || !stages.length) return null;
  const share = floor / Math.max(1, total);
  return stages.find((s) => share <= s.upTo + 1e-9) ?? stages[stages.length - 1];
}

// The dungeon as this floor sees it (a new object; the dungeon itself is never changed).
export function floorDungeon(dungeon, floor, total) {
  const stage = stageOf(dungeon, floor, total);
  if (!stage) return dungeon;
  const out = { ...dungeon };
  for (const [k, v] of Object.entries(stage)) if (!NOT_OVERRIDES.has(k) && !k.startsWith('_')) out[k] = v;
  return out;
}

// The wall style's dungeon for this floor (null: the dungeon's own).
export function floorWalls(dungeon, floor, total) {
  return stageOf(dungeon, floor, total)?.walls ?? null;
}
