// Who webs, nets and holding traps can keep (Eric 2026-12-29: a slime stuck in a web looked broken).
// monsters.json "webs": "pass" goes through and leaves the web (ghosts, the Wraith, slimes oozing over it);
// "burn" burns it away and isn't held (the Fire Drake). A creature 2 squares across tears straight through it
// (the web is gone). A large one (sizeClass) is held config.json holds.largeTurns, then tears free like
// anyone. Everyone else is held the full time. Damage from traps still lands on everyone (traps.js).

import { getCell, setCell } from './grid.js?v=0.20.37';
import { sizeOf, tilesOf } from './creatures.js?v=0.20.37';

const defOf = (state, m) => m.def ?? state.rules?.defs?.get(m.type);

// How long monster m is held by something that holds for `turns`: { turns, clears }. clears: what holds it
// (the web or net under it) is torn or burned away.
export function holdOn(state, m, turns) {
  const def = defOf(state, m);
  if (!turns) return { turns: 0, clears: false };
  if (def?.webs === 'pass') return { turns: 0, clears: false };
  if (def?.webs === 'burn' || sizeOf(m) > 1) return { turns: 0, clears: true };
  if (def?.sizeClass === 'large') return { turns: Math.min(turns, state.rules?.holds?.largeTurns ?? turns), clears: false };
  return { turns, clears: false };
}

// Clears every web or net under monster m (torn or burned through).
export function clearHolds(state, m) {
  for (const [x, y] of tilesOf(m)) {
    const t = state.terrain[getCell(state.grid, x, y)];
    if (t?.holdsTurns && t.tearsWhenFree) setCell(state.grid, x, y, t.burnsTo ?? 'floor');
  }
}
