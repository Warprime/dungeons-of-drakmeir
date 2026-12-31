// Sewer floors (dungeon generator type "sewer"; docs/sewer-plan.md): straight brick trunk tunnels in
// a closed grid (every trunk runs between the outermost trunks crossing it, so the network is loops),
// each a water channel with a walkway on one or both sides (Eric: never a hall that is all water);
// a chamber where two trunks cross; rooms filling the rock between, each with at least two ways in;
// sometimes a pillared, flooded cistern; short passages joining trunks; then no dead end deeper than
// maxDeadEnd steps (Eric: long dead ends mean walking back through cleared ground): a deeper one is
// dug through to somewhere else, or cut back. Bridges cross the channels (mostly stone, sometimes
// planks). Water is never deeper than chest-high. Sizes: dungeon.generator (dungeons/sewers.json).
// Deterministic: everything comes from the floor's seeded rng.

import { createGrid, setCell, getCell } from './grid.js?v=0.20.28';

const STRAIGHT = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const ALL8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

// Set a rectangle (kept 1 square inside the map edge) to `cell`, or only where `only` is.
function fill(grid, x0, y0, x1, y1, cell, only = null) {
  for (let y = Math.max(1, Math.min(y0, y1)); y <= Math.min(grid.height - 2, Math.max(y0, y1)); y++) {
    for (let x = Math.max(1, Math.min(x0, x1)); x <= Math.min(grid.width - 2, Math.max(x0, x1)); x++) {
      if (!only || getCell(grid, x, y) === only) setCell(grid, x, y, cell);
    }
  }
}

// Positions across the map for n trunks, spread out: one in each of n equal bands (kept `margin` off
// the edges), at least `gap` apart.
function trunkLines(rng, n, size, gap, margin) {
  const band = (size - 1 - 2 * margin) / n;
  const lines = [];
  for (let i = 0; i < n; i++) {
    const lo = Math.round(margin + band * i);
    const hi = Math.round(margin + band * (i + 1)) - 1;
    for (let tries = 0; tries < 20; tries++) {
      const p = rng.int(lo, Math.max(lo, hi));
      if (lines.every((q) => Math.abs(q - p) >= gap)) { lines.push(p); break; }
    }
  }
  return lines;
}

// A trunk's cross-section, outermost first: 'walk' or a channel depth (terrain id), one per square.
// The channel widens and deepens floor by floor (generator.channelsByFloor; Eric 2026-12-19: thin on
// floor 1, so floors look different). No channel: a dry tunnel two walkways wide.
function profile(rng, g, floor) {
  const rows = g.channelsByFloor;
  const row = [...rows].reverse().find((r) => floor >= r.floor) ?? rows[0];
  const channel = rng.weighted(row.channels).value;
  if (!channel.length || rng.weighted(g.walkways).value === 'both') return ['walk', ...channel, 'walk'];
  return rng.chance(0.5) ? ['walk', ...channel] : [...channel, 'walk'];
}

// The floor the sewer's water goes bad, for a whole run (generator.foulWater; Eric 2026-12-19): never
// on floor 1; from floor `from` each floor turns with chance `chance`, `step` more each floor down, and
// once it has turned it stays foul to the bottom. rng: the run's own stream. Infinity: it never turns.
export function foulFrom(fw, rng, totalFloors) {
  if (!fw) return Infinity;
  for (let n = fw.from; n <= totalFloors; n++) if (rng.chance(Math.min(1, fw.chance + fw.step * (n - fw.from)))) return n;
  return Infinity;
}

// foul: this floor's water has gone bad (foulFrom).
export function buildSewer(width, height, g, rng, floor = 1, foul = false) {
  const grid = createGrid(width, height, 'wall');
  const W = width;
  const H = height;
  const inside = (x, y) => x >= 1 && y >= 1 && x <= W - 2 && y <= H - 2;
  const open = (x, y) => inside(x, y) && getCell(grid, x, y) !== 'wall';
  const k = (x, y) => y * W + x;

  // From a set of open squares, straight lines out through rock to other open ground (up to maxLen
  // squares of rock), shortest first, each starting at least `apart` squares from the ones before it
  // (so two ways out are really two). Lines touching `avoid` don't count.
  function exitsFrom(cells, maxLen, avoid = new Set(), apart = 3) {
    const own = new Set(cells.map(([x, y]) => k(x, y)));
    const found = [];
    for (const [x, y] of cells) {
      for (const [dx, dy] of STRAIGHT) {
        if (!inside(x + dx, y + dy) || open(x + dx, y + dy)) continue;
        const path = [];
        for (let i = 1; i <= maxLen + 1; i++) {
          const px = x + dx * i;
          const py = y + dy * i;
          if (!inside(px, py) || own.has(k(px, py)) || avoid.has(k(px, py))) break;
          if (open(px, py)) { found.push({ len: path.length, path, from: [x, y] }); break; }
          path.push([px, py]);
        }
      }
    }
    // Ties broken by a roll made beforehand, never inside the sort: a sort that rolls as it compares
    // rolls a different number of times in different browsers, and the floor (and replays) would differ.
    const roll = new Map(found.map((f) => [f, rng.next()]));
    found.sort((a, b) => a.len - b.len || roll.get(a) - roll.get(b));
    const picked = [];
    for (const f of found) {
      if (picked.every((p) => Math.max(Math.abs(p.from[0] - f.from[0]), Math.abs(p.from[1] - f.from[1])) >= apart)) picked.push(f);
    }
    return picked;
  }
  const carvePath = (path) => { for (const [x, y] of path) setCell(grid, x, y, 'floor'); };

  // A room in solid rock (a square of rock all round it), joined to `exits` other places. Returns its rect.
  const rooms = []; // rooms placed, the cistern too (room doors: floor-doors.js)
  function placeRoom(w, h, exits, maxLen, tries) {
    for (let t = 0; t < tries; t++) {
      const x0 = rng.int(2, W - 2 - w);
      const y0 = rng.int(2, H - 2 - h);
      let solid = true;
      for (let y = y0 - 1; y <= y0 + h && solid; y++) for (let x = x0 - 1; x <= x0 + w && solid; x++) solid = !open(x, y);
      if (!solid) continue;
      const cells = [];
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) cells.push([x, y]);
      const ways = exitsFrom(cells, maxLen);
      if (ways.length < 2) continue; // never a dead-end room
      fill(grid, x0, y0, x0 + w - 1, y0 + h - 1, 'floor');
      for (const way of ways.slice(0, exits)) carvePath(way.path);
      rooms.push({ kind: 'room', x0, y0, x1: x0 + w - 1, y1: y0 + h - 1 }); // room doors (floor-doors.js)
      return [x0, y0, x0 + w - 1, y0 + h - 1];
    }
    return null;
  }

  // Trunks in a closed grid: rows and columns, each spanning the outermost trunks across it.
  const rows = trunkLines(rng, rng.range(g.trunksAcross), H, g.trunkGap, g.trunkMargin);
  const cols = trunkLines(rng, rng.range(g.trunksDown), W, g.trunkGap, g.trunkMargin);
  const trunks = [
    ...rows.map((at) => ({ horizontal: true, at, cross: cols })),
    ...cols.map((at) => ({ horizontal: false, at, cross: rows })),
  ];
  for (const t of trunks) t.prof = profile(rng, g, floor);
  for (const t of trunks) {
    t.lo = t.at - Math.floor((t.prof.length - 1) / 2);
    t.hi = t.lo + t.prof.length - 1;
  }
  for (const t of trunks) {
    const across = trunks.filter((o) => o.horizontal !== t.horizontal);
    const size = t.horizontal ? W : H;
    const first = across.length ? Math.min(...across.map((o) => o.lo)) : g.trunkMargin; // none across: margin to margin
    const last = across.length ? Math.max(...across.map((o) => o.hi)) : size - 1 - g.trunkMargin;
    t.from = Math.max(1, first - rng.range(g.trunkEnd));
    t.to = Math.min(size - 2, last + rng.range(g.trunkEnd));
    t.rect = t.horizontal ? [t.from, t.lo, t.to, t.hi] : [t.lo, t.from, t.hi, t.to];
    fill(grid, ...t.rect, 'floor');
  }
  // Junctions: a chamber one square wider all round where a row trunk meets a column trunk.
  const junctions = [];
  for (const r of trunks.filter((t) => t.horizontal)) {
    for (const c of trunks.filter((t) => !t.horizontal)) {
      const j = [c.lo - 1, r.lo - 1, c.hi + 1, r.hi + 1];
      fill(grid, ...j, 'floor');
      junctions.push(j);
    }
  }
  // The cistern first (it needs the most room), then rooms into the rock that's left.
  const cistern = rng.chance(g.cisternChance)
    ? placeRoom(rng.range(g.cisternWidth), rng.range(g.cisternHeight), rng.range(g.roomExits), g.connectMax, g.roomTries)
    : null;
  const roomsWanted = rng.range(g.rooms);
  for (let n = 0; n < roomsWanted; n++) placeRoom(rng.range(g.roomWidth), rng.range(g.roomHeight), rng.range(g.roomExits), g.connectMax, g.roomTries);
  // Short passages straight out from a trunk's side to other open ground (more loops).
  for (let n = rng.range(g.crossPassages), tries = 0; n > 0 && tries < 40; tries++) {
    const t = rng.pick(trunks);
    const side = rng.chance(0.5) ? -1 : 1;
    const along = rng.int(t.from, t.to);
    const edge = side < 0 ? t.lo : t.hi;
    const [sx, sy] = t.horizontal ? [along, edge] : [edge, along];
    const out = exitsFrom([[sx, sy]], g.connectMax, new Set()).filter((e) => {
      const [fx, fy] = e.path[0];
      return t.horizontal ? fy - sy === side : fx - sx === side;
    });
    if (out.length && out[0].len >= 2) { carvePath(out[0].path); n--; }
  }

  // No dead end deeper than maxDeadEnd: a branch hanging off one square is dug through to other
  // ground, or cut back to that depth.
  for (let pass = 0; pass < 30; pass++) {
    const branch = deepestBranch();
    if (!branch || branch.depth <= g.maxDeadEnd) break;
    const ways = exitsFrom(branch.cells.map(([x, y]) => [x, y]), g.connectMax, new Set([k(...branch.cut)]));
    if (ways.length) carvePath(ways[0].path);
    else for (const [x, y, d] of branch.cells) if (d > g.maxDeadEnd) setCell(grid, x, y, 'wall');
  }

  // Squares whose removal cuts some ground off from the rest: the deepest such branch (8-way steps,
  // as you walk). Only narrow squares can do it, so only those are tried.
  function deepestBranch() {
    let best = null;
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        if (!open(x, y)) continue;
        if (ALL8.filter(([dx, dy]) => open(x + dx, y + dy)).length > 4) continue;
        const seen = new Map([[k(x, y), 0]]);
        const parts = [];
        for (const [dx, dy] of ALL8) {
          if (!open(x + dx, y + dy) || seen.has(k(x + dx, y + dy))) continue;
          const part = [[x + dx, y + dy, 1]];
          seen.set(k(x + dx, y + dy), 1);
          for (let i = 0; i < part.length; i++) {
            const [px, py, d] = part[i];
            for (const [ex, ey] of ALL8) {
              const nx = px + ex;
              const ny = py + ey;
              if (!open(nx, ny) || seen.has(k(nx, ny))) continue;
              seen.set(k(nx, ny), d + 1);
              part.push([nx, ny, d + 1]);
            }
          }
          parts.push(part);
        }
        if (parts.length < 2) continue;
        parts.sort((a, b) => b.length - a.length);
        for (const part of parts.slice(1)) {
          const depth = Math.max(...part.map((p) => p[2]));
          if (!best || depth > best.depth) best = { cut: [x, y], cells: part, depth };
        }
      }
    }
    return best;
  }

  // Water goes in once the dry shape is final. Channels run the trunk's length (through the junctions).
  // Gone bad (foulFrom): every channel and the cistern are foul water of the same depth.
  const water = (cell) => (foul ? g.foulWater.as[cell] ?? cell : cell);
  for (const t of trunks) {
    t.prof.forEach((cell, i) => {
      if (cell === 'walk') return;
      const across = t.lo + i;
      if (t.horizontal) fill(grid, t.from, across, t.to, across, water(cell), 'floor');
      else fill(grid, across, t.from, across, t.to, water(cell), 'floor');
    });
  }
  if (cistern) {
    const [x0, y0, x1, y1] = cistern;
    fill(grid, x0 + 1, y0 + 1, x1 - 1, y1 - 1, water(g.cisternWater), 'floor'); // a dry rim to walk round
    for (let y = y0 + 2; y <= y1 - 2; y += g.cisternPillarEvery) {
      for (let x = x0 + 2; x <= x1 - 2; x += g.cisternPillarEvery) setCell(grid, x, y, g.pillar);
    }
  }
  // Bridges: across a channel between two walkways, every few squares along the trunk.
  const b = g.bridges;
  for (const t of trunks) {
    if (t.prof[0] !== 'walk' || t.prof[t.prof.length - 1] !== 'walk') continue;
    for (let i = t.from + rng.range(b.spacing); i < t.to; i += rng.range(b.spacing)) {
      if (junctions.some(([x0, y0, x1, y1]) => (t.horizontal ? i >= x0 - 1 && i <= x1 + 1 : i >= y0 - 1 && i <= y1 + 1))) continue;
      const kind = rng.chance(b.plankChance) ? b.plank : b.stone;
      for (let a = t.lo + 1; a < t.hi; a++) {
        const [x, y] = t.horizontal ? [i, a] : [a, i];
        if (getCell(grid, x, y)?.startsWith('water')) setCell(grid, x, y, kind);
      }
    }
  }
  placeGrates(grid, g.daylight, rng.fork('daylight'), floor);
  return { grid, start: null, rooms };
}

// Daylight through street grates (generator.daylight): walkway squares beside a channel, lit from
// above (terrain d.terrain carries the light), fewer the deeper you go (d.byFloor), at least
// d.spacing apart. Own stream, so the layout stays the same.
function placeGrates(grid, d, rng, floor) {
  if (!d) return;
  const row = [...d.byFloor].reverse().find((r) => floor >= r.floor) ?? d.byFloor[0];
  const wet = (x, y) => /^water|bridge$/.test(getCell(grid, x, y) ?? '');
  const spots = [];
  for (let y = 1; y < grid.height - 1; y++) {
    for (let x = 1; x < grid.width - 1; x++) {
      if (getCell(grid, x, y) === 'floor' && STRAIGHT.some(([dx, dy]) => wet(x + dx, y + dy))) spots.push([x, y]);
    }
  }
  const placed = [];
  for (let n = rng.range(row.count); n > 0 && spots.length; ) {
    const [x, y] = spots.splice(rng.int(0, spots.length - 1), 1)[0];
    if (placed.some(([px, py]) => Math.max(Math.abs(px - x), Math.abs(py - y)) < d.spacing)) continue;
    setCell(grid, x, y, d.terrain);
    placed.push([x, y]);
    n--;
  }
}
