// Camp clutter (crates, barrels, junk, a cage): terrain props scattered around a home or a court.
// Settings: { count: [min, max], types: [{ id, weight }] } (homes.json, bosses.json lair.court).
// A prop that blocks movement is only kept if every square that could be reached from `origin`
// before still can, so clutter never cuts off a passage or part of the floor.

import { getCell, setCell, key, floodDistances } from './grid.js?v=0.19.72';

// tiles: [[x, y], ...] candidate squares (plain floor). Returns the squares used.
export function placeProps(data, rng, grid, props, tiles, origin) {
  const used = [];
  if (!props?.types?.length || !tiles.length) return used;
  const types = props.types.filter((t) => data.terrain[t.id]);
  if (!types.length) return used;
  const walkable = (x, y) => { const c = getCell(grid, x, y); return c !== null && !data.terrain[c].blocksMove; };
  const left = [...tiles];
  for (let n = rng.range(props.count); n > 0 && left.length; n--) {
    const [x, y] = left.splice(rng.int(0, left.length - 1), 1)[0];
    const id = rng.weighted(types).id;
    if (data.terrain[id].blocksMove && origin) {
      const before = floodDistances(grid, origin[0], origin[1], walkable);
      const was = getCell(grid, x, y);
      setCell(grid, x, y, id);
      const after = floodDistances(grid, origin[0], origin[1], walkable);
      const cutOff = [...before.keys()].some((k) => k !== key(x, y) && !after.has(k));
      if (cutOff) { setCell(grid, x, y, was); continue; }
    } else setCell(grid, x, y, id);
    used.push([x, y]);
  }
  return used;
}
