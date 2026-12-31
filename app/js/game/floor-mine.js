// Mine floors (dungeon generator type "mine"): a wide main shaft with rock pillars, straight
// side cuts branching off it, and at the ends of the cuts square-cut rooms or rough areas where
// a vein was dug out. All sizes come from dungeon.generator (see the test mine for the fields).
// Deterministic: everything comes from the floor's seeded rng.

import { createGrid, setCell, getCell } from './grid.js?v=0.20.29';

// Carve a rectangle of floor, kept 1 tile inside the map edge.
function carve(grid, x0, y0, x1, y1) {
  const [ax, bx] = [Math.min(x0, x1), Math.max(x0, x1)];
  const [ay, by] = [Math.min(y0, y1), Math.max(y0, y1)];
  for (let y = Math.max(1, ay); y <= Math.min(grid.height - 2, by); y++) {
    for (let x = Math.max(1, ax); x <= Math.min(grid.width - 2, bx); x++) setCell(grid, x, y, 'floor');
  }
}

const inside = (grid, x, y) => x >= 1 && y >= 1 && x <= grid.width - 2 && y <= grid.height - 2;

// A straight cut of the given width from (x, y) going (dx, dy) for `length` tiles.
// Returns the tile where it ended (clipped at the map edge). Each cut is recorded in `lines` (a lane
// down it where track could run: layTracks): an east-west cut 2 wide uses its lower row, so the
// track isn't hidden under the rock face above it.
function cut(grid, x, y, dx, dy, length, width, lines) {
  const lo = -Math.floor((width - 1) / 2);
  const hi = lo + width - 1;
  let ex = x;
  let ey = y;
  for (let i = 0; i < length; i++) {
    const cx = x + dx * i;
    const cy = y + dy * i;
    if (!inside(grid, cx, cy)) break;
    if (dx) carve(grid, cx, cy + lo, cx, cy + hi);
    else carve(grid, cx + lo, cy, cx + hi, cy);
    ex = cx;
    ey = cy;
  }
  const lane = dx && width === 2 ? hi : 0;
  lines?.push({ x: dx ? x : x + lane, y: dx ? y + lane : y, dx, dy, length: Math.abs(ex - x) + Math.abs(ey - y) + 1 });
  return [ex, ey];
}

// A square-cut room touching (x, y). rooms: its rectangle is added (for room doors, floor-doors.js).
function room(grid, rng, x, y, g, rooms) {
  const w = rng.range(g.roomWidth);
  const h = rng.range(g.roomHeight);
  const x0 = x - rng.int(0, w - 1);
  const y0 = y - rng.int(0, h - 1);
  carve(grid, x0, y0, x0 + w - 1, y0 + h - 1);
  rooms?.push({ kind: 'room', x0, y0, x1: x0 + w - 1, y1: y0 + h - 1 });
}

// A rough, uneven area where a vein was followed: a wandering 2×2 dig.
function vein(grid, rng, x, y, g) {
  let cx = x;
  let cy = y;
  let [dx, dy] = rng.pick([[1, 0], [-1, 0], [0, 1], [0, -1]]);
  for (let i = rng.range(g.veinSteps); i > 0; i--) {
    carve(grid, cx, cy, cx + 1, cy + 1);
    if (rng.chance(g.veinTurn)) [dx, dy] = rng.pick([[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]);
    const nx = cx + dx;
    const ny = cy + dy;
    if (inside(grid, nx, ny) && inside(grid, nx + 1, ny + 1)) { cx = nx; cy = ny; } else [dx, dy] = [-dx, -dy];
  }
}

// What a cut ends in: a square room, a rough vein area, or nothing (a dead end).
function endOfCut(grid, rng, x, y, g, rooms) {
  const r = rng.next();
  if (r < g.roomChance) room(grid, rng, x, y, g, rooms);
  else if (r < g.roomChance + g.veinChance) vein(grid, rng, x, y, g);
}

// A side cut: straight out from the shaft, maybe turning once, maybe sprouting a smaller cut.
function branch(grid, rng, x, y, dx, dy, g, lines, rooms) {
  const width = rng.weighted(g.branchWidth).value;
  let [ex, ey] = cut(grid, x, y, dx, dy, rng.range(g.branchLength), width, lines);
  const main = lines?.[lines.length - 1];
  if (rng.chance(g.subBranchChance)) {
    // An exploration cut off the side of this one: narrow, short.
    const along = rng.int(2, Math.max(2, Math.abs(ex - x) + Math.abs(ey - y)));
    const [sx, sy] = [x + dx * along, y + dy * along];
    const side = rng.chance(0.5) ? 1 : -1;
    const [tx, ty] = cut(grid, sx, sy, dy * side, dx * side, rng.range(g.subBranchLength), rng.weighted(g.subBranchWidth).value, lines);
    endOfCut(grid, rng, tx, ty, g, rooms);
  }
  if (rng.chance(g.turnChance)) {
    const side = rng.chance(0.5) ? 1 : -1;
    [ex, ey] = cut(grid, ex, ey, dy * side, dx * side, rng.range(g.turnLength), width, lines);
    if (lines) lines[lines.length - 1].follows = main; // the turn gets track if the cut before it does (a curve joins them)
  }
  endOfCut(grid, rng, ex, ey, g, rooms);
}

// Returns { grid, start, lines, rooms }: the start is the head of the main shaft (where you come in); lines
// are the straight stretches dug, where track can be laid (layTracks), the main shaft's first.
export function buildMine(width, height, g, rng) {
  const grid = createGrid(width, height, 'wall');
  const lines = [];
  const rooms = []; // square-cut rooms dug (room doors: floor-doors.js)
  const vertical = rng.chance(g.verticalChance);
  const along = vertical ? height : width; // the main shaft's long axis
  const across = vertical ? width : height;
  const w = rng.range(g.mainWidth);
  const length = Math.round(along * rng.range(g.mainLength) / 100);
  const fromStart = rng.chance(0.5); // which edge the shaft head is on
  const mid = Math.round(across / 2) + rng.int(-g.mainOffset, g.mainOffset);
  const lo = mid - Math.floor(w / 2);
  const hi = lo + w - 1;
  const headAt = fromStart ? 1 : along - 2;
  const step = fromStart ? 1 : -1;
  const at = (a, b) => (vertical ? [b, a] : [a, b]); // (along, across) -> (x, y)

  for (let i = 0; i < length; i++) {
    const a = headAt + step * i;
    const [x0, y0] = at(a, lo);
    const [x1, y1] = at(a, hi);
    carve(grid, x0, y0, x1, y1);
  }

  // Side cuts along both walls of the shaft.
  for (const side of [-1, 1]) {
    let i = rng.range(g.branchStart);
    while (i < length - 1) {
      if (rng.chance(g.branchChance)) {
        const a = headAt + step * i;
        const [bx, by] = at(a, side < 0 ? lo - 1 : hi + 1);
        const [dx, dy] = at(0, side);
        branch(grid, rng, bx, by, dx, dy, g, lines, rooms);
      }
      i += rng.range(g.branchSpacing);
    }
  }
  // The far end of the shaft opens into a working too.
  const [ex, ey] = at(headAt + step * (length - 1), mid);
  endOfCut(grid, rng, ex, ey, g, rooms);

  // Rock pillars down the middle of the shaft, every few tiles (after the cuts, so none is carved away).
  const centre = lo + Math.floor(w / 2);
  for (let i = g.pillarFirst; i < length - 1; i += g.pillarEvery) {
    const [px, py] = at(headAt + step * i, centre);
    if (getCell(grid, px, py) === 'floor') setCell(grid, px, py, g.pillar);
  }
  // The shaft's track runs beside the pillars, on the side away from the rock face (north or west).
  const [lx, ly] = at(fromStart ? headAt : headAt + step * (length - 1), centre - 1);
  const [ldx, ldy] = at(1, 0);
  lines.unshift({ x: lx, y: ly, dx: ldx, dy: ldy, length, shaft: true });
  return { grid, start: at(headAt, centre), lines, rooms };
}

// Mine track (Eric 2026-12-20: long straight lines, like the sewer channels), laid last on its own
// stream so nothing else on the floor changes: down the main shaft and some of the straight cuts
// (generator.tracks). Track goes only on plain floor with no rock right above it (the rock's face
// would hide it); a line stops (with a buffer) wherever that fails, and stretches shorter than minRun
// are left bare. Two lines passing through each other make a crossing; where one line ends on another
// (no T-junction pieces), the ending line stops a square short, with its buffer. Where a cut turns a
// corner (an east-west line and a north-south one ending at or next to the same square), the two are
// joined by a curve on that square (generator.tracks.curve; Eric 2026-12-21). Then carts (only ever on track, never on a
// crossing or a busy square) and now and then a broken stretch. busy(x, y): something is there;
// avoid(x, y): no track here (the boss lair).
// Curves: an east-west run and a north-south run that can both reach one square (one of a run's last two
// squares, or the square just past its end) are joined there by a curve, each run trimmed to stop beside
// it. The square must take track (plain floor, no rock right above) and belong to no other run.
// Pushes { x, y, opens } onto runs.curves (opens: the curve's two sides, 'ne', 'nw', 'se' or 'sw').
function joinCorners(grid, runs, t, isRock, avoid) {
  const key = (x, y) => `${x},${y}`;
  const curves = (runs.curves = []);
  const curved = new Set();
  const owner = new Map();
  const shared = new Set(); // squares two runs pass through (a crossing, or one ending on the other)
  for (const r of runs) for (const [x, y] of r.cells) { if (owner.has(key(x, y))) shared.add(key(x, y)); owner.set(key(x, y), r); }
  // The squares run r could turn on: [x, y, cells it keeps (the square itself not included)].
  const reach = (r) => {
    const n = r.cells.length;
    const [sx, sy] = [Math.sign(r.cells[1][0] - r.cells[0][0]), Math.sign(r.cells[1][1] - r.cells[0][1])];
    const [fx, fy] = r.cells[0];
    const [lx, ly] = r.cells[n - 1];
    return [
      [fx - sx, fy - sy, r.cells], [fx, fy, r.cells.slice(1)], [...r.cells[1], r.cells.slice(2)],
      [lx + sx, ly + sy, r.cells], [lx, ly, r.cells.slice(0, -1)], [...r.cells[n - 2], r.cells.slice(0, -2)],
    ];
  };
  const fits = (x, y, a, b) => {
    const o = owner.get(key(x, y));
    if (o && o !== a && o !== b) return false;
    return !curved.has(key(x, y)) && getCell(grid, x, y) === 'floor' && !isRock(getCell(grid, x, y - 1)) && !avoid(x, y);
  };
  // The side of (x, y) that the kept cells lie on (not through a square another line also uses).
  const side = (x, y, cells) => {
    const near = cells.find(([cx, cy]) => Math.abs(cx - x) + Math.abs(cy - y) === 1);
    if (!near || shared.has(key(...near))) return null;
    return near[0] > x ? 'e' : near[0] < x ? 'w' : near[1] > y ? 's' : 'n';
  };
  for (const a of runs) {
    if (a.axis !== 'ew') continue;
    for (const b of runs) {
      if (b.axis !== 'ns' || a.cells.length < 2 || b.cells.length < 2) continue;
      let done = false;
      for (const [x, y, keepA] of reach(a)) {
        if (done) break;
        for (const [bx, by, keepB] of reach(b)) {
          if (bx !== x || by !== y || keepA.length < 2 || keepB.length < 2 || !fits(x, y, a, b)) continue;
          const ew = side(x, y, keepA);
          const ns = side(x, y, keepB);
          if (!ew || !ns) continue;
          a.cells = keepA;
          b.cells = keepB;
          curved.add(key(x, y));
          curves.push({ x, y, opens: ns + ew });
          done = true;
          break;
        }
      }
    }
  }
}

export function layTracks(grid, rng, lines, t, isRock, busy, avoid) {
  if (!t || !lines?.length) return;
  const kind = (c) => (c === t.track.ew ? 'ew' : c === t.track.ns ? 'ns' : c === t.track.x ? 'x' : null);
  const runs = [];
  for (const line of lines) {
    line.laid = line.follows ? line.follows.laid : rng.chance(line.shaft ? t.shaftChance : t.cutChance);
    if (!line.laid) continue;
    const axis = line.dx ? 'ew' : 'ns';
    let run = [];
    const finish = () => { if (run.length >= t.minRun) runs.push({ axis, cells: run }); run = []; };
    for (let i = 0; i < line.length; i++) {
      const x = line.x + line.dx * i;
      const y = line.y + line.dy * i;
      const c = getCell(grid, x, y);
      const ok = c === 'floor' && !isRock(getCell(grid, x, y - 1)) && !avoid(x, y);
      if (ok) run.push([x, y]); else finish();
    }
    finish();
  }
  if (t.curve) joinCorners(grid, runs, t, isRock, avoid);
  const ends = new Set(); // squares where a line stops
  for (const { cells } of runs) for (const [x, y] of [cells[0], cells[cells.length - 1]]) ends.add(`${x},${y}`);
  const isEnd = (run, x, y) => [run.cells[0], run.cells[run.cells.length - 1]].some(([ex, ey]) => ex === x && ey === y);
  for (const run of runs) {
    for (const [x, y] of run.cells) {
      const k = kind(getCell(grid, x, y));
      if (!k || k === run.axis) { setCell(grid, x, y, t.track[run.axis]); continue; }
      const mine = isEnd(run, x, y);
      const theirs = ends.has(`${x},${y}`) && !mine;
      if (!mine && !theirs) setCell(grid, x, y, t.track.x); // both pass through: a crossing
      else if (!mine) setCell(grid, x, y, t.track[run.axis]); // the other line ended here: it stops short
      // this line ends here: leave the other line's track (this one stops a square short)
    }
  }
  for (const c of runs.curves ?? []) setCell(grid, c.x, c.y, t.curve[c.opens]);
  for (const { axis, cells } of runs) {
    const free = cells.filter(([x, y]) => getCell(grid, x, y) === t.track[axis] && !busy(x, y));
    for (let n = rng.range(t.cartsPerLine); n > 0 && free.length; n--) {
      const [x, y] = free.splice(rng.int(0, free.length - 1), 1)[0];
      setCell(grid, x, y, t.cart[axis]);
    }
    // A broken stretch: never a line's end square (the buffers stay where the line stops).
    for (const [x, y] of cells.slice(1, -1)) {
      if (getCell(grid, x, y) === t.track[axis] && !busy(x, y) && rng.chance(t.brokenChance)) setCell(grid, x, y, t.broken);
    }
  }
}
