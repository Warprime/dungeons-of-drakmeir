// What every undead shares (Eric 2026-12-18), whether risen (undead.js, a Necromancer's) or
// promoted with the Undead trait (promotion.js), and later the undead family (skeletons, zombies):
// healing hurts it (consumables.js), no poison or coughing (gas.js), no bleeding (combat-traits.js
// isLiving), never flees (no morale or courage, no rout fear), never asleep (makeMonster), walks
// through deep water slowly like a wader (config.json undead.wadeMoveEvery), and when nothing has its
// attention it drifts toward darker squares (monster-ai.js), but never runs from light.
// No imports: floor-monsters.js and creatures.js both use it.

export const isUndead = (def) => !!def && (def.undead === true || def.family === 'undead');

// Turns a monster's own stats copy into an undead one (the risen, the Undead trait).
export function makeUndead(def) {
  def.undead = true;
  delete def.morale;
  delete def.courage;
  return def;
}
