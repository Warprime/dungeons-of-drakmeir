// Tomb floors (dungeon generator type "tomb"; docs/tomb-plan.md): square-cut stone rooms in solid rock
// joined by narrow corridors. Pillared halls (two rows of pillars), burial chambers with body niches
// cut into their walls (the bodies may rise: floor-gen.js lays them, undead.js wakes them), small
// crypts, and sarcophagus rooms (marked for the coffins to come). Every room is joined to the rest
// (a spanning tree by distance, so nothing is cut off) plus a few extra corridors for loops.
// Sizes: dungeon.generator (dungeons/tombs.json). Deterministic: everything from the floor's rng.

import { createGrid, setCell, getCell } from './grid.js?v=0.20.16';

function fill(grid, x0, y0, x1, y1, cell) {
  for (let y = Math.max(1, y0); y <= Math.min(grid.height - 2, y1); y++) {
    for (let x = Math.max(1, x0); x <= Math.min(grid.width - 2, x1); x++) setCell(grid, x, y, cell);
  }
}

// Returns { grid, start: null, rooms: [{ kind, x0, y0, x1, y1 }], niches: [[x, y]] }.
export function buildTomb(width, height, g, rng) {
  const grid = createGrid(width, height, 'wall');
  const W = width;
  const H = height;
  const rooms = [];
  const gap = g.roomGap;

  // Rooms, biggest first, each with at least `gap` squares of rock to the next and to the map edge.
  function place(kind, w, h) {
    for (let t = 0; t < g.roomTries; t++) {
      const x0 = rng.int(gap, W - 1 - gap - w);
      const y0 = rng.int(gap, H - 1 - gap - h);
      if (x0 < gap || y0 < gap) continue;
      const r = { kind, x0, y0, x1: x0 + w - 1, y1: y0 + h - 1 };
      if (rooms.some((o) => r.x0 - gap <= o.x1 && o.x0 - gap <= r.x1 && r.y0 - gap <= o.y1 && o.y0 - gap <= r.y1)) continue;
      rooms.push(r);
      return r;
    }
    return null;
  }
  for (const spec of g.rooms) {
    for (let n = rng.range(spec.count); n > 0; n--) {
      const flip = spec.turns && rng.chance(0.5);
      const a = rng.range(spec.width);
      const b = rng.range(spec.height);
      place(spec.kind, flip ? b : a, flip ? a : b);
    }
  }
  for (const r of rooms) fill(grid, r.x0, r.y0, r.x1, r.y1, 'floor');

  // Corridors: from a square inside one room to a square inside the other, along one axis then the
  // other (which first, rolled). Width 1 or 2 by generator.corridorWidth.
  const inRoom = (r) => [rng.int(r.x0, r.x1), rng.int(r.y0, r.y1)];
  function corridor(a, b) {
    const [ax, ay] = inRoom(a);
    const [bx, by] = inRoom(b);
    const wide = rng.weighted(g.corridorWidth).value - 1;
    const across = (x0, y0, x1, y1) => fill(grid, Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1) + (y0 === y1 ? 0 : wide), Math.max(y0, y1) + (y0 === y1 ? wide : 0), 'floor');
    if (rng.chance(0.5)) { across(ax, ay, bx, ay); across(bx, ay, bx, by); }
    else { across(ax, ay, ax, by); across(ax, by, bx, by); }
  }
  const mid = (r) => [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];
  const dist = (a, b) => { const [ax, ay] = mid(a); const [bx, by] = mid(b); return Math.abs(ax - bx) + Math.abs(ay - by); };
  // Spanning tree (Prim, by the distance between room middles): every room joined to the rest.
  const joined = new Set([0]);
  const links = new Set();
  while (joined.size < rooms.length) {
    let best = null;
    for (const i of joined) {
      for (let j = 0; j < rooms.length; j++) {
        if (joined.has(j)) continue;
        const d = dist(rooms[i], rooms[j]);
        if (!best || d < best.d) best = { i, j, d };
      }
    }
    joined.add(best.j);
    links.add(`${Math.min(best.i, best.j)}-${Math.max(best.i, best.j)}`);
    corridor(rooms[best.i], rooms[best.j]);
  }
  // Loops: a few extra corridors between near rooms not yet joined directly.
  const pairs = [];
  for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) if (!links.has(`${i}-${j}`)) pairs.push([i, j, dist(rooms[i], rooms[j])]);
  pairs.sort((p, q) => p[2] - q[2] || p[0] - q[0] || p[1] - q[1]);
  const near = pairs.slice(0, g.loopFrom);
  for (let n = rng.range(g.loops); n > 0 && near.length; n--) {
    const [i, j] = near.splice(rng.int(0, near.length - 1), 1)[0];
    corridor(rooms[i], rooms[j]);
  }

  // Halls: two rows of pillars, one square in from the long walls, every `pillarEvery` squares.
  for (const r of rooms.filter((o) => o.kind === 'hall')) {
    const long = r.x1 - r.x0 >= r.y1 - r.y0;
    const [a0, a1] = long ? [r.x0, r.x1] : [r.y0, r.y1];
    const rows = long ? [r.y0 + 1, r.y1 - 1] : [r.x0 + 1, r.x1 - 1];
    for (let a = a0 + 1; a <= a1 - 1; a += g.pillarEvery) {
      for (const b of rows) {
        const [x, y] = long ? [a, b] : [b, a];
        // Never on a corridor's mouth: a pillar only where the wall beside it is solid.
        const wallSide = long ? [x, b === r.y0 + 1 ? r.y0 - 1 : r.y1 + 1] : [b === r.x0 + 1 ? r.x0 - 1 : r.x1 + 1, y];
        if (getCell(grid, ...wallSide) === 'wall') setCell(grid, x, y, g.pillar);
      }
    }
  }

  // Niches: a square cut into a chamber's wall, solid rock on its other three sides (and round its
  // corners), so it reads as a shelf in the wall. Never side by side.
  const niches = [];
  const rock = (x, y) => x >= 1 && y >= 1 && x <= W - 2 && y <= H - 2 && getCell(grid, x, y) === 'wall';
  for (const r of rooms.filter((o) => g.niches[o.kind])) {
    const spots = [];
    for (let x = r.x0; x <= r.x1; x++) { spots.push([x, r.y0 - 1, 0, -1]); spots.push([x, r.y1 + 1, 0, 1]); }
    for (let y = r.y0; y <= r.y1; y++) { spots.push([r.x0 - 1, y, -1, 0]); spots.push([r.x1 + 1, y, 1, 0]); }
    const want = rng.range(g.niches[r.kind]);
    for (let n = 0; n < want && spots.length; ) {
      const [x, y, dx, dy] = spots.splice(rng.int(0, spots.length - 1), 1)[0];
      if (!rock(x, y) || getCell(grid, x - dx, y - dy) !== 'floor') continue;
      let solid = true;
      for (let oy = -1; oy <= 1 && solid; oy++) for (let ox = -1; ox <= 1 && solid; ox++) {
        if ((ox === -dx && oy === -dy) || (!ox && !oy)) continue;
        if (ox * dx + oy * dy < 0) continue; // the room's own side
        solid = rock(x + ox, y + oy);
      }
      if (!solid || niches.some(([nx, ny]) => Math.abs(nx - x) + Math.abs(ny - y) < 2)) continue;
      setCell(grid, x, y, 'floor');
      niches.push([x, y]);
      n++;
    }
  }
  placeCoffins(grid, rng, g.coffins, rooms, niches);
  return { grid, start: null, rooms, niches };
}

// Coffins (generator.coffins; terrain coffin and sarcophagus: smash for loot, sometimes a riser).
// Never against a corridor's mouth and never cutting a room off: sarcophagus rooms get a row down
// their middle with a ring of floor round it; a crypt sometimes one in its centre; a chamber a few
// along its walls, each with rock behind it and floor beside it.
function placeCoffins(grid, rng, c, rooms, niches) {
  if (!c) return;
  const pick = (list) => rng.weighted(list).id;
  const isFloor = (x, y) => getCell(grid, x, y) === 'floor';
  const isRock = (x, y) => getCell(grid, x, y) === 'wall';
  for (const r of rooms) {
    if (r.kind === 'sarcophagus') {
      const long = r.x1 - r.x0 >= r.y1 - r.y0;
      const mid = long ? Math.floor((r.y0 + r.y1) / 2) : Math.floor((r.x0 + r.x1) / 2);
      const [a0, a1] = long ? [r.x0, r.x1] : [r.y0, r.y1];
      for (let a = a0 + 1; a <= a1 - 1; a += 2) {
        const [x, y] = long ? [a, mid] : [mid, a];
        if (isFloor(x, y)) setCell(grid, x, y, pick(c.sarcophagusRoom));
      }
    } else if (r.kind === 'crypt' && rng.chance(c.cryptChance)) {
      const x = Math.floor((r.x0 + r.x1) / 2);
      const y = Math.floor((r.y0 + r.y1) / 2);
      if (isFloor(x, y)) setCell(grid, x, y, pick(c.crypt));
    } else if (r.kind === 'chamber') {
      const spots = [];
      for (let x = r.x0 + 1; x < r.x1; x++) { spots.push([x, r.y0, 0, -1]); spots.push([x, r.y1, 0, 1]); }
      for (let y = r.y0 + 1; y < r.y1; y++) { spots.push([r.x0, y, -1, 0]); spots.push([r.x1, y, 1, 0]); }
      const placed = [];
      for (let n = rng.range(c.chamber); n > 0 && spots.length; ) {
        const [x, y, dx, dy] = spots.splice(rng.int(0, spots.length - 1), 1)[0];
        // Rock behind it and either side of that, floor on both sides along the wall and in front.
        const behind = [[x + dx, y + dy], [x + dx + dy, y + dy + dx], [x + dx - dy, y + dy - dx]];
        const beside = [[x + dy, y + dx], [x - dy, y - dx], [x - dx, y - dy]];
        if (!isFloor(x, y) || !behind.every(([bx, by]) => isRock(bx, by)) || !beside.every(([bx, by]) => isFloor(bx, by))) continue;
        if ([...placed, ...niches].some(([px, py]) => Math.max(Math.abs(px - x), Math.abs(py - y)) < 2)) continue;
        setCell(grid, x, y, pick(c.chamberTypes));
        placed.push([x, y]);
        n--;
      }
    }
  }
}
