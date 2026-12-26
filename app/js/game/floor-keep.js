// Keep floors (dungeon generator type "keep"; docs/fort-plan.md "Floor roles"). A keep is a building:
// square rooms one wall apart, opening into each other through doorways. Each floor has a role
// (Eric 2026-12-25: "it's supposed to feel like a real lived-in place"):
//   floor 1, ground   you come in through the gate into a daylit courtyard with stables along its wall;
//                     inside, the entry hall, the dining hall (pillared) and the kitchen beside it,
//                     then smaller rooms (storerooms)
//   floor 2, main     a 2-wide main hall snaking through the floor, rooms off both sides
//   floors 3+, rooms  rooms packed together, with a hallway (1-2 wide) across the floor that rooms open onto
//   last floor, top   the boss's hall (the lair, built over it by floor-monsters.js buildLair)
// The keep shrinks as you climb (it's a tower): its outline goes from generator.footprint.bottom on
// floor 1 to .top on the last floor. A tower stands at each corner on every floor; the stairs up are
// always in a tower, a different one from where you arrive, so you cross the floor.
// Everything is built facing one way, then mirrored at random. Doorways are found from the walls as
// built (between two rooms, in a straight wall), so towers and cut corners join up the same way.
// Doorways are plain floor for now; their squares are returned (doors) for the doors to come.
// Sizes: dungeon.generator (dungeons/keep.json). Deterministic: everything from the floor's rng.

import { createGrid, setCell, getCell } from './grid.js?v=0.20.18';

// The collapsed Keep (ctx.variant 'collapsed', generator.collapsed): the same keep in ruins, made on
// its own stream so the layout under it is the garrisoned one: walls between rooms knocked down into
// rubble, holes in the roof (open sky, daylight, grass), most doors gone, rubble and bones about, and
// heaps of fallen masonry, each kept only if it cuts nothing off.
// ctx: { floor, total, lair: { width, height } (the boss's lair size, for the top floor's hall),
//        variant, terrain (data.terrain: what blocks the way) }.
// Returns { grid, start, exit, lairAt, daylight: [{ x, y, source }], rooms, doors }.
export function buildKeep(width, height, g, rng, ctx = {}) {
  const floor = ctx.floor ?? 1;
  const total = Math.max(1, ctx.total ?? 1);
  const role = floor === 1 ? 'ground' : floor === total ? 'top' : floor === 2 ? 'main' : 'rooms';
  const grid = createGrid(width, height, 'wall');
  const owner = new Int32Array(width * height).fill(-1); // which room each square was carved for
  const rooms = [];
  const T = g.tower.size; // a tower's inside is T x T, standing g.tower.overlap squares into the keep's corner
  const out = T - g.tower.overlap; // how far it bulges out past the outline

  // The outline: bigger at the bottom of the keep, smaller at the top.
  const t = total > 1 ? (floor - 1) / (total - 1) : 0;
  const lerp = (a, b) => Math.round(a + (b - a) * t);
  const fw = Math.min(lerp(g.footprint.bottom[0], g.footprint.top[0]), width - 2 * (out + 1));
  const fh = Math.min(lerp(g.footprint.bottom[1], g.footprint.top[1]), height - 2 * (out + 1));
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const fx0 = clamp(Math.floor((width - fw) / 2) + rng.int(-1, 1), out + 1, width - out - 1 - fw);
  const fy0 = clamp(Math.floor((height - fh) / 2) + rng.int(-1, 1), out + 1, height - out - 1 - fh);
  const F = { x0: fx0, y0: fy0, x1: fx0 + fw - 1, y1: fy0 + fh - 1 };

  const carve = (r) => {
    const i = rooms.length;
    rooms.push(r);
    for (let y = r.y0; y <= r.y1; y++) {
      for (let x = r.x0; x <= r.x1; x++) {
        if (x < 1 || y < 1 || x > width - 2 || y > height - 2) continue;
        setCell(grid, x, y, 'floor');
        owner[y * width + x] = i;
      }
    }
    return r;
  };

  // Cut a rect into rooms (binary space partition). o.passages: a split may leave a short passage
  // between its halves; o.hall: { made } lets one rect of hall size stay whole as a pillared hall.
  function split(r, o = {}) {
    const w = r.x1 - r.x0 + 1;
    const h = r.y1 - r.y0 + 1;
    if (w < 1 || h < 1) return;
    const hall = g.hall;
    if (o.hall && !o.hall.made && w >= hall.min[0] && h >= hall.min[1] && w <= hall.max[0] && h <= hall.max[1] && rng.chance(hall.chance)) {
      o.hall.made = true;
      carve({ kind: 'hall', ...r });
      return;
    }
    const minR = g.room.min;
    const canX = w >= 2 * minR + 1;
    const canY = h >= 2 * minR + 1;
    const small = w <= g.room.max && h <= g.room.max;
    if ((!canX && !canY) || (small && rng.chance(g.room.stop))) {
      carve({ kind: 'room', ...r });
      return;
    }
    const alongX = canX && (!canY || w > h * 1.2 || (h <= w * 1.2 && rng.chance(0.5)));
    const len = alongX ? w : h;
    const a0 = alongX ? r.x0 : r.y0;
    const pw = rng.weighted(g.passage.width).value;
    const across = alongX ? h : w;
    const passage = !!o.passages && across <= g.passage.maxLength && len >= 2 * minR + pw + 2 && rng.chance(g.passage.chance);
    const gapLen = passage ? pw + 2 : 1;
    const cut = rng.int(a0 + minR, a0 + len - minR - gapLen);
    if (alongX) {
      split({ x0: r.x0, y0: r.y0, x1: cut - 1, y1: r.y1 }, o);
      if (passage) carve({ kind: 'passage', x0: cut + 1, y0: r.y0, x1: cut + pw, y1: r.y1 });
      split({ x0: cut + gapLen, y0: r.y0, x1: r.x1, y1: r.y1 }, o);
    } else {
      split({ x0: r.x0, y0: r.y0, x1: r.x1, y1: cut - 1 }, o);
      if (passage) carve({ kind: 'passage', x0: r.x0, y0: cut + 1, x1: r.x1, y1: cut + pw });
      split({ x0: r.x0, y0: cut + gapLen, x1: r.x1, y1: r.y1 }, o);
    }
  }

  const forced = []; // pairs of rooms that must have a doorway between them
  let start = null;
  let gate = null;
  let throne = null;
  const daylight = [];
  let court = null;
  let kitchen = null;

  if (role === 'ground') {
    // Courtyard along the bottom; the building above it.
    const G = g.ground;
    const cd = rng.range(G.courtyardDepth);
    court = carve({ kind: 'courtyard', x0: F.x0, y0: F.y1 - cd + 1, x1: F.x1, y1: F.y1 });
    const B = { x0: F.x0, y0: F.y0, x1: F.x1, y1: court.y0 - 2 };
    const bh = B.y1 - B.y0 + 1;
    const ed = Math.min(rng.range(G.entry.depth), bh - 5);
    // The dining hall runs up from the entry hall to the back wall, with a wing of rooms each side.
    const hw = Math.min(rng.range(G.dining.width), fw - 8);
    const hx0 = rng.int(B.x0 + 4, B.x1 - hw - 3);
    const dining = carve({ kind: 'hall', x0: hx0, y0: B.y0, x1: hx0 + hw - 1, y1: B.y1 - ed - 1 });
    const ew = Math.min(rng.range(G.entry.width), hw);
    let ex0 = dining.x0 + rng.int(0, hw - ew);
    let ex1 = ex0 + ew - 1;
    if (ex0 - dining.x0 < 4) ex0 = dining.x0; // no closet too thin beside it: the entry takes the space
    if (dining.x1 - ex1 < 4) ex1 = dining.x1;
    const entry = carve({ kind: 'entry', x0: ex0, y0: B.y1 - ed + 1, x1: ex1, y1: B.y1 });
    if (ex0 > dining.x0) split({ x0: dining.x0, y0: entry.y0, x1: ex0 - 2, y1: B.y1 });
    if (ex1 < dining.x1) split({ x0: ex1 + 2, y0: entry.y0, x1: dining.x1, y1: B.y1 });
    split({ x0: B.x0, y0: B.y0, x1: dining.x0 - 2, y1: B.y1 });
    split({ x0: dining.x1 + 2, y0: B.y0, x1: B.x1, y1: B.y1 });
    // The kitchen: the smallest room beside the dining hall.
    const beside = rooms.filter((r) => r.kind === 'room' && (r.x1 + 2 === dining.x0 || r.x0 - 2 === dining.x1) && r.y0 <= dining.y1 && r.y1 >= dining.y0);
    kitchen = beside.sort((a, b) => (a.x1 - a.x0 + 1) * (a.y1 - a.y0 + 1) - (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1))[0] ?? null;
    if (kitchen) kitchen.kind = 'kitchen';
    forced.push([court, entry], [entry, dining]);
    if (kitchen) forced.push([dining, kitchen]);
    // The gate: in the courtyard's outer wall, roughly facing the entry hall. You start in it.
    const gx = clamp(Math.round((entry.x0 + entry.x1) / 2) + rng.int(-2, 2), court.x0 + 6, court.x1 - 6);
    gate = [gx, F.y1 + 1];
    setCell(grid, gx, F.y1 + 1, 'floor');
    owner[(F.y1 + 1) * width + gx] = rooms.indexOf(court);
    start = gate;
    // Stables: stalls along the outer wall on the roomier side of the gate (one square wide, two deep).
    const left = [court.x0 + 4, gx - 3];
    const right = [gx + 3, court.x1 - 4];
    const [s0, s1] = left[1] - left[0] >= right[1] - right[0] ? left : right;
    for (let x = s0; x <= s1; x += 2) {
      for (let y = F.y1 - G.stallDepth + 1; y <= F.y1; y++) { setCell(grid, x, y, 'wall'); owner[y * width + x] = -1; }
    }
    // Daylight over the open courtyard (fully lit, Eric).
    const my = Math.round((court.y0 + court.y1) / 2) - 1;
    for (let x = court.x0 + Math.floor(G.daylightEvery / 2); x <= court.x1; x += G.daylightEvery) daylight.push({ x, y: my, source: G.light });
  } else if (role === 'main') {
    // Corridors two wide, running top to bottom, joined at alternate ends (a snake); rooms in the
    // bands between them. As many corridors as fit with bands at least bandMin wide.
    const M = g.main;
    const k = Math.max(1, Math.floor((fw - M.bandMin) / (M.bandMin + 4)));
    const avail = fw - 4 * k;
    const widths = Array.from({ length: k + 1 }, () => Math.floor(avail / (k + 1)));
    for (let i = 0; i < avail - widths.reduce((a, b) => a + b, 0); i++) widths[rng.int(0, k)] += 1;
    let x = F.x0;
    const corridors = [];
    const bands = [];
    widths.forEach((bw, i) => {
      bands.push({ x0: x, y0: F.y0, x1: x + bw - 1, y1: F.y1 });
      x += bw;
      if (i < k) { corridors.push(carve({ kind: 'corridor', x0: x + 1, y0: F.y0, x1: x + 2, y1: F.y1 })); x += 4; }
    });
    // Joins: between corridor i and i + 1, across band i + 1, at the bottom then the top (or the reverse).
    const firstAtBottom = rng.chance(0.5);
    for (let i = 0; i + 1 < corridors.length; i++) {
      const atBottom = (i % 2 === 0) === firstAtBottom;
      const y0 = atBottom ? F.y1 - 1 : F.y0;
      carve({ kind: 'corridor', x0: corridors[i].x1 + 1, y0, x1: corridors[i + 1].x0 - 1, y1: y0 + 1 });
      const band = bands[i + 1];
      if (atBottom) band.y1 = F.y1 - 3; else band.y0 = F.y0 + 3;
    }
    // Cross halls (Eric): now and then a band between two corridors has a hall (1-2 wide) across it
    // in place of a room, joining the corridors either side.
    const pieces = [];
    bands.forEach((b, i) => {
      const segs = [b];
      if (i > 0 && i < bands.length - 1) {
        for (let n = rng.range(M.cross.count); n > 0; n--) {
          const pw = rng.weighted(M.cross.width).value;
          const fit = segs.filter((sg) => sg.y1 - sg.y0 + 1 >= 2 * g.room.min + pw + 2);
          if (!fit.length) break;
          const sg = fit[rng.int(0, fit.length - 1)];
          const cut = rng.int(sg.y0 + g.room.min, sg.y1 - g.room.min - pw - 1); // the wall above the hall
          carve({ kind: 'corridor', x0: b.x0 - 1, y0: cut + 1, x1: b.x1 + 1, y1: cut + pw });
          segs.splice(segs.indexOf(sg), 1, { ...sg, y1: cut - 1 }, { ...sg, y0: cut + pw + 2 });
        }
      }
      pieces.push(...segs);
    });
    for (const b of pieces) split(b);
  } else if (role === 'rooms') {
    // A hallway (1-2 wide, Eric) right across the floor, up and down or side to side; rooms either
    // side open onto it.
    const R = g.rooms;
    const hw = rng.weighted(R.hallwayWidth).value;
    const hall = { made: false };
    if (rng.chance(R.acrossChance)) {
      const hy = rng.int(F.y0 + Math.round(fh * 0.35), F.y0 + Math.round(fh * 0.65) - hw + 1);
      carve({ kind: 'hallway', x0: F.x0, y0: hy, x1: F.x1, y1: hy + hw - 1 });
      split({ x0: F.x0, y0: F.y0, x1: F.x1, y1: hy - 2 }, { passages: true, hall });
      split({ x0: F.x0, y0: hy + hw + 1, x1: F.x1, y1: F.y1 }, { passages: true, hall });
    } else {
      const hx = rng.int(F.x0 + Math.round(fw * 0.35), F.x0 + Math.round(fw * 0.65) - hw + 1);
      carve({ kind: 'hallway', x0: hx, y0: F.y0, x1: hx + hw - 1, y1: F.y1 });
      split({ x0: F.x0, y0: F.y0, x1: hx - 2, y1: F.y1 }, { passages: true, hall });
      split({ x0: hx + hw + 1, y0: F.y0, x1: F.x1, y1: F.y1 }, { passages: true, hall });
    }
  } else {
    // Top: the boss's hall against the back wall, the size of the lair; rooms below and beside it.
    const lw = ctx.lair?.width ?? 11;
    const lh = Math.min(ctx.lair?.height ?? 9, fh - 4);
    const tx0 = clamp(F.x0 + Math.round((fw - lw) / 2) + rng.int(-1, 1), F.x0 + 4, F.x1 - lw - 3);
    throne = carve({ kind: 'throne', x0: tx0, y0: F.y0, x1: tx0 + lw - 1, y1: F.y0 + lh - 1 });
    split({ x0: F.x0, y0: F.y0, x1: tx0 - 2, y1: throne.y1 });
    split({ x0: throne.x1 + 2, y0: F.y0, x1: F.x1, y1: throne.y1 });
    if (throne.y1 + 2 <= F.y1) split({ x0: F.x0, y0: throne.y1 + 2, x1: F.x1, y1: F.y1 }, { passages: true });
  }

  // The four towers, each with its own walls, taking a bite out of the corner it stands on.
  const towers = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sy]) => {
    const cx = sx < 0 ? F.x0 : F.x1;
    const cy = sy < 0 ? F.y0 : F.y1;
    const x0 = sx < 0 ? cx - out : cx + out - T + 1;
    const y0 = sy < 0 ? cy - out : cy + out - T + 1;
    const r = { kind: 'tower', x0, y0, x1: x0 + T - 1, y1: y0 + T - 1 };
    for (let y = r.y0 - 1; y <= r.y1 + 1; y++) {
      for (let x = r.x0 - 1; x <= r.x1 + 1; x++) {
        if (gate && x === gate[0] && y === gate[1]) continue;
        setCell(grid, x, y, 'wall');
        owner[y * width + x] = -1;
      }
    }
    carve(r);
    r.corner = [sx < 0 ? r.x0 : r.x1, sy < 0 ? r.y0 : r.y1]; // the outermost square: stairs go here
    return r;
  });

  // Regions: connected open ground with every doorway shut. Scraps too small to be a room are filled.
  const regionOf = new Int32Array(width * height);
  const regions = [];
  const label = () => {
    regionOf.fill(-1);
    regions.length = 0;
    for (let i = 0; i < width * height; i++) {
      if (grid.cells[i] !== 'floor' || regionOf[i] >= 0) continue;
      const id = regions.length;
      const cells = [i];
      regionOf[i] = id;
      for (let h = 0; h < cells.length; h++) {
        const c = cells[h];
        for (const n of [c - 1, c + 1, c - width, c + width]) {
          if (grid.cells[n] === 'floor' && regionOf[n] < 0) { regionOf[n] = id; cells.push(n); }
        }
      }
      regions.push({ cells, room: rooms[owner[i]] ?? null });
    }
  };
  label();
  let filled = false;
  for (const r of regions) {
    if (r.cells.length >= g.minRegion || r.room?.kind === 'tower') continue;
    for (const c of r.cells) { grid.cells[c] = 'wall'; owner[c] = -1; }
    filled = true;
  }
  if (filled) label();
  const regionOfRoom = (room) => {
    const i = rooms.indexOf(room);
    for (let y = room.y0; y <= room.y1; y++) for (let x = room.x0; x <= room.x1; x++) if (owner[y * width + x] === i && regionOf[y * width + x] >= 0) return regionOf[y * width + x];
    return -1;
  };

  // Where a doorway can go: a wall square with two different regions on opposite sides, in a
  // straight stretch of wall (wall on its other two sides).
  const wall = (x, y) => getCell(grid, x, y) === 'wall';
  const pairs = new Map();
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      if (!wall(x, y)) continue;
      for (const [ax, ay, bx, by, px, py, qx, qy] of [[x - 1, y, x + 1, y, x, y - 1, x, y + 1], [x, y - 1, x, y + 1, x - 1, y, x + 1, y]]) {
        const a = getCell(grid, ax, ay) === 'floor' ? regionOf[ay * width + ax] : -1;
        const b = getCell(grid, bx, by) === 'floor' ? regionOf[by * width + bx] : -1;
        if (a < 0 || b < 0 || a === b || !wall(px, py) || !wall(qx, qy)) continue;
        const k = a < b ? `${a}|${b}` : `${b}|${a}`;
        if (!pairs.has(k)) pairs.set(k, { a: Math.min(a, b), b: Math.max(a, b), spots: [] });
        pairs.get(k).spots.push([x, y]);
      }
    }
  }
  const parent = regions.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const doors = [];
  const opened = new Set();
  const open = (p, middle = false) => {
    if (opened.has(p)) return;
    opened.add(p);
    const s = p.spots.length >= 3 ? p.spots.slice(1, -1) : p.spots;
    const [x, y] = middle ? s[Math.floor(s.length / 2)] : s[rng.int(0, s.length - 1)];
    setCell(grid, x, y, 'floor');
    doors.push([x, y]);
    parent[find(p.a)] = find(p.b);
    return [x, y];
  };
  const pairOf = (ra, rb) => pairs.get(ra < rb ? `${ra}|${rb}` : `${rb}|${ra}`);
  const order = [...pairs.values()].map((p) => ({ p, k: rng.next() })).sort((u, v) => u.k - v.k).map((u) => u.p);
  // 1. The doorways the plan needs (courtyard to entry hall to dining hall to kitchen): in the middle.
  for (const [ra, rb] of forced) { const p = pairOf(regionOfRoom(ra), regionOfRoom(rb)); if (p) open(p, true); }
  // 2. Rooms open onto the main hall (always) and the hallway (mostly).
  for (const p of order) {
    const kinds = [regions[p.a].room?.kind, regions[p.b].room?.kind];
    const chance = kinds.includes('corridor') ? g.corridorDoorChance : kinds.includes('hallway') ? g.hallwayDoorChance : 0;
    if (!chance || kinds.includes('tower') || !rng.chance(chance)) continue;
    const [dx, dy] = open(p);
    // A room between two corridors sometimes opens onto both (Eric): a second doorway, on its far wall.
    if (kinds.includes('corridor') && rng.chance(g.main.bothSides)) {
      const pick = p.spots.filter(([x, y]) => x !== dx && y !== dy && Math.abs(x - dx) + Math.abs(y - dy) >= 3); // another wall
      if (pick.length) { const [x, y] = pick[rng.int(0, pick.length - 1)]; setCell(grid, x, y, 'floor'); doors.push([x, y]); }
    }
  }
  // 3. Everything else joined up (a spanning tree in a random order), then a few loops. A tower has
  // one doorway; the courtyard opens only into the entry hall and its towers.
  const shut = (p) => regions[p.a].room === court || regions[p.b].room === court;
  for (const p of order) if (find(p.a) !== find(p.b) && !shut(p)) open(p);
  for (const p of order) if (find(p.a) !== find(p.b)) open(p); // anything the rule above left out
  for (const p of order) {
    const kinds = [regions[p.a].room?.kind, regions[p.b].room?.kind];
    if (!opened.has(p) && !kinds.includes('tower') && !shut(p) && rng.chance(g.loopChance)) open(p);
  }

  // Arrive in one tower, climb from another (opposite, usually). Floor 1: you come in at the gate and
  // the stairs are in the tower at the back farther from it. Top: arrive in a front tower.
  let exit = null;
  if (role === 'ground') {
    exit = Math.abs(towers[0].corner[0] - gate[0]) > Math.abs(towers[1].corner[0] - gate[0]) ? towers[0].corner : towers[1].corner;
  } else {
    const a = role === 'top' ? rng.int(2, 3) : rng.int(0, 3);
    start = towers[a].corner;
    if (role !== 'top') exit = towers[rng.chance(g.oppositeTower) ? 3 - a : (rng.chance(0.5) ? a ^ 1 : a ^ 2)].corner;
  }

  // Collapsed: walls knocked down, doors gone, holes in the roof.
  const C = ctx.variant === 'collapsed' ? g.collapsed : null;
  const crng = rng.fork('collapse');
  let hung = doors; // the doorways that get a door (floor-gen.js)
  const inThrone = (x, y) => throne && x >= throne.x0 - 1 && x <= throne.x1 + 1 && y >= throne.y0 - 1 && y <= throne.y1 + 1;
  if (C) {
    const inner = [...pairs.values()].filter((p) => regions[p.a].room?.kind !== 'tower' && regions[p.b].room?.kind !== 'tower' && p.spots.length >= 2);
    for (let i = crng.range(C.breaches); i > 0 && inner.length; i--) {
      const p = inner.splice(crng.int(0, inner.length - 1), 1)[0];
      const [sx, sy] = p.spots[crng.int(0, p.spots.length - 1)];
      const along = p.spots.filter(([x]) => x === sx);
      const line = (along.length > 1 ? along : p.spots.filter(([, y]) => y === sy)).sort((u, v) => u[0] - v[0] || u[1] - v[1]);
      const len = Math.min(crng.range(C.breachLength), line.length);
      const from = crng.int(0, line.length - len);
      for (const [x, y] of line.slice(from, from + len)) if (wall(x, y) && !inThrone(x, y)) setCell(grid, x, y, 'rubble');
    }
    hung = doors.filter(() => crng.chance(C.doorChance));
    const skyOk = (x, y) => getCell(grid, x, y) === 'floor' && !['tower', 'courtyard'].includes(rooms[owner[y * width + x]]?.kind) && !inThrone(x, y)
      && [start, exit].every((q) => !q || Math.max(Math.abs(q[0] - x), Math.abs(q[1] - y)) > 2);
    for (let i = crng.range(C.skyGaps); i > 0; i--) {
      const spots = [];
      for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) if (skyOk(x, y)) spots.push([x, y]);
      if (!spots.length) break;
      const [cx, cy] = spots[crng.int(0, spots.length - 1)];
      const r = crng.range(C.skyRadius);
      for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r + r && skyOk(x, y)) setCell(grid, x, y, 'sky-floor');
      daylight.push({ x: cx, y: cy, source: C.light });
    }
  }

  // Furnishing (props stand where they block nothing: in room corners and along walls next to them,
  // never beside a doorway, the start or the stairs).
  const keepClear = [...doors, start, exit].filter(Boolean);
  const clear = (x, y) => getCell(grid, x, y) === 'floor' && keepClear.every(([cx, cy]) => Math.max(Math.abs(cx - x), Math.abs(cy - y)) > 1);
  const nooks = (r) => {
    const out = [];
    for (const [x, y, dx, dy] of [[r.x0, r.y0, 1, 1], [r.x1, r.y0, -1, 1], [r.x0, r.y1, 1, -1], [r.x1, r.y1, -1, -1]]) {
      out.push([x, y]);
      if (r.x1 - r.x0 >= 3) out.push([x + dx, y]);
      if (r.y1 - r.y0 >= 3) out.push([x, y + dy]);
    }
    return out.filter(([x, y]) => clear(x, y) && owner[y * width + x] === rooms.indexOf(r));
  };
  const props = (r, n) => {
    const spots = nooks(r);
    for (let i = 0; i < n && spots.length; i++) {
      const [x, y] = spots.splice(rng.int(0, spots.length - 1), 1)[0];
      setCell(grid, x, y, rng.weighted(g.props).id);
    }
  };
  // Pillared halls (the dining hall, a hall on the upper floors): two rows of pillars, one square in
  // from the long walls, every pillarEvery squares, never beside a doorway.
  for (const r of rooms.filter((o) => o.kind === 'hall')) {
    const long = r.x1 - r.x0 >= r.y1 - r.y0;
    const [a0, a1] = long ? [r.x0, r.x1] : [r.y0, r.y1];
    const rows = long ? [r.y0 + 1, r.y1 - 1] : [r.x0 + 1, r.x1 - 1];
    for (let a = a0 + 1; a <= a1 - 1; a += g.pillarEvery) {
      for (const b of rows) {
        const [x, y] = long ? [a, b] : [b, a];
        const wallSide = long ? [x, b === r.y0 + 1 ? r.y0 - 1 : r.y1 + 1] : [b === r.x0 + 1 ? r.x0 - 1 : r.x1 + 1, y];
        if (wall(...wallSide) && clear(x, y)) setCell(grid, x, y, g.pillar);
      }
    }
  }
  if (kitchen) {
    const spots = nooks(kitchen);
    if (spots.length) { const [x, y] = spots.splice(rng.int(0, spots.length - 1), 1)[0]; setCell(grid, x, y, g.ground.hearth); }
    props(kitchen, rng.range(g.ground.kitchenProps));
  }
  const plain = rooms.filter((r) => r.kind === 'room' && r.x1 - r.x0 >= 2 && r.y1 - r.y0 >= 2);
  for (let i = rng.range(g.storerooms); i > 0 && plain.length; i--) {
    const r = plain.splice(rng.int(0, plain.length - 1), 1)[0];
    r.kind = 'storeroom';
    props(r, rng.range(g.storeroomProps));
  }
  if (court) {
    const ground = [];
    for (let y = court.y0; y <= court.y1; y++) for (let x = court.x0; x <= court.x1; x++) if (clear(x, y)) ground.push([x, y]);
    for (let i = rng.range(g.ground.rubble); i > 0 && ground.length; i--) {
      const [x, y] = ground.splice(rng.int(0, ground.length - 1), 1)[0];
      setCell(grid, x, y, 'rubble');
    }
  }
  // Lived in or left: a garrisoned keep has braziers in its halls and its holders' banners (ctx.banner,
  // boss-plan.js) in the big rooms and halls; a collapsed one has braziers lying toppled.
  const D = C ? g.collapsed.decor : g.garrisoned?.decor;
  if (D) {
    const drng = rng.fork('decor');
    const place = (kinds, n, cell) => {
      const spots = rooms.filter((r) => kinds.includes(r.kind)).flatMap(nooks).filter(([x, y]) => !inThrone(x, y));
      for (let i = n; i > 0 && spots.length; i--) {
        const [x, y] = spots.splice(drng.int(0, spots.length - 1), 1)[0];
        if (clear(x, y)) setCell(grid, x, y, cell);
      }
    };
    if (D.braziers) place(D.brazierRooms, drng.range(D.braziers), D.brazier);
    if (D.banners && ctx.banner) place(D.bannerRooms, drng.range(D.banners), ctx.banner);
  }
  // Collapsed: rubble and bones about, then heaps of fallen masonry where they cut nothing off.
  if (C) {
    const freeNow = () => {
      const out = [];
      for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) if (clear(x, y) && !inThrone(x, y)) out.push([x, y]);
      return out;
    };
    for (const [n, cell] of [[crng.range(C.rubble), 'rubble'], [crng.range(C.bones), 'bone-pile']]) {
      const free = freeNow();
      for (let i = n; i > 0 && free.length; i--) { const [x, y] = free.splice(crng.int(0, free.length - 1), 1)[0]; setCell(grid, x, y, cell); }
    }
    const walk = (i) => { const c = grid.cells[i]; return c != null && ctx.terrain?.[c] ? !ctx.terrain[c].blocksMove : c !== 'wall'; };
    const reachable = () => {
      const s0 = start[1] * width + start[0];
      const seen = new Uint8Array(width * height);
      const q = [s0];
      seen[s0] = 1;
      for (let h = 0; h < q.length; h++) {
        const c = q[h];
        for (const n of [c - 1, c + 1, c - width, c + width, c - width - 1, c - width + 1, c + width - 1, c + width + 1]) if (!seen[n] && walk(n)) { seen[n] = 1; q.push(n); }
      }
      return q.length;
    };
    for (let i = crng.range(C.heaps); i > 0; i--) {
      const free = freeNow();
      if (!free.length) break;
      const before = reachable();
      const blob = [free[crng.int(0, free.length - 1)]];
      const want = crng.range(C.heapSize);
      for (let t = 0; t < want * 4 && blob.length < want; t++) {
        const [bx, by] = blob[crng.int(0, blob.length - 1)];
        const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]][crng.int(0, 3)];
        const nx = bx + dx;
        const ny = by + dy;
        if (clear(nx, ny) && !inThrone(nx, ny) && !blob.some(([x, y]) => x === nx && y === ny)) blob.push([nx, ny]);
      }
      for (const [x, y] of blob) setCell(grid, x, y, 'rubble-heap');
      if (reachable() !== before - blob.length) for (const [x, y] of blob) setCell(grid, x, y, 'floor'); // it cut something off: not here
    }
  }
  const lairAt = throne ? [throne.x0 + Math.floor((throne.x1 - throne.x0 + 1) / 2), throne.y0 + Math.floor((throne.y1 - throne.y0 + 1) / 2)] : null;

  // Mirror at random, so the courtyard, the throne and the snake's ends face any way.
  const fx = rng.chance(0.5);
  const fy = rng.chance(0.5);
  const m = (p) => (p ? [fx ? width - 1 - p[0] : p[0], fy ? height - 1 - p[1] : p[1]] : p);
  if (fx || fy) {
    const cells = grid.cells.slice();
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const [mx, my] = m([x, y]); grid.cells[my * width + mx] = cells[y * width + x]; }
  }
  const mr = (r) => { const [ax, ay] = m([r.x0, r.y0]); const [bx, by] = m([r.x1, r.y1]); return { kind: r.kind, x0: Math.min(ax, bx), y0: Math.min(ay, by), x1: Math.max(ax, bx), y1: Math.max(ay, by) }; };
  return {
    grid,
    start: m(start),
    exit: m(exit),
    lairAt: m(lairAt),
    daylight: daylight.map((d) => { const [x, y] = m([d.x, d.y]); return { x, y, source: d.source }; }),
    rooms: rooms.map(mr),
    doors: hung.map(m),
  };
}
