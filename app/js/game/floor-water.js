// Water on a floor: a simple height map, rivers that run downhill (cutting through rock if they
// must), low ground that floods, waterfalls from the floor above and sinkholes to the floor below,
// goblin bridges, and a last pass that makes sure deep water never cuts any ground off.
// Settings: dungeon.water (see docs/balance.md §15). The run-wide plan: water-plan.js.
// Deterministic: everything comes from the rng passed in.

import { hypot, sin, cos } from '../core/exact-math.js?v=0.19.42';
import { getCell, setCell, key, DIRS_8 } from './grid.js?v=0.19.42';

const DIRS_4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
// Plain ground that water may cover (never stairs, braziers, chests, camp pieces...).
const COVERABLE = new Set(['floor', 'wet-floor', 'rubble', 'glowing-fungus', 'scorched-floor']);

// ---------- Height ----------

// Smooth value noise (0..1) on a coarse lattice, tilted one way so water has somewhere to go.
export function makeElevation(width, height, rng, s) {
  const cell = s.cell;
  const lw = Math.ceil(width / cell) + 2;
  const lh = Math.ceil(height / cell) + 2;
  const lattice = Array.from({ length: lw * lh }, () => rng.next());
  const angle = rng.next() * Math.PI * 2;
  const [tx, ty] = [cos(angle), sin(angle)];
  const smooth = (t) => t * t * (3 - 2 * t);
  const out = new Float32Array(width * height);
  let lo = Infinity;
  let hi = -Infinity;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const gx = x / cell;
      const gy = y / cell;
      const ix = Math.floor(gx);
      const iy = Math.floor(gy);
      const fx = smooth(gx - ix);
      const fy = smooth(gy - iy);
      const at = (a, b) => lattice[(iy + b) * lw + ix + a];
      const top = at(0, 0) + (at(1, 0) - at(0, 0)) * fx;
      const bottom = at(0, 1) + (at(1, 1) - at(0, 1)) * fx;
      const tilt = ((x / width - 0.5) * tx + (y / height - 0.5) * ty) * s.tilt;
      const v = top + (bottom - top) * fy + tilt;
      out[y * width + x] = v;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) / (hi - lo || 1);
  return out;
}

// ---------- Helpers ----------

const depthOf = (depths, cell) => depths.indexOf(cell); // -1 = not water
const inside = (grid, x, y) => x >= 1 && y >= 1 && x <= grid.width - 2 && y <= grid.height - 2;

// Deepen a tile to depths[d] (never makes water shallower, never covers special terrain).
function wet(grid, depths, x, y, d, reserved, rock = false) {
  if (!inside(grid, x, y) || reserved.has(key(x, y))) return;
  const cell = getCell(grid, x, y);
  if (cell === 'wall' ? !rock : !COVERABLE.has(cell) && depthOf(depths, cell) < 0) return;
  if (depthOf(depths, cell) >= d) return;
  setCell(grid, x, y, depths[d]);
}

// Dry ground next to water becomes wet floor.
function wetBanks(grid, depths) {
  const water = (x, y) => depthOf(depths, getCell(grid, x, y)) >= 1;
  for (let y = 1; y < grid.height - 1; y++) {
    for (let x = 1; x < grid.width - 1; x++) {
      if (getCell(grid, x, y) !== 'floor') continue;
      if (DIRS_8.some(([dx, dy]) => water(x + dx, y + dy))) setCell(grid, x, y, depths[0]);
    }
  }
}

// A tiny binary heap for path searches.
function heap() {
  const a = [];
  return {
    get size() { return a.length; },
    push(item) {
      a.push(item);
      for (let i = a.length - 1; i > 0;) {
        const p = (i - 1) >> 1;
        if (a[p][0] <= a[i][0]) break;
        [a[p], a[i]] = [a[i], a[p]];
        i = p;
      }
    },
    pop() {
      const top = a[0];
      const last = a.pop();
      if (a.length) {
        a[0] = last;
        for (let i = 0; ;) {
          const l = i * 2 + 1;
          const r = l + 1;
          let m = i;
          if (l < a.length && a[l][0] < a[m][0]) m = l;
          if (r < a.length && a[r][0] < a[m][0]) m = r;
          if (m === i) break;
          [a[m], a[i]] = [a[i], a[m]];
          i = m;
        }
      }
      return top;
    },
  };
}

// ---------- Rivers ----------

// The river's course from `from` to `to`: cheapest path that prefers going downhill, prefers
// open ground over rock, and wanders a little (noise). 4-way steps, so the channel is continuous.
function riverCourse(grid, elev, noise, from, to, c, reserved) {
  const w = grid.width;
  const idx = (x, y) => y * w + x;
  const cost = new Float64Array(w * grid.height).fill(Infinity); // 64-bit: costs are compared with what was pushed
  const prev = new Int32Array(w * grid.height).fill(-1);
  const open = heap();
  cost[idx(...from)] = 0;
  open.push([0, from[0], from[1]]);
  const goal = idx(...to);
  while (open.size) {
    const [d, x, y] = open.pop();
    const i = idx(x, y);
    if (d > cost[i]) continue;
    if (i === goal) break;
    for (const [dx, dy] of DIRS_4) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inside(grid, nx, ny) || reserved.has(key(nx, ny))) continue;
      const n = idx(nx, ny);
      const uphill = Math.max(0, elev[n] - elev[i]) * c.uphillCost;
      const rock = getCell(grid, nx, ny) === 'wall' ? c.rockCost : 0;
      const nd = d + 1 + uphill + rock + noise[n] * c.meander;
      if (nd < cost[n]) { cost[n] = nd; prev[n] = i; open.push([nd, nx, ny]); }
    }
  }
  if (prev[goal] < 0 && goal !== idx(...from)) return [];
  const path = [];
  for (let i = goal; i >= 0; i = prev[i]) path.push([i % w, Math.floor(i / w)]);
  return path.reverse();
}

// Paint a river along its course: its width wanders between the river's limits; each width has
// its own depth profile across the channel (dungeon.water.river.profiles).
function paintRiver(grid, depths, rng, path, c, reserved) {
  let width = rng.range(c.startWidth ?? c.width);
  for (let i = 0; i < path.length; i++) {
    if (rng.chance(c.widthChange)) width = Math.max(c.width[0], Math.min(c.width[1], width + (rng.chance(0.5) ? 1 : -1)));
    const [x, y] = path[i];
    const [nx, ny] = path[Math.min(i + 1, path.length - 1)];
    const [px, py] = path[Math.max(i - 1, 0)];
    const [ax, ay] = [nx - px, ny - py]; // flow direction
    const [sx, sy] = ax !== 0 && ay !== 0 ? [0, 0] : [Math.sign(ay), Math.sign(ax)]; // across the flow
    const profile = c.profiles[String(width)];
    const first = -Math.floor((profile.length - 1) / 2);
    profile.forEach((cell, k) => {
      const o = first + k;
      wet(grid, depths, x + sx * o, y + sy * o, depthOf(depths, cell), reserved, true);
    });
  }
}

// The highest point along the map's edge (a little randomised): where a river comes in.
function edgePoint(grid, elev, rng, highest, avoid = null) {
  const pts = [];
  for (let x = 1; x < grid.width - 1; x++) pts.push([x, 1], [x, grid.height - 2]);
  for (let y = 2; y < grid.height - 2; y++) pts.push([1, y], [grid.width - 2, y]);
  const far = avoid ? pts.filter(([x, y]) => hypot(x - avoid[0], y - avoid[1]) > (grid.width + grid.height) / 3) : pts;
  const ranked = (far.length ? far : pts).sort((a, b) => elev[a[1] * grid.width + a[0]] - elev[b[1] * grid.width + b[0]]);
  if (highest) ranked.reverse();
  return rng.pick(ranked.slice(0, 6));
}

// The lowest open ground: where water collects.
function lowestGround(grid, elev, reserved) {
  let best = null;
  for (let y = 1; y < grid.height - 1; y++) {
    for (let x = 1; x < grid.width - 1; x++) {
      if (!COVERABLE.has(getCell(grid, x, y)) || reserved.has(key(x, y))) continue;
      if (!best || elev[y * grid.width + x] < elev[best[1] * grid.width + best[0]]) best = [x, y];
    }
  }
  return best;
}

// Clear a small chamber around a point (for a waterfall's plunge pool, or a sinkhole).
function hollow(grid, x, y, radius) {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (hypot(dx, dy) <= radius + 0.5 && inside(grid, x + dx, y + dy) && getCell(grid, x + dx, y + dy) === 'wall') setCell(grid, x + dx, y + dy, 'floor');
    }
  }
}

// A waterfall or sinkhole can land inside solid rock: dig the shortest passage from it to the
// floor's open ground, so you can always get there (rivers like to follow it, too).
function tunnel(grid, from, isGround) {
  const w = grid.width;
  const prev = new Map([[from[1] * w + from[0], -1]]);
  const queue = [from];
  let end = -1;
  while (queue.length && end < 0) {
    const [x, y] = queue.shift();
    for (const [dx, dy] of DIRS_4) {
      const nx = x + dx;
      const ny = y + dy;
      const i = ny * w + nx;
      if (!inside(grid, nx, ny) || prev.has(i)) continue;
      prev.set(i, y * w + x);
      if (isGround.has(i)) { end = i; break; }
      queue.push([nx, ny]);
    }
  }
  for (let i = end; i >= 0; i = prev.get(i)) if (grid.cells[i] === 'wall') grid.cells[i] = 'floor';
}

// The nearest spot to p whose surroundings (radius r) are clear of reserved tiles.
function awayFrom(grid, [px, py], r, reserved) {
  const clear = (x, y) => {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (reserved.has(key(x + dx, y + dy))) return false;
    return x - r >= 1 && y - r >= 1 && x + r <= grid.width - 2 && y + r <= grid.height - 2;
  };
  for (let ring = 0; ring < Math.max(grid.width, grid.height); ring++) {
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) === ring && clear(px + dx, py + dy)) return [px + dx, py + dy];
      }
    }
  }
  return [px, py];
}

// ---------- Flooding ----------

// Flood shares are measured on the floor's walkable ground (river channels cut through rock don't count).
const groundTiles = (grid, terrain) => grid.cells.map((c, i) => (c && !terrain[c].blocksMove ? i : -1)).filter((i) => i >= 0);
const waterOn = (grid, depths, ground) => ground.filter((i) => depthOf(depths, grid.cells[i]) >= 1).length;

// Raise the water until `target` tiles are under water: the lowest open ground floods first,
// so the deepest water lies in the hollows and the edges stay shallow.
function flood(grid, elev, depths, target, steps, reserved, ground) {
  const have = waterOn(grid, depths, ground);
  if (target <= have) return;
  const dry = [];
  for (let y = 1; y < grid.height - 1; y++) {
    for (let x = 1; x < grid.width - 1; x++) {
      if (COVERABLE.has(getCell(grid, x, y)) && !reserved.has(key(x, y))) dry.push([x, y, elev[y * grid.width + x]]);
    }
  }
  dry.sort((a, b) => a[2] - b[2]);
  const n = Math.min(dry.length, target - have);
  if (!n) return;
  const level = dry[n - 1][2];
  for (let i = 0; i < n; i++) {
    const [x, y, e] = dry[i];
    let d = 1; // steps[d] = how far under the water line depth d starts
    while (d + 1 < steps.length && level - e >= steps[d + 1]) d++;
    wet(grid, depths, x, y, d, reserved);
  }
}

// A river can run its whole length through solid rock without touching the floor: nobody would
// ever see it, so that water goes back to rock.
function dropHidden(grid, terrain, depths, start) {
  const open = (x, y) => { const c = getCell(grid, x, y); return c && (!terrain[c].blocksMove || depthOf(depths, c) >= 0 || terrain[c].waterDepth !== undefined); };
  const seen = new Set([key(...start)]);
  const queue = [start];
  while (queue.length) {
    const [x, y] = queue.shift();
    for (const [dx, dy] of DIRS_8) {
      const k = key(x + dx, y + dy);
      if (!seen.has(k) && open(x + dx, y + dy)) { seen.add(k); queue.push([x + dx, y + dy]); }
    }
  }
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      if (depthOf(depths, getCell(grid, x, y)) >= 1 && !seen.has(key(x, y))) setCell(grid, x, y, 'wall');
    }
  }
}

// ---------- Bridges ----------

// Goblin bridges: short straight spans across a river (it carries on beside them on both sides), dry
// ground at both ends, over its banks and at least one square you can't wade. They go where they save the longest walk round (the middle
// of a long stretch of river, not its tip), at least c.minDetour steps. Burnable (terrain): a burnt
// one leaves deep water, so a span that would then cut ground off is never built.
function placeBridges(grid, terrain, depths, rng, c, start) {
  const deepFrom = depthOf(depths, c.over);
  const water = (x, y) => depthOf(depths, getCell(grid, x, y)) >= 1; // wet floor is still ground
  const isDeep = (x, y) => depthOf(depths, getCell(grid, x, y)) >= deepFrom;
  const land = (x, y) => COVERABLE.has(getCell(grid, x, y));
  const walk = (cl) => cl && cl !== c.terrain && (!terrain[cl].blocksMove || !!terrain[cl].hp);
  const spans = [];
  for (let y = 1; y < grid.height - 1; y++) {
    for (let x = 1; x < grid.width - 1; x++) {
      if (!land(x, y)) continue;
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        let n = 1;
        let deep = false;
        while (n <= c.maxLength && water(x + dx * n, y + dy * n)) {
          if (isDeep(x + dx * n, y + dy * n)) deep = true;
          n++;
        }
        // Across the river: it carries on beside every square of the span, on both sides.
        const across = (k) => water(x + dx * k + dy, y + dy * k + dx) && water(x + dx * k - dy, y + dy * k - dx);
        const length = n - 1;
        if (deep && length <= c.maxLength && land(x + dx * n, y + dy * n) && Array.from({ length }, (_, k) => k + 1).every(across)) spans.push({ x, y, dx, dy, length });
      }
    }
  }
  // Steps from one end to the other on foot (no swimming, no other bridges); Infinity if there's no way.
  const detour = (s) => {
    const goal = key(s.x + s.dx * (s.length + 1), s.y + s.dy * (s.length + 1));
    const seen = new Map([[key(s.x, s.y), 0]]);
    const queue = [[s.x, s.y]];
    while (queue.length) {
      const [x, y] = queue.shift();
      const d = seen.get(key(x, y));
      for (const [ddx, ddy] of DIRS_8) {
        const k = key(x + ddx, y + ddy);
        if (seen.has(k) || !walk(getCell(grid, x + ddx, y + ddy))) continue;
        if (k === goal) return d + 1;
        seen.set(k, d + 1);
        queue.push([x + ddx, y + ddy]);
      }
    }
    return Infinity;
  };
  // Ground reached from the start on foot, with these squares counted as deep water (the bridge burnt).
  const reach = (gone) => {
    const seen = new Set([key(...start)]);
    const queue = [start];
    while (queue.length) {
      const [x, y] = queue.shift();
      for (const [dx, dy] of DIRS_8) {
        const k = key(x + dx, y + dy);
        if (!seen.has(k) && !gone.has(k) && walk(getCell(grid, x + dx, y + dy))) { seen.add(k); queue.push([x + dx, y + dy]); }
      }
    }
    return seen;
  };
  // How far the river runs on past the span on its shorter side (from its middle square): the middle of
  // the river goes first, then the longest walk round.
  const centred = (s) => {
    const m = Math.ceil(s.length / 2);
    const [mx, my] = [s.x + s.dx * m, s.y + s.dy * m];
    const run = (sx, sy) => { let n = 0; while (n < 30 && water(mx + sx * (n + 1), my + sy * (n + 1))) n++; return n; };
    return Math.min(run(s.dy, s.dx), run(-s.dy, -s.dx));
  };
  for (const s of spans) { s.detour = detour(s); s.centred = centred(s); }
  const best = spans.filter((s) => s.detour >= c.minDetour && s.detour < Infinity)
    .sort((a, b) => b.centred - a.centred || b.detour - a.detour || a.y - b.y || a.x - b.x);
  const before = reach(new Set());
  const placed = [];
  for (let i = rng.range(c.count); i > 0;) {
    const s = best.shift();
    if (!s) break;
    const mid = (p) => [p.x + p.dx * (p.length + 1) / 2, p.y + p.dy * (p.length + 1) / 2];
    if (placed.some((p) => hypot(mid(p)[0] - mid(s)[0], mid(p)[1] - mid(s)[1]) < c.spacing)) continue;
    const cells = Array.from({ length: s.length }, (_, k) => [s.x + s.dx * (k + 1), s.y + s.dy * (k + 1)]);
    const gone = new Set(cells.map(([x, y]) => key(x, y)));
    const after = reach(gone);
    if ([...before].some((k) => !gone.has(k) && !after.has(k))) continue; // burnt, it would cut ground off
    for (const [x, y] of cells) setCell(grid, x, y, c.terrain);
    placed.push(s);
    i--;
  }
  return placed.length;
}

// ---------- No ground cut off ----------

// Every bit of dry ground must be reachable from the start without swimming and without bridges
// (they burn). Wherever deep water cuts ground off, the shortest crossing becomes a ford.
// Barricades count as passable: you can break them.
export function ensureReachable(grid, terrain, start, ford, deep, bridge) {
  const walk = (c) => c && c !== bridge && (!terrain[c].blocksMove || !!terrain[c].hp);
  const given = new Set(); // ground that can't be reached even by water (shouldn't happen)
  let fords = 0;
  for (let guard = 0; guard < 60; guard++) {
    const reached = new Map([[key(...start), null]]);
    const queue = [start];
    while (queue.length) {
      const [x, y] = queue.shift();
      for (const [dx, dy] of DIRS_8) {
        const k = key(x + dx, y + dy);
        if (!reached.has(k) && walk(getCell(grid, x + dx, y + dy))) { reached.set(k, null); queue.push([x + dx, y + dy]); }
      }
    }
    const cut = [];
    for (let y = 0; y < grid.height; y++) for (let x = 0; x < grid.width; x++) if (walk(getCell(grid, x, y)) && !reached.has(key(x, y)) && !given.has(key(x, y))) cut.push([x, y]);
    if (!cut.length) return fords;
    // Shortest way from reached ground to cut-off ground, allowed through deep water.
    const from = new Map();
    const q = [...reached.keys()].map((k) => k.split(',').map(Number));
    for (const [x, y] of q) from.set(key(x, y), null);
    const cutSet = new Set(cut.map(([x, y]) => key(x, y)));
    let end = null;
    while (q.length && !end) {
      const [x, y] = q.shift();
      for (const [dx, dy] of DIRS_8) {
        const nx = x + dx;
        const ny = y + dy;
        const k = key(nx, ny);
        const c = getCell(grid, nx, ny);
        if (from.has(k) || !c || !(deep.has(c) || walk(c))) continue;
        from.set(k, key(x, y));
        if (cutSet.has(k)) { end = k; break; }
        q.push([nx, ny]);
      }
    }
    if (!end) { for (const [x, y] of cut) given.add(key(x, y)); continue; }
    for (let k = from.get(end); k; k = from.get(k)) {
      const [x, y] = k.split(',').map(Number);
      if (deep.has(getCell(grid, x, y))) { setCell(grid, x, y, ford); fords++; }
    }
  }
  return fords;
}

// ---------- One floor ----------

// plan: this floor's entry from water-plan.js. reserved: tiles water must not cover (the start,
// the stairs, the boss lair). Returns what was made, for the floor and for tests.
export function applyWater(grid, terrain, elev, rng, cfg, plan, reserved, start) {
  const depths = cfg.depths;
  const made = { rivers: 0, waterfalls: [], sinkholes: [], bridges: 0 };
  if (!plan) return made;
  const noise = Float32Array.from({ length: elev.length }, () => rng.next());
  const ground = groundTiles(grid, terrain);

  // Waterfalls first (where the floor above drains into this one), then the sinkhole to the floor below.
  // Either one steps aside if it would land on the start, the stairs or the lair.
  const fall = plan.waterfalls.map((p) => awayFrom(grid, p, cfg.waterfall.radius + 1, reserved));
  const sink = plan.sinks.map((p) => awayFrom(grid, p, cfg.sinkhole.radius + 1, reserved));
  plan = { ...plan, waterfalls: fall, sinks: sink };
  const isGround = new Set(ground);
  for (const [x, y] of plan.waterfalls) {
    hollow(grid, x, y, cfg.waterfall.radius);
    tunnel(grid, [x, y], isGround);
    setCell(grid, x, y, cfg.waterfall.terrain);
    made.waterfalls.push([x, y]);
  }
  for (const [x, y] of plan.sinks) {
    hollow(grid, x, y, cfg.sinkhole.radius);
    tunnel(grid, [x, y], isGround);
    made.sinkholes.push([x, y]);
  }

  // Where each river comes from, and where it goes: the first one to the sinkhole (if this floor
  // has one), the rest to the low ground (if this floor floods) or out the far edge.
  const sources = [...plan.waterfalls];
  if (plan.edgeRiver) sources.push(edgePoint(grid, elev, rng, true));
  const sinks = [...plan.sinks];
  for (const from of sources) {
    let to = sinks.shift();
    if (!to) to = plan.floodPct > 0 ? lowestGround(grid, elev, reserved) : edgePoint(grid, elev, rng, false, from);
    if (!to) continue;
    const course = riverCourse(grid, elev, noise, from, to, cfg.river, reserved);
    paintRiver(grid, depths, rng, course.slice(1), cfg.river, reserved);
    made.rivers++;
  }
  // A sinkhole with no river feeding it: a stream from the low ground (where this floor's lake
  // will form) down into it.
  for (const to of sinks) {
    const from = lowestGround(grid, elev, reserved);
    if (!from) continue;
    paintRiver(grid, depths, rng, riverCourse(grid, elev, noise, from, to, cfg.river, reserved).slice(1), cfg.river, reserved);
    made.rivers++;
  }
  for (const [x, y] of plan.waterfalls) for (const [dx, dy] of DIRS_8) wet(grid, depths, x + dx, y + dy, depthOf(depths, cfg.waterfall.pool), reserved);
  for (const [x, y] of plan.sinks) {
    for (const [dx, dy] of DIRS_8) wet(grid, depths, x + dx, y + dy, depthOf(depths, cfg.sinkhole.pool), reserved, true);
    setCell(grid, x, y, cfg.sinkhole.terrain);
  }

  // Flood the low ground up to this floor's share of water.
  const target = Math.round(ground.length * Math.min(plan.floodPct, cfg.maxFloodPercent) / 100);
  flood(grid, elev, depths, target, cfg.lakeDepthSteps, reserved, ground);
  dropHidden(grid, terrain, depths, start);
  wetBanks(grid, depths);
  made.waterPct = Math.round(100 * waterOn(grid, depths, ground) / ground.length);
  return made;
}

// After the floor's other features: fords wherever deep water would cut ground off, then bridges.
export function finishWater(grid, terrain, rng, cfg, start, roster) {
  const c = cfg.bridges;
  const builders = !c?.needsRoster || roster.some((r) => c.needsRoster.includes(r.id));
  const deep = new Set(cfg.depths.filter((d) => terrain[d]?.blocksMove)); // swimmable, so a ford can go there
  const fords = ensureReachable(grid, terrain, start, cfg.ford, deep, c?.terrain);
  // Bridges only after the fords, and only over water you can't wade: burnt, they leave the
  // floor exactly as it was, and it was already fully connected without them.
  const bridges = c && builders ? placeBridges(grid, terrain, cfg.depths, rng, c, start) : 0;
  return { bridges, fords };
}
