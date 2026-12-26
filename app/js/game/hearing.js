// Hearing: you hear creatures moving where you can't see them. Each one that stepped this turn,
// out of sight but within earshot (by its size: config.hearing.range), leaves a mark where it
// went: footsteps, or ripples for creatures with no feet (flyers, monsters.json "tracks":
// "ripple") and for anything moving through water. Sleepers don't move; "silent" monsters
// (monsters.json) make no sound. The renderer draws the marks and fades them out.

import { key, chebyshev, getCell } from './grid.js?v=0.20.13';

// before: Map(monster -> 'x,y') from the start of the turn. Returns [{ x, y, fromX, fromY, size, kind }].
export function heardSteps(state, data, before, monsterDef) {
  const ranges = data.config.hearing?.range ?? {};
  const { player } = state;
  const out = [];
  for (const m of state.monsters) {
    const was = before.get(m);
    if (!was || was === key(m.x, m.y) || m.hp <= 0 || m.asleep || m.disguised) continue;
    const def = monsterDef(m);
    if (def.silent) continue;
    const size = m.size ?? 1;
    let seen = false;
    for (let oy = 0; oy < size && !seen; oy++) for (let ox = 0; ox < size; ox++) if (state.visible?.has(key(m.x + ox, m.y + oy))) { seen = true; break; }
    if (seen) continue;
    if (chebyshev(m.x, m.y, player.x, player.y) > (ranges[def.sizeClass] ?? 0)) continue;
    const [fromX, fromY] = was.split(',').map(Number);
    let wet = false; // any of its squares (a 2×2 creature has four)
    for (let oy = 0; oy < size; oy++) for (let ox = 0; ox < size; ox++) if ((state.terrain[getCell(state.grid, m.x + ox, m.y + oy)]?.waterDepth ?? 0) > 0) wet = true;
    const kind = wet || def.tracks === 'ripple' || (def.movement?.includes('fly') && !def.movement.includes('walk')) ? 'ripple' : 'feet';
    out.push({ x: m.x, y: m.y, fromX, fromY, size, kind });
  }
  return out;
}
