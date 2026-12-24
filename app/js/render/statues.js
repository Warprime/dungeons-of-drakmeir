// Statues (render/renderer.js draws them in their rows, with the creatures): the Basilisk's stone
// figures, the Gargoyle Guardian's gargoyles, and the Guardian itself while it pretends to be one.
// deps: state() (the game state), visuals, sprites, spritesOn(), drawLit, flipFor, heldCell(x, y)
// (a square the renderer is holding as it was: a statue the Basilisk is about to smash).

import { getCell, key } from '../game/grid.js?v=0.19.98';

export function createStatues({ state, visuals, sprites, spritesOn, drawLit, flipFor, heldCell }) {
  // Statues (the Basilisk's lair): in Sprites mode a hero or monster picture turned to stone
  // (visuals.json terrain.statue: figures, stone, stoneLift), standing in its square like a creature.
  // The squares are found once per floor; seen ones are lit, remembered ones dim.
  let statueSpots = { grid: null, list: [] };
  // Any terrain whose look has figures is a statue (statue; gargoyle-statue, the Gargoyle Guardian's lair).
  function statuesToDraw() {
    if (!spritesOn()) return [];
    if (statueSpots.grid !== state().grid) {
      const list = [];
      for (let y = 0; y < state().grid.height; y++) for (let x = 0; x < state().grid.width; x++) {
        const cell = getCell(state().grid, x, y);
        if (visuals.terrain[cell]?.figures) list.push({ statue: true, cell, x, y });
      }
      statueSpots = { grid: state().grid, list };
    }
    return statueSpots.list.filter((s) => (heldCell(s.x, s.y) ?? getCell(state().grid, s.x, s.y)) === s.cell // not one the Basilisk smashed
      && (state().visible.has(key(s.x, s.y)) || state().memory.has(key(s.x, s.y))));
  }
  // The Gargoyle Guardian, still pretending (monsters.json disguise 'statue'): drawn just like the
  // statues round it (its own picture in stone, turned by its square), remembered like them once seen.
  function drawDisguisedStatue(m) {
    const k = key(m.x, m.y);
    const seen = state().visible.has(k);
    if (!seen && !(m.disguiseSeen && state().memory.has(k))) return;
    const look = visuals.terrain[m.statueLook] ?? visuals.terrain.statue;
    const spriteId = sprites.lookFor(m.type, null);
    if (!spritesOn() || !sprites.actor(spriteId)) { drawLit({ ...look, remembered: !seen }, m.x, m.y); return; }
    drawLit({ ...look, stone: look.stone ?? '#c9c5b8', remembered: !seen }, m.x, m.y, undefined, m.x, m.y, spriteId, null, 1,
      flipFor(spriteId, sprites.flipAt(m.x, m.y) ? -1 : 1));
  }
  function drawStatue(s) {
    const look = visuals.terrain[s.cell];
    const spriteId = sprites.figureFor(look.figures, s.x, s.y);
    if (!spriteId) return;
    const seen = state().visible.has(key(s.x, s.y));
    drawLit({ ...look, stone: look.stone ?? '#c9c5b8', remembered: !seen }, s.x, s.y, undefined, s.x, s.y, spriteId, null, 1,
      flipFor(spriteId, sprites.flipAt(s.x, s.y) ? -1 : 1));
  }

  return { statuesToDraw, drawStatue, drawDisguisedStatue };
}
