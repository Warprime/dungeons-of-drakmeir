// Broken mine floors (dungeon generator type "broken"; the Deep, docs/deep-plan.md): the miners dug
// into the hollows under the world. A mine floor (floor-mine.js, the generator's mine fields) with
// natural cave pockets grown in the rock beside it, each joined to the tunnels by a rough passage.
// The pockets are cut from a cave map (the cave builder, generator.cave) inside a rough circle, so
// their walls are the caves' own ragged ones. generator.pockets: count [min, max], radius [min, max]
// in squares, core (share of the radius always open, so a pocket is never only specks), tries (spots
// looked at per pocket; the one with the most untouched rock wins).
// Deterministic: everything from the floor's rng.

import { getCell, setCell, key, floodDistances } from './grid.js?v=0.20.37';

const STRAIGHT = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// grid: the mine (changed in place). cave: a cave map the same size. Returns the pockets' squares.
export function breakIntoCaves(grid, cave, cfg, rng) {
  const { width: W, height: H } = grid;
  const rock = (x, y) => getCell(grid, x, y) === 'wall';
  const opened = [];
  const count = rng.range(cfg.count);
  for (let p = 0; p < count; p++) {
    const r = rng.range(cfg.radius);
    if (W < 2 * r + 4 || H < 2 * r + 4) continue;
    // The spot with the most rock round it: pockets go where the mine didn't.
    let best = null;
    for (let t = 0; t < (cfg.tries ?? 24); t++) {
      const cx = rng.int(r + 2, W - r - 3), cy = rng.int(r + 2, H - r - 3);
      let solid = 0;
      for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if (rock(x, y)) solid++;
      if (!best || solid > best.solid) best = { cx, cy, solid };
    }
    const { cx, cy } = best;
    const core = r * (cfg.core ?? 0.45);
    // Squared distances (whole numbers: the same in every browser, for replays).
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
      const d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
      if (d2 > r * r || !rock(x, y)) continue;
      if (d2 <= core * core || getCell(cave, x, y) === 'floor') { setCell(grid, x, y, 'floor'); opened.push([x, y]); }
    }
  }
  joinAreas(grid, rng);
  return opened;
}

// Every open area not joined to the biggest gets a rough passage to it, from its square nearest
// the biggest area; the passage wanders a little and is 1-2 wide.
function joinAreas(grid, rng) {
  const open = (x, y) => getCell(grid, x, y) === 'floor';
  const seen = new Set();
  const areas = [];
  for (let y = 0; y < grid.height; y++) for (let x = 0; x < grid.width; x++) {
    if (!open(x, y) || seen.has(key(x, y))) continue;
    const area = [...floodDistances(grid, x, y, open).keys()].map((k) => k.split(',').map(Number));
    for (const [ax, ay] of area) seen.add(key(ax, ay));
    areas.push(area);
  }
  if (areas.length < 2) return;
  areas.sort((a, b) => b.length - a.length);
  const main = areas[0];
  for (const area of areas.slice(1)) {
    if (area.length < 6) continue; // specks: left for keepLargestArea to fill in
    let pair = null;
    for (const [ax, ay] of area) for (const [mx, my] of main) {
      const d = Math.abs(ax - mx) + Math.abs(ay - my);
      if (!pair || d < pair.d) pair = { d, from: [ax, ay], to: [mx, my] };
    }
    dig(grid, rng, pair.from, pair.to);
    main.push(...area);
  }
}

function dig(grid, rng, [x, y], [tx, ty]) {
  const wide = rng.chance(0.5);
  const carve = (cx, cy) => {
    for (const [ox, oy] of wide ? [[0, 0], [1, 0], [0, 1]] : [[0, 0]]) {
      const px = cx + ox, py = cy + oy;
      if (px >= 1 && py >= 1 && px <= grid.width - 2 && py <= grid.height - 2 && getCell(grid, px, py) === 'wall') setCell(grid, px, py, 'floor');
    }
  };
  for (let guard = 0; guard < 400 && (x !== tx || y !== ty); guard++) {
    carve(x, y);
    const dx = Math.sign(tx - x), dy = Math.sign(ty - y);
    // Mostly straight for the target, now and then a step aside.
    let step = Math.abs(tx - x) > Math.abs(ty - y) ? [dx, 0] : [0, dy];
    if (rng.chance(0.25)) step = rng.pick(STRAIGHT);
    x = Math.min(grid.width - 2, Math.max(1, x + step[0]));
    y = Math.min(grid.height - 2, Math.max(1, y + step[1]));
  }
  carve(x, y);
}
