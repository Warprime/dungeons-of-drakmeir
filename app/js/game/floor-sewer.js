// Sewer floors (dungeon generator type "sewer"; docs/sewer-plan.md): straight brick trunk tunnels in
// a grid, each a water channel with walkways on both sides, one side or none; a chamber where two
// trunks cross; sometimes a pillared, flooded cistern; dry side passages ending in small rooms or dead
// ends; bridges across the channels (mostly stone, sometimes planks). Water is never deeper than
// chest-high. All sizes come from dungeon.generator (see dungeons/test-sewer.json for the fields).
// Deterministic: everything comes from the floor's seeded rng.

import { createGrid, setCell, getCell } from './grid.js?v=0.19.50';

const inside = (grid, x, y) => x >= 1 && y >= 1 && x <= grid.width - 2 && y <= grid.height - 2;

// Set a rectangle (kept 1 square inside the map edge) to `cell`, or only where `only` is.
function fill(grid, x0, y0, x1, y1, cell, only = null) {
  for (let y = Math.max(1, Math.min(y0, y1)); y <= Math.min(grid.height - 2, Math.max(y0, y1)); y++) {
    for (let x = Math.max(1, Math.min(x0, x1)); x <= Math.min(grid.width - 2, Math.max(x0, x1)); x++) {
      if (!only || getCell(grid, x, y) === only) setCell(grid, x, y, cell);
    }
  }
}

// Positions across the map for n trunks, at least `gap` apart, kept off the edges.
function trunkLines(rng, n, size, gap) {
  const lines = [];
  for (let tries = 0; lines.length < n && tries < 200; tries++) {
    const p = rng.int(3, size - 4);
    if (lines.every((q) => Math.abs(q - p) >= gap)) lines.push(p);
  }
  return lines.sort((a, b) => a - b);
}

// A trunk's cross-section, outermost first: 'walk' or a channel depth (terrain id), one per square.
function profile(rng, g) {
  const width = rng.weighted(g.channelWidth).value;
  const channel = g.channelDepths[String(width)];
  const walks = rng.weighted(g.walkways).value; // 'both' | 'one' | 'none'
  if (walks === 'both') return ['walk', ...channel, 'walk'];
  if (walks === 'one') return rng.chance(0.5) ? ['walk', ...channel] : [...channel, 'walk'];
  return [...channel];
}

export function buildSewer(width, height, g, rng) {
  const grid = createGrid(width, height, 'wall');
  // Trunks: horizontal ones (rows) and vertical ones (columns). Each spans every trunk across it,
  // so the network is joined, and runs on past them by a random amount (sometimes to the edge).
  const rows = trunkLines(rng, rng.range(g.trunksAcross), height, g.trunkGap);
  const cols = trunkLines(rng, rng.range(g.trunksDown), width, g.trunkGap);
  const trunks = [
    ...rows.map((at) => ({ horizontal: true, at, cross: cols, size: width })),
    ...cols.map((at) => ({ horizontal: false, at, cross: rows, size: height })),
  ];
  for (const t of trunks) {
    t.prof = profile(rng, g);
    t.lo = t.at - Math.floor((t.prof.length - 1) / 2);
    t.hi = t.lo + t.prof.length - 1;
    const first = t.cross.length ? Math.min(...t.cross) : Math.floor(t.size / 2);
    const last = t.cross.length ? Math.max(...t.cross) : Math.floor(t.size / 2);
    t.from = Math.max(1, Math.min(first - 2, rng.int(1, 1 + g.trunkEndRoom)));
    t.to = Math.min(t.size - 2, Math.max(last + 2, t.size - 2 - rng.int(0, g.trunkEndRoom)));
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
  // Side passages off the trunks' outer edges: dry, 1 wide, ending in a small room or a dead end.
  for (const t of trunks) {
    for (const side of [-1, 1]) {
      for (let i = t.from + rng.range(g.sideSpacing); i < t.to; i += rng.range(g.sideSpacing)) {
        if (!rng.chance(g.sideChance)) continue;
        const len = rng.range(g.sideLength);
        const start = side < 0 ? t.lo - 1 : t.hi + 1;
        const end = start + side * (len - 1);
        const [x0, y0, x1, y1] = t.horizontal ? [i, start, i, end] : [start, i, end, i];
        if (!inside(grid, x1, y1)) continue;
        fill(grid, x0, y0, x1, y1, 'floor');
        if (rng.chance(g.sideRoomChance)) {
          const w = rng.range(g.roomWidth);
          const h = rng.range(g.roomHeight);
          const [ex, ey] = [x1, y1];
          const rx = t.horizontal ? ex - Math.floor(w / 2) : (side < 0 ? ex - w + 1 : ex);
          const ry = t.horizontal ? (side < 0 ? ey - h + 1 : ey) : ey - Math.floor(h / 2);
          fill(grid, rx, ry, rx + w - 1, ry + h - 1, 'floor');
        }
      }
    }
  }
  // A cistern: a big room off one trunk, flooded, with a pillar every few squares.
  let cistern = null;
  if (trunks.length && rng.chance(g.cisternChance)) {
    const t = rng.pick(trunks);
    const w = rng.range(g.cisternWidth);
    const h = rng.range(g.cisternHeight);
    const side = rng.chance(0.5) ? -1 : 1;
    const along = rng.int(t.from, Math.max(t.from, t.to - (t.horizontal ? w : h)));
    const edge = side < 0 ? t.lo - 1 : t.hi + 1;
    const x0 = t.horizontal ? along : (side < 0 ? edge - w + 1 : edge);
    const y0 = t.horizontal ? (side < 0 ? edge - h + 1 : edge) : along;
    cistern = [Math.max(1, x0), Math.max(1, y0), Math.min(width - 2, x0 + w - 1), Math.min(height - 2, y0 + h - 1)];
    fill(grid, ...cistern, 'floor');
  }

  // Water goes in once the dry shape is final. Channels run the trunk's length (through the junctions).
  for (const t of trunks) {
    t.prof.forEach((cell, k) => {
      if (cell === 'walk') return;
      const across = t.lo + k;
      if (t.horizontal) fill(grid, t.from, across, t.to, across, cell);
      else fill(grid, across, t.from, across, t.to, cell);
    });
  }
  if (cistern) {
    const [x0, y0, x1, y1] = cistern;
    fill(grid, x0 + 1, y0 + 1, x1 - 1, y1 - 1, g.cisternWater, 'floor'); // a dry rim to walk round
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
  return { grid, start: null };
}
