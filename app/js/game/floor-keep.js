// Keep floors (dungeon generator type "keep"; docs/fort-plan.md): a walled keep of square rooms packed
// against each other, one wall apart, opening into each other through doorways, with a few short
// passages. The opposite of the Tombs' rooms in solid rock. The keep's outline (the footprint) is cut
// into rooms by splitting it again and again (binary space partition); now and then a split leaves a
// short passage between its halves instead of one wall. One room may be the great hall (two rows of
// pillars), corner towers bulge out of the outline, and a few rooms are left as solid rock so the
// outline isn't a plain box. Every room is joined to the rest (a spanning tree over rooms that share
// a wall, so nothing is cut off) plus a few extra doorways for loops.
// Doorways are plain floor for now; their squares are returned (doors) for the doors to come.
// Sizes: dungeon.generator (dungeons/keep.json). Deterministic: everything from the floor's rng.

import { createGrid, setCell, getCell } from './grid.js?v=0.20.7';

function fill(grid, x0, y0, x1, y1, cell) {
  for (let y = Math.max(1, y0); y <= Math.min(grid.height - 2, y1); y++) {
    for (let x = Math.max(1, x0); x <= Math.min(grid.width - 2, x1); x++) setCell(grid, x, y, cell);
  }
}

// Returns { grid, start: null, rooms: [{ kind, x0, y0, x1, y1 }], doors: [[x, y]] }.
export function buildKeep(width, height, g, rng) {
  const grid = createGrid(width, height, 'wall');
  const m = g.margin; // rock kept between the keep and the map edge (towers reach into it)

  // The footprint: the keep's outline, somewhere on the map.
  const fw = Math.min(rng.range(g.footprint.width), width - 2 * m);
  const fh = Math.min(rng.range(g.footprint.height), height - 2 * m);
  const fx0 = rng.int(m, width - m - fw);
  const fy0 = rng.int(m, height - m - fh);
  const foot = { x0: fx0, y0: fy0, x1: fx0 + fw - 1, y1: fy0 + fh - 1 };

  // Split into rooms. A rect is the floor inside; walls lie between rects.
  const rooms = [];
  let hallMade = false;
  const minR = g.room.min;
  const maxR = g.room.max;
  function split(r) {
    const w = r.x1 - r.x0 + 1;
    const h = r.y1 - r.y0 + 1;
    // The great hall: one rect of the right size, kept whole.
    if (!hallMade && w >= g.hall.min[0] && h >= g.hall.min[1] && w <= g.hall.max[0] && h <= g.hall.max[1] && rng.chance(g.hall.chance)) {
      hallMade = true;
      rooms.push({ kind: 'hall', ...r });
      return;
    }
    const canX = w >= 2 * minR + 1;
    const canY = h >= 2 * minR + 1;
    const small = w <= maxR && h <= maxR;
    if ((!canX && !canY) || (small && rng.chance(g.room.stop))) {
      rooms.push({ kind: w <= g.towerSize && h <= g.towerSize ? 'small' : 'room', ...r });
      return;
    }
    // Split across the longer side (a coin toss when square enough).
    const alongX = canX && (!canY || w > h * 1.2 || (h <= w * 1.2 && rng.chance(0.5)));
    const len = alongX ? w : h;
    const a0 = alongX ? r.x0 : r.y0;
    // A passage between the halves instead of a single wall, now and then.
    const pw = rng.weighted(g.passage.width).value;
    const across = alongX ? h : w; // how long the passage would be
    const passage = across <= g.passage.maxLength && len >= 2 * minR + pw + 2 && rng.chance(g.passage.chance);
    const gapLen = passage ? pw + 2 : 1; // wall, passage, wall
    const cut = rng.int(a0 + minR, a0 + len - minR - gapLen);
    if (alongX) {
      split({ x0: r.x0, y0: r.y0, x1: cut - 1, y1: r.y1 });
      if (passage) rooms.push({ kind: 'passage', x0: cut + 1, y0: r.y0, x1: cut + pw, y1: r.y1 });
      split({ x0: cut + gapLen, y0: r.y0, x1: r.x1, y1: r.y1 });
    } else {
      split({ x0: r.x0, y0: r.y0, x1: r.x1, y1: cut - 1 });
      if (passage) rooms.push({ kind: 'passage', x0: r.x0, y0: cut + 1, x1: r.x1, y1: cut + pw });
      split({ x0: r.x0, y0: cut + gapLen, x1: r.x1, y1: r.y1 });
    }
  }
  split(foot);

  // Corner towers: a small square room straddling a corner of the outline, merged with the room
  // in that corner (so it reads as a turret bulging out of the keep).
  const corners = [[foot.x0, foot.y0, -1, -1], [foot.x1, foot.y0, 1, -1], [foot.x0, foot.y1, -1, 1], [foot.x1, foot.y1, 1, 1]];
  const atCorner = (cx, cy) => rooms.find((r) => r.kind !== 'passage' && cx >= r.x0 && cx <= r.x1 && cy >= r.y0 && cy <= r.y1);
  const keepWhole = new Set(); // rooms that must stay (a tower joins them)
  for (const [cx, cy, sx, sy] of corners) {
    if (!rng.chance(g.towers.chance)) continue;
    const owner = atCorner(cx, cy);
    if (!owner) continue;
    const t = rng.range(g.towers.size);
    const reach = t - 2; // how far it bulges past the outline
    const x0 = sx < 0 ? cx - reach : cx - 1;
    const y0 = sy < 0 ? cy - reach : cy - 1;
    const tw = { kind: 'tower', x0, y0, x1: x0 + t - 1, y1: y0 + t - 1 };
    if (tw.x0 < 1 || tw.y0 < 1 || tw.x1 > width - 2 || tw.y1 > height - 2) continue;
    tw.joins = owner;
    keepWhole.add(owner);
    rooms.push(tw);
  }

  // A few rooms left as solid rock: never the hall, a passage, or a room a tower joins.
  for (const r of rooms) {
    if (r.kind === 'room' || r.kind === 'small') r.solid = !keepWhole.has(r) && rng.chance(g.solidChance);
  }
  const open = rooms.filter((r) => !r.solid);
  for (const r of open) fill(grid, r.x0, r.y0, r.x1, r.y1, 'floor');

  // Rooms that share a wall (one square of wall between them, overlapping along it by at least one
  // square away from the corners): each such pair is a place a doorway can go.
  const edges = [];
  const inner = open.filter((r) => r.kind !== 'tower');
  for (let i = 0; i < inner.length; i++) {
    for (let j = 0; j < inner.length; j++) {
      if (i === j) continue;
      const a = inner[i];
      const b = inner[j];
      if (a.x1 + 2 === b.x0) { // b east of a
        const lo = Math.max(a.y0, b.y0);
        const hi = Math.min(a.y1, b.y1);
        const spots = [];
        for (let y = lo; y <= hi; y++) spots.push([a.x1 + 1, y]);
        if (spots.length) edges.push({ i, j, spots });
      }
      if (a.y1 + 2 === b.y0) { // b south of a
        const lo = Math.max(a.x0, b.x0);
        const hi = Math.min(a.x1, b.x1);
        const spots = [];
        for (let x = lo; x <= hi; x++) spots.push([x, a.y1 + 1]);
        if (spots.length) edges.push({ i, j, spots });
      }
    }
  }
  // Spanning tree in a random order (Kruskal), then loops.
  const parent = inner.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const order = edges.map((e) => ({ e, k: rng.next() })).sort((p, q) => p.k - q.k).map((p) => p.e);
  const doors = [];
  function door(e) {
    // Away from the ends of the shared stretch when it's long enough, so doorways aren't in corners.
    const s = e.spots.length >= 3 ? e.spots.slice(1, -1) : e.spots;
    const [x, y] = s[rng.int(0, s.length - 1)];
    setCell(grid, x, y, 'floor');
    doors.push([x, y]);
  }
  const used = new Set();
  order.forEach((e, n) => {
    const a = find(e.i);
    const b = find(e.j);
    if (a === b) return;
    parent[a] = b;
    used.add(n);
    door(e);
  });
  order.forEach((e, n) => { if (!used.has(n) && rng.chance(g.loopChance)) door(e); });

  // The great hall: two rows of pillars, one square in from the long walls, every pillarEvery squares,
  // never beside a doorway.
  for (const r of open.filter((o) => o.kind === 'hall')) {
    const long = r.x1 - r.x0 >= r.y1 - r.y0;
    const [a0, a1] = long ? [r.x0, r.x1] : [r.y0, r.y1];
    const rows = long ? [r.y0 + 1, r.y1 - 1] : [r.x0 + 1, r.x1 - 1];
    for (let a = a0 + 1; a <= a1 - 1; a += g.pillarEvery) {
      for (const b of rows) {
        const [x, y] = long ? [a, b] : [b, a];
        const wallSide = long ? [x, b === r.y0 + 1 ? r.y0 - 1 : r.y1 + 1] : [b === r.x0 + 1 ? r.x0 - 1 : r.x1 + 1, y];
        if (getCell(grid, ...wallSide) === 'wall') setCell(grid, x, y, g.pillar);
      }
    }
  }
  return { grid, start: null, rooms: open, doors };
}
