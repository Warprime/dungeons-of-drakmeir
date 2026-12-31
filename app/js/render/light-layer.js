// Wall shadows (docs/light-water-plan.md B2, after The Heist's vision cones): the outline of where each light
// reaches, cast against the squares that block sight. Drawing only: the game still lights and shows whole
// squares (js/game/lighting.js); this shapes the light inside the squares it shows, and (spill, Eric
// 2026-12-24) lets it fall on remembered squares too, so light edges follow the walls' angles.
//
// Units are squares: square (x, y) covers x..x+1, y..y+1; a light sits in the middle of its square.

import { collectSources } from '../game/lighting.js?v=0.20.29';

// Distance along a ray from (ox, oy) in direction (dx, dy) to the first blocker, at most maxD.
// Blockers are rectangles [left, top, right, bottom] in squares.
function rayHit(ox, oy, dx, dy, maxD, blockers) {
  const invX = dx !== 0 ? 1 / dx : 1e12;
  const invY = dy !== 0 ? 1 / dy : 1e12;
  let best = maxD;
  for (const [bx, by, bx1, by1] of blockers) {
    let t0x = (bx - ox) * invX; let t1x = (bx1 - ox) * invX;
    if (t0x > t1x) { const t = t0x; t0x = t1x; t1x = t; }
    let t0y = (by - oy) * invY; let t1y = (by1 - oy) * invY;
    if (t0y > t1y) { const t = t0y; t0y = t1y; t1y = t; }
    const enter = Math.max(t0x, t0y); const exit = Math.min(t1x, t1y);
    if (enter > exit || exit < 0 || enter >= best) continue;
    best = Math.max(0, enter);
  }
  return best;
}

// The lit outline round a light at (ox, oy) reaching r squares: points in squares, in angle order.
// Rays: a sweep every stepDeg, plus one at each blocker corner and a hair either side of it, so the outline
// follows the corners exactly and doesn't flicker as the light moves (The Heist's gatherConeRays).
// rim: how far a ray goes on into the wall it hits (the lit edge of a wall face). isBlocker(x, y): the
// square stops light. The light's own square never does (a torch in a doorway).
// rects(x0, y0, x1, y1), if given: the blockers over those squares as rectangles (the wall art's own outline,
// wallRects); else every blocking square is one. A rectangle round the light itself never blocks it.
export function lightOutline(ox, oy, r, isBlocker, stepDeg = 3, rim = 0, rects = null) {
  if (rects) return artOutline(ox, oy, r, rects, stepDeg, rim, isBlocker);
  const blockers = [];
  const sx = Math.floor(ox); const sy = Math.floor(oy);
  const R = Math.ceil(r) + 1;
  for (let y = sy - R; y <= sy + R; y++) {
    for (let x = sx - R; x <= sx + R; x++) {
      if ((x !== sx || y !== sy) && isBlocker(x, y)) blockers.push([x, y, x + 1, y + 1]);
    }
  }
  const angles = [];
  const steps = Math.ceil(360 / stepDeg);
  for (let i = 0; i < steps; i++) angles.push((i / steps) * Math.PI * 2 - Math.PI);
  const EPS = 0.0005;
  const r2 = (r + 1.5) * (r + 1.5);
  for (const [bx, by, bx1, by1] of blockers) {
    for (const [cx, cy] of [[bx, by], [bx1, by], [bx, by1], [bx1, by1]]) {
      const dx = cx - ox; const dy = cy - oy;
      if (dx * dx + dy * dy > r2) continue;
      const a = Math.atan2(dy, dx);
      angles.push(a - EPS, a, a + EPS);
    }
  }
  angles.sort((p, q) => p - q);
  const pts = [];
  let last = -Infinity;
  for (const a of angles) {
    if (a - last < EPS / 2) continue;
    last = a;
    const dx = Math.cos(a); const dy = Math.sin(a);
    const d = rayHit(ox, oy, dx, dy, r, blockers);
    const reach = d < r ? Math.min(r, d + rim) : d;
    pts.push([ox + dx * reach, oy + dy * reach]);
  }
  return pts;
}

// The wall art's outline as rectangles over squares x0..x1, y0..y1 (light stops where the rock is drawn, not at
// the map squares: the dual-grid pieces sit half a square off and their rims hang into floor squares).
// pieceAt(i, j) -> { sheet, col, row } | null (walls.js); casters: data/wall-casters.json (tools/wall_casters.py);
// otherBlocker(x, y): a square that stops light but isn't drawn as rock (a closed door), one whole rectangle.
// Rock deep inside rock (a full piece with full pieces all round) is left out unless all: no ray reaches it.
const pieceRectsCache = new Map();
function pieceRects(casters, piece) {
  const k = `${piece.sheet}:${piece.row}:${piece.col}`;
  let out = pieceRectsCache.get(k);
  if (out) return out;
  const N = casters.cells; const rows = casters.sheets?.[piece.sheet]?.[piece.row]?.[piece.col];
  out = { rects: [], full: false };
  if (rows) {
    const full = (1 << N) - 1;
    out.full = rows.every((m) => m === full);
    const open = []; // runs carried down from the row above: { a, b, y0 }
    const close = (run, y1) => out.rects.push([run.a / N, run.y0 / N, run.b / N, y1 / N]);
    for (let y = 0; y <= N; y++) {
      const runs = [];
      const m = y < N ? rows[y] : 0;
      for (let x = 0; x < N;) {
        if (!(m >> x & 1)) { x++; continue; }
        let b = x; while (b < N && (m >> b & 1)) b++;
        runs.push({ a: x, b }); x = b;
      }
      const next = [];
      for (const run of runs) {
        const same = open.findIndex((o) => o.a === run.a && o.b === run.b);
        if (same >= 0) next.push(open.splice(same, 1)[0]); else next.push({ ...run, y0: y });
      }
      for (const o of open) close(o, y);
      open.length = 0; open.push(...next);
    }
  }
  pieceRectsCache.set(k, out);
  return out;
}
export function wallRects(x0, y0, x1, y1, pieceAt, casters, otherBlocker, all = false) {
  const out = [];
  const W = x1 - x0 + 3; // pieces x0-1 .. x1+1 (and y), plus a ring round them for the interior test
  const grid = new Array(W * (y1 - y0 + 3));
  const at = (i, j) => {
    if (i < x0 - 2 || j < y0 - 2 || i > x1 || j > y1) { const p = pieceAt(i, j); return p ? pieceRects(casters, p) : null; }
    const n = (j - y0 + 2) * W + (i - x0 + 2);
    if (grid[n] === undefined) { const p = pieceAt(i, j); grid[n] = p ? pieceRects(casters, p) : null; }
    return grid[n];
  };
  for (let j = y0 - 1; j <= y1; j++) {
    for (let i = x0 - 1; i <= x1; i++) {
      const pr = at(i, j);
      if (!pr || !pr.rects.length) continue;
      if (!all && pr.full && at(i - 1, j)?.full && at(i + 1, j)?.full && at(i, j - 1)?.full && at(i, j + 1)?.full) continue;
      for (const [a, b, c, d] of pr.rects) out.push([i + 0.5 + a, j + 0.5 + b, i + 0.5 + c, j + 0.5 + d]);
    }
  }
  if (otherBlocker) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (otherBlocker(x, y)) out.push([x, y, x + 1, y + 1]);
  }
  return out;
}

// lightOutline against the wall art: the rectangles (all on an eighth-square grid) are painted into a fine grid
// round the light; rays step through it cell by cell, and the extra corner rays go only to the outline's real
// corners (not the seams between rectangles), so the many small shapes stay cheap.
const ART_N = 8;
let artGrid = new Uint8Array(0);
function artOutline(ox, oy, r, rects, stepDeg, rim, isBlocker = null) {
  const N = ART_N;
  const sx = Math.floor(ox); const sy = Math.floor(oy);
  const R = Math.ceil(r) + 1;
  const gx0 = sx - R - 1; const gy0 = sy - R - 1; // grid covers squares gx0 .. gx0 + S
  const S = 2 * R + 3; const G = S * N;
  if (artGrid.length < G * G) artGrid = new Uint8Array(G * G); else artGrid.fill(0, 0, G * G);
  const grid = artGrid;
  for (const [a, b, c, d] of rects(sx - R, sy - R, sx + R, sy + R)) {
    if (ox > a && ox < c && oy > b && oy < d) continue; // round the light itself: never blocks it
    const i0 = Math.max(0, Math.round((a - gx0) * N)); const i1 = Math.min(G, Math.round((c - gx0) * N));
    const j0 = Math.max(0, Math.round((b - gy0) * N)); const j1 = Math.min(G, Math.round((d - gy0) * N));
    for (let j = j0; j < j1; j++) grid.fill(1, j * G + i0, j * G + i1);
  }
  // Only rock drawn inside squares that block counts: rims and faces hanging over floor squares are looks
  // (else a light beside a wall cast diagonal shadows along it, Eric 2026-12-24). The art still shapes the
  // rock's own squares (a pillar's shadow starts at the pillar as drawn).
  if (isBlocker) {
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        if (isBlocker(gx0 + x, gy0 + y)) continue;
        for (let j = y * N; j < (y + 1) * N; j++) grid.fill(0, j * G + x * N, j * G + (x + 1) * N);
      }
    }
  }
  // Rock drawn inside the light's own square (rims and drips hanging over it; the light sits where four pieces
  // meet) never blocks it, as with squares: else a hero under a ledge or in a narrow passage lit almost nothing.
  for (let j = (sy - gy0) * N; j < (sy - gy0 + 1) * N; j++) grid.fill(0, j * G + (sx - gx0) * N, j * G + (sx - gx0 + 1) * N);
  const filled = (i, j) => i < 0 || j < 0 || i >= G || j >= G || grid[j * G + i] === 1;
  const px = (ox - gx0) * N; const py = (oy - gy0) * N; const maxT = r * N;
  // Distance (grid cells) to the first filled cell along (dx, dy), at most maxT.
  const march = (dx, dy) => {
    let i = Math.floor(px); let j = Math.floor(py);
    const stepX = dx > 0 ? 1 : -1; const stepY = dy > 0 ? 1 : -1;
    const tdx = dx !== 0 ? Math.abs(1 / dx) : Infinity; const tdy = dy !== 0 ? Math.abs(1 / dy) : Infinity;
    let tx = dx !== 0 ? (dx > 0 ? i + 1 - px : px - i) * tdx : Infinity;
    let ty = dy !== 0 ? (dy > 0 ? j + 1 - py : py - j) * tdy : Infinity;
    for (;;) {
      let t;
      if (tx < ty) { t = tx; tx += tdx; i += stepX; } else { t = ty; ty += tdy; j += stepY; }
      if (t >= maxT) return maxT;
      if (filled(i, j)) return t;
    }
  };
  const angles = [];
  const steps = Math.ceil(360 / stepDeg);
  for (let i = 0; i < steps; i++) angles.push((i / steps) * Math.PI * 2 - Math.PI);
  const EPS = 0.0005;
  const r2 = (r + 1.5) * (r + 1.5) * N * N;
  for (let j = 1; j < G; j++) {
    for (let i = 1; i < G; i++) {
      const a = grid[(j - 1) * G + i - 1]; const b = grid[(j - 1) * G + i]; const c = grid[j * G + i - 1]; const d = grid[j * G + i];
      const n = a + b + c + d;
      if (n === 0 || n === 4 || (n === 2 && a !== d)) continue; // open, solid, or a straight edge
      const dx = i - px; const dy = j - py;
      if (dx * dx + dy * dy > r2) continue;
      const ang = Math.atan2(dy, dx);
      angles.push(ang - EPS, ang, ang + EPS);
    }
  }
  angles.sort((p, q) => p - q);
  const pts = [];
  let last = -Infinity;
  for (const ang of angles) {
    if (ang - last < EPS / 2) continue;
    last = ang;
    const dx = Math.cos(ang); const dy = Math.sin(ang);
    const d = march(dx, dy) / N;
    const reach = d < r ? Math.min(r, d + rim) : d;
    pts.push([ox + dx * reach, oy + dy * reach]);
  }
  return pts;
}

const hexRgb = (hex) => { const n = parseInt((hex ?? '#ffffff').slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

// The lights to shade with this turn, from the game's own list (lighting.js collectSources, with the fires the
// game lit this turn, state.fireLights: Eric 2026-12-29, fires cast shadows too; only the config.light.shadowFires
// brightest, the rest light their squares unshaded). A creature's light only counts while you see the creature,
// so a shadow never gives away something unseen; fixed lights (braziers, fungus, daylight, dropped torches,
// fires) once their square is known.
// lightData: { defs: data.lightSources, config: data.config.light }.
export function collectLights(state, lightData, isMagic, seenNow, seenEver) {
  if (!lightData?.defs || !state?.player) return [];
  const cfg = lightData.config ?? {};
  const out = [];
  const fires = (state.fireLights ?? []).filter((f) => f.def?.glow > 0 && seenEver(f.x, f.y))
    .sort((a, b) => b.def.glow * (b.def.intensity ?? 1) - a.def.glow * (a.def.intensity ?? 1) || a.y - b.y || a.x - b.x)
    .slice(0, cfg.shadowFires ?? 0);
  for (const s of collectSources(state, lightData.defs, fires, isMagic)) {
    const def = s.def;
    if (!def?.glow) continue;
    const fixed = s.owner === 'ground' || s.owner === 'terrain' || s.owner === 'fire';
    if (s.owner !== 'player' && !(fixed ? seenEver(s.x, s.y) : seenNow(s.x, s.y))) continue;
    const r = Math.min(cfg.maxRadius ?? 8, def.glow);
    const cone = def.shape === 'cone' && s.facing
      ? { a: Math.atan2(s.facing[1], s.facing[0]), half: ((def.coneDegrees ?? 90) / 2) * (Math.PI / 180) } : null;
    out.push({ ox: s.x + 0.5, oy: s.y + 0.5, sx: s.x, sy: s.y, r, cone, intensity: def.intensity ?? 1,
      falloff: def.falloff ?? cfg.falloffExponent ?? 1.8, rgb: hexRgb(def.color), tint: def.tint ?? 1 });
  }
  return out;
}

// Light from l at distance d squares (lighting.js's formula), 0 past its reach.
const amount = (l, d) => (d > l.r ? 0 : l.intensity * Math.pow(Math.max(0, 1 - d / (l.r + 1)), l.falloff));
function inCone(l, x, y) {
  if (!l.cone || (x === l.sx && y === l.sy)) return true;
  let diff = Math.abs(Math.atan2(y - l.sy, x - l.sx) - l.cone.a);
  if (diff > Math.PI) diff = 2 * Math.PI - diff;
  return diff <= l.cone.half;
}

// The lights' sum on square (x, y) as if seen (for a remembered square): { L, rgb, tint }, by square centre.
export function spillAt(lights, x, y) {
  let L = 0; const rgb = [0, 0, 0]; let tint = 0;
  for (const l of lights) {
    const a = amount(l, Math.hypot(x - l.sx, y - l.sy));
    if (a <= 0 || !inCone(l, x, y)) continue;
    L += a; tint += l.tint * a;
    for (let i = 0; i < 3; i++) rgb[i] += l.rgb[i] * a;
  }
  if (L <= 0) return null;
  return { L, rgb: rgb.map((c) => Math.round(c / L)), tint: tint / L };
}

// Shadows and lit sides for every light over the squares on screen, all lights together:
// - each light's rays give where it reaches; per pixel, the light shown now loses what the walls block of
//   these lights (but keeps at least what does reach, plus light from elsewhere: fire, dark vision), and is
//   darkened to match (smooth light's darkness = memoryDarkness x (1 - light)). So a spot in the hero's shadow
//   but in daylight keeps the daylight (Eric 2026-12-24), and shadows never stack past remembered darkness;
// - where a light's rays reach is lit look.lighter x its light, in its colour (screen blend).
// The rock as drawn keeps the game's light. Layers are look.perSquare pixels a square, scaled up smoothly.
// o: { camera, tile, x0, y0, x1, y1, seen(x, y), isBlocker(x, y), lights, memoryDarkness, spill, rects, cache,
//      outlines, darkGrid }.
// darkGrid: the smooth light's darkness per square { data, W, H, ox, oy } (map-layer.js drawSmoothLight), what
// is on screen now; without it only the lit sides are drawn.
// cache: an object the caller empties whenever the map changes ({}); while it holds this view's layers they
// are only drawn again, not rebuilt (the map is redrawn every frame while a fire fades: renderer map-layer.js).
// outlines: a Map the caller keeps for the floor: each light's outline (and the rock round it), reused while the
// light stays put and the squares round it block the same (a brazier's or fungus's outline is made once).
// rects(x0, y0, x1, y1, all) (wallRects over those squares), when the walls are drawn as dual-grid art: light
// stops at the art's outline.
// hero: [x, y] and sightR (squares), when look.sight is on: the sight shadow. Shadows are what you can't see
// (Eric 2026-12-25: they stopped where your light ended), so rays from the hero out to sightR, against the same
// outlines, mark what you see from where you stand; everything else on screen is drawn at least look.sightDarkness
// dark, however it is lit, and no light's lit side shows there (the drawn rock by the game's sight, per square).
// Drawing only: the game's sight is as before.
let shadowCanvas = null; let boostCanvas = null; let work = null; let flagCanvas = null; let sightCanvas = null; let rockSeen = null; let rockCanvas = null;
const canvasOf = (c, w, h) => { c ??= document.createElement('canvas'); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } return c; };
export function drawShadows(ctx, look, o) {
  const hero = look?.sight !== false && o.hero ? o.hero : null;
  if (!look?.on || (!o.lights?.length && !hero)) return;
  const P = look.perSquare ?? 16;
  const { x0, y0, x1, y1 } = o;
  const W = (x1 - x0 + 1) * P; const H = (y1 - y0 + 1) * P;
  const view = `${x0},${y0},${x1},${y1}`;
  if (o.cache?.view === view && shadowCanvas) { if (o.cache.drew) compose(ctx, o); return; }
  if (o.cache) { o.cache.view = view; o.cache.drew = false; }
  shadowCanvas = canvasOf(shadowCanvas, W, H); boostCanvas = canvasOf(boostCanvas, W, H); work = canvasOf(work, W, H);
  const S = shadowCanvas.getContext('2d'); const B = boostCanvas.getContext('2d'); const T = work.getContext('2d');
  for (const C of [S, B]) { C.globalCompositeOperation = 'source-over'; C.clearRect(0, 0, W, H); }
  const shading = []; // per light: its box and how to draw where the walls block it (the blocked layer, below)
  const m = o.memoryDarkness ?? 0.78;
  const lighter = look.lighter ?? 0.3;
  const STOPS = 8;
  // The squares shadows may darken: seen (not by dark vision alone), lit or spilled on, not rock deep in rock.
  const usable = (x, y) => {
    const s = o.seen(x, y);
    if (!s || s.grey || (!s.visible && !o.spill)) return false;
    if (o.isBlocker(x, y) && (!o.rects || (o.isBlocker(x - 1, y) && o.isBlocker(x + 1, y) && o.isBlocker(x, y - 1) && o.isBlocker(x, y + 1)))) return false;
    return true;
  };
  const allArt = [];
  let drew = false;
  for (const l of o.lights) {
    const lx0 = Math.max(x0, Math.floor(l.ox - l.r - 1)); const ly0 = Math.max(y0, Math.floor(l.oy - l.r - 1));
    const lx1 = Math.min(x1, Math.floor(l.ox + l.r + 1)); const ly1 = Math.min(y1, Math.floor(l.oy + l.r + 1));
    if (lx1 < lx0 || ly1 < ly0) continue;
    const cx = (l.ox - x0) * P; const cy = (l.oy - y0) * P; const R = (l.r + 1) * P;
    // Falloff as gradient stops (the light's own curve, sampled).
    const gradOf = (colorFor) => {
      const g = T.createRadialGradient(cx, cy, 0, cx, cy, R);
      for (let k = 0; k <= STOPS; k++) { const t = k / STOPS; g.addColorStop(t, colorFor(Math.max(0, amount(l, t * (l.r + 1) - 1e-9)))); }
      return g;
    };
    const cells = [];
    for (let y = ly0; y <= ly1; y++) for (let x = lx0; x <= lx1; x++) if (usable(x, y)) cells.push(x, y);
    if (!cells.length) continue;
    const { outline, art } = outlineFor(l, o, look.stepDeg ?? 3, 0);
    if (art) allArt.push(art);
    const bx = (lx0 - x0) * P; const by = (ly0 - y0) * P; const bw = (lx1 - lx0 + 1) * P; const bh = (ly1 - ly0 + 1) * P;
    const squares = (C) => { C.beginPath(); for (let i = 0; i < cells.length; i += 2) C.rect((cells[i] - x0) * P, (cells[i + 1] - y0) * P, P, P); };
    // T: the light's gradient over its usable squares, kept to where its rays reach (and its beam).
    const reachOf = (grad, rays = true) => {
      T.globalCompositeOperation = 'source-over';
      T.clearRect(bx, by, bw, bh);
      squares(T); T.fillStyle = '#000'; T.fill();
      T.globalCompositeOperation = 'source-in';
      T.fillStyle = grad; T.fillRect(bx, by, bw, bh);
      T.globalCompositeOperation = 'destination-in';
      if (rays) {
        T.beginPath();
        outline.forEach(([px, py], i) => { const X = (px - x0) * P; const Y = (py - y0) * P; if (i) T.lineTo(X, Y); else T.moveTo(X, Y); });
        T.closePath(); T.fill();
      }
      if (l.cone) { T.beginPath(); T.moveTo(cx, cy); T.arc(cx, cy, R, l.cone.a - l.cone.half, l.cone.a + l.cone.half); T.closePath(); T.fill(); }
      T.globalCompositeOperation = 'source-over';
    };
    // 1. Where the walls block it (drawn below, each light in its own strip of the blocked layer).
    shading.push({ l, bx, by, bw, bh, cx, cy, R, squares, outline, art });
    // 2. Its lit side, in its colour.
    if (lighter > 0) {
      const [r, g, b] = l.rgb;
      reachOf(gradOf((c) => `rgba(${r},${g},${b},${Math.min(1, lighter * Math.min(1, c))})`));
      B.globalCompositeOperation = 'lighter';
      B.drawImage(work, bx, by, bw, bh, bx, by, bw, bh);
    }
    drew = true;
  }
  const sight = hero ? outlineFor({ ox: hero[0] + 0.5, oy: hero[1] + 0.5, r: (o.sightR ?? 12) - 0.5 }, o, look.stepDeg ?? 3, 0) : null;
  const sd = Math.max(m, look.sightDarkness ?? m); // out of sight: at least this dark
  if (!drew && !sight) return;
  // The rock as drawn keeps the game's light: neither darkened nor lit up.
  B.globalCompositeOperation = 'destination-out'; B.fillStyle = '#000';
  for (const art of allArt) for (const [a, b, c, d] of art) B.fillRect((a - x0) * P, (b - y0) * P, (c - a) * P, (d - b) * P);
  B.globalCompositeOperation = 'source-over';
  // The sight mask: white where the hero sees. The rock as drawn follows the game's sight, square by square
  // (rays stop at its face, and a face can be a square tall): seen squares' rock keeps the game's light.
  let inSight = null;
  if (sight) {
    sightCanvas = canvasOf(sightCanvas, W, H);
    const M = sightCanvas.getContext('2d', { willReadFrequently: true }); // read back below
    M.globalCompositeOperation = 'source-over'; M.clearRect(0, 0, W, H);
    M.beginPath();
    sight.outline.forEach(([px, py], i) => { const X = (px - x0) * P; const Y = (py - y0) * P; if (i) M.lineTo(X, Y); else M.moveTo(X, Y); });
    M.closePath(); M.fillStyle = '#fff'; M.fill();
    // The rock: its pixels, kept to the seen squares blended smoothly (one pixel a square, stretched like the
    // smooth light), so a rock mass half seen fades instead of going dark in square steps.
    const cols = x1 - x0 + 1; const rows = y1 - y0 + 1;
    rockSeen = canvasOf(rockSeen, cols, rows); rockCanvas = canvasOf(rockCanvas, W, H);
    const vis = new ImageData(cols, rows);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (o.seen(x, y)?.visible) vis.data[((y - y0) * cols + (x - x0)) * 4 + 3] = 255;
    rockSeen.getContext('2d').putImageData(vis, 0, 0);
    const RC = rockCanvas.getContext('2d');
    RC.globalCompositeOperation = 'source-over'; RC.clearRect(0, 0, W, H); RC.fillStyle = '#fff';
    for (const art of [sight.art, ...allArt]) if (art) for (const [a, b, c, d] of art) RC.fillRect((a - x0) * P, (b - y0) * P, (c - a) * P, (d - b) * P);
    RC.globalCompositeOperation = 'destination-in'; RC.imageSmoothingEnabled = true; RC.imageSmoothingQuality = 'low';
    RC.drawImage(rockSeen, 0, 0, W, H);
    M.drawImage(rockCanvas, 0, 0);
    inSight = M.getImageData(0, 0, W, H).data;
    B.globalCompositeOperation = 'destination-in'; B.drawImage(sightCanvas, 0, 0); B.globalCompositeOperation = 'source-over';
    drew = true;
  }
  // 3. The shadow: per pixel, darken to what the light that reaches it allows.
  const grid = o.darkGrid;
  if (grid) {
    // Light a square has from elsewhere (lights not shaded here: fire, dark vision), by square like the grid.
    const extra = new Float32Array(grid.W * grid.H);
    for (let j = 0; j < grid.H; j++) {
      for (let i = 0; i < grid.W; i++) {
        const x = grid.ox + i; const y = grid.oy + j;
        const s = o.seen(x, y);
        if (!s?.visible || s.grey) continue;
        extra[j * grid.W + i] = Math.max(0, Math.min(1, s.light) - (spillAt(o.lights, x, y)?.L ?? 0));
      }
    }
    const sample = (arr, gx, gy) => { // bilinear, like the smooth light's upscale (square centres)
      const i0 = Math.max(0, Math.min(grid.W - 1, Math.floor(gx))); const j0 = Math.max(0, Math.min(grid.H - 1, Math.floor(gy)));
      const i1 = Math.min(grid.W - 1, i0 + 1); const j1 = Math.min(grid.H - 1, j0 + 1);
      const fx = Math.max(0, Math.min(1, gx - i0)); const fy = Math.max(0, Math.min(1, gy - j0));
      const top = arr[j0 * grid.W + i0] * (1 - fx) + arr[j0 * grid.W + i1] * fx;
      const bot = arr[j1 * grid.W + i0] * (1 - fx) + arr[j1 * grid.W + i1] * fx;
      return top * (1 - fy) + bot * fy;
    };
    // The blocked layer: one strip per light (its box), white where it would shine (its squares, its beam,
    // not the drawn rock) but its rays don't reach. Separate strips keep soft edges exact where lights overlap
    // (one layer with a bit per light garbled the bits at soft edges: dotted rings, Eric 2026-12-24).
    const FW = Math.max(1, ...shading.map((t) => t.bw)); const FH = Math.max(1, shading.reduce((n, t) => n + t.bh, 0));
    flagCanvas = canvasOf(flagCanvas, FW, FH);
    const F = flagCanvas.getContext('2d', { willReadFrequently: true }); // read back below: kept on the CPU
    F.globalCompositeOperation = 'source-over'; F.clearRect(0, 0, FW, FH);
    let off = 0;
    for (const t of shading) {
      t.off = off;
      F.save();
      F.beginPath(); F.rect(0, off, t.bw, t.bh); F.clip();
      F.translate(-t.bx, off - t.by);
      const { l } = t;
      if (l.cone) { F.beginPath(); F.moveTo(t.cx, t.cy); F.arc(t.cx, t.cy, t.R, l.cone.a - l.cone.half, l.cone.a + l.cone.half); F.closePath(); F.clip(); }
      t.squares(F); F.clip();
      F.beginPath(); F.rect(t.bx, t.by, t.bw, t.bh);
      t.outline.forEach(([px, py], i) => { const X = (px - x0) * P; const Y = (py - y0) * P; if (i) F.lineTo(X, Y); else F.moveTo(X, Y); });
      F.closePath();
      F.fillStyle = '#fff'; F.fill('evenodd'); // the box outside the light's outline
      if (t.art) { F.globalCompositeOperation = 'destination-out'; for (const [a, b, c, d] of t.art) F.fillRect((a - x0) * P, (b - y0) * P, (c - a) * P, (d - b) * P); }
      F.restore();
      off += t.bh;
    }
    const cover = F.getImageData(0, 0, FW, FH).data;
    // Each light's amount by squared distance, as a table.
    const LUT = 256;
    const blocked = new Float32Array(W * H); const reached = new Float32Array(W * H);
    // Two passes: what each light loses where it's blocked (most pixels aren't: skipped on the cover), then,
    // only at those pixels, what the lights still bring there.
    const tables = shading.map((t) => {
      const { l } = t; const R2 = (l.r + 1) * (l.r + 1); const lut = new Float32Array(LUT + 1);
      for (let k = 0; k <= LUT; k++) lut[k] = Math.max(0, amount(l, Math.sqrt((k / LUT) * R2)));
      return { R2, kk: LUT / R2, lut };
    });
    const amountAt = (t, tab, dx, dy) => {
      const d2 = dx * dx + dy * dy;
      if (d2 > tab.R2) return 0;
      const { l } = t;
      if (l.cone && d2 > 0.25) { let diff = Math.abs(Math.atan2(dy, dx) - l.cone.a); if (diff > Math.PI) diff = 2 * Math.PI - diff; if (diff > l.cone.half) return 0; }
      return tab.lut[(d2 * tab.kk) | 0];
    };
    for (let pass = 0; pass < 2; pass++) {
      shading.forEach((t, n) => {
        const { l } = t; const tab = tables[n];
        for (let j = 0; j < t.bh; j++) {
          const py = t.by + j; const dy = y0 + (py + 0.5) / P - l.oy; const row = (t.off + j) * FW;
          for (let i = 0; i < t.bw; i++) {
            const c = cover[(row + i) * 4 + 3];
            const q = py * W + t.bx + i;
            if (pass === 0 ? c === 0 : blocked[q] <= 0.002 || c === 255) continue;
            const v = amountAt(t, tab, x0 + (t.bx + i + 0.5) / P - l.ox, dy);
            if (pass === 0) blocked[q] += (v * c) / 255; else reached[q] += (v * (255 - c)) / 255;
          }
        }
      });
    }
    const out = S.createImageData(W, H); const od = out.data;
    for (let py = 0; py < H; py++) {
      const gy = y0 + (py + 0.5) / P - grid.oy - 0.5;
      for (let px = 0; px < W; px++) {
        const q = py * W + px;
        const bl = blocked[q];
        const unseen = inSight ? 1 - inSight[q * 4 + 3] / 255 : 0; // how far outside the hero's sight
        if (bl <= 0.002 && unseen <= 0.002) continue; // nothing blocked or out of sight here: nothing to darken
        const gx = x0 + (px + 0.5) / P - grid.ox - 0.5;
        const now = sample(grid.data, gx, gy);
        let want = now;
        if (bl > 0.002) {
          // The light shown now, less what the walls block of these lights; but never less than what does reach
          // (the game may have left a light out of a square already).
          const lightHere = Math.min(1, Math.max(reached[q] + sample(extra, gx, gy), (m > 0 ? 1 - now / m : 1) - bl));
          want = m * (1 - lightHere);
        }
        if (unseen > 0.002) want += (Math.max(want, sd) - want) * unseen; // out of sight: one darkness, to the screen's edge
        if (want <= now) continue;
        od[q * 4 + 3] = Math.round(Math.min(0.95, 1 - (1 - want) / (1 - now)) * 255);
      }
    }
    S.putImageData(out, 0, 0);
  }
  if (o.cache) o.cache.drew = true;
  compose(ctx, o);
}
// Where the lights reveal never-seen squares at the edge of what you've seen (Eric 2026-12-24: the unexplored
// darkness's edge follows the light, not whole squares): each light's outline, filled out to its reach (the
// game lights squares whose middles are within it, so the edge between lit and unlit squares runs at about
// reach + half a square) with a soft rim, kept to what the hero could see (rays from the hero, sightR squares).
// Drawn as alpha on C, scale pixels a square, square (ox, oy) at C's top left. Drawing only: the game still
// counts those squares unseen. o: { lights, isBlocker, rects, outlines, stepDeg, hero: [x, y], sightR }.
export function drawReveal(C, o, scale, ox, oy) {
  C.globalCompositeOperation = 'source-over';
  C.clearRect(0, 0, C.canvas.width, C.canvas.height);
  if (!o.lights?.length || !o.hero) return;
  const path = (outline) => {
    C.beginPath();
    outline.forEach(([px, py], i) => { const X = (px - ox) * scale; const Y = (py - oy) * scale; if (i) C.lineTo(X, Y); else C.moveTo(X, Y); });
    C.closePath();
  };
  C.globalCompositeOperation = 'lighter';
  for (const l of o.lights) {
    const cx = (l.ox - ox) * scale; const cy = (l.oy - oy) * scale; const R = (l.r + 1) * scale;
    const g = C.createRadialGradient(cx, cy, 0, cx, cy, R);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(Math.min(1, (l.r + 0.2) / (l.r + 1)), 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    C.save();
    if (l.cone) { C.beginPath(); C.moveTo(cx, cy); C.arc(cx, cy, R, l.cone.a - l.cone.half, l.cone.a + l.cone.half); C.closePath(); C.clip(); }
    path(outlineFor(l, o, o.stepDeg ?? 3, 0).outline);
    C.fillStyle = g; C.fill();
    C.restore();
  }
  const [hx, hy] = o.hero;
  C.globalCompositeOperation = 'destination-in';
  path(outlineFor({ ox: hx + 0.5, oy: hy + 0.5, r: (o.sightR ?? 8) - 1 }, o, o.stepDeg ?? 3, 0).outline);
  C.fillStyle = '#000'; C.fill();
  C.globalCompositeOperation = 'source-over';
}

// A light's outline and the wall art's rectangles round it, from o.outlines when nothing round it changed.
function outlineFor(l, o, stepDeg, rim) {
  const r = l.r + 1;
  const sx = Math.floor(l.ox); const sy = Math.floor(l.oy); const R = Math.ceil(r) + 1;
  let sig = '';
  for (let y = sy - R - 1; y <= sy + R + 1; y++) for (let x = sx - R - 1; x <= sx + R + 1; x++) sig += o.isBlocker(x, y) ? '1' : '0';
  const k = `${l.ox},${l.oy},${r},${rim},${stepDeg},${o.rects ? 1 : 0}`;
  const hit = o.outlines?.get(k);
  if (hit && hit.sig === sig) return hit;
  const art = o.rects ? o.rects(sx - R, sy - R, sx + R, sy + R, true) : null;
  const outline = lightOutline(l.ox, l.oy, r, o.isBlocker, stepDeg, rim, art ? () => art : null);
  const out = { sig, outline, art };
  if (o.outlines) { if (o.outlines.size > 300) o.outlines.clear(); o.outlines.set(k, out); }
  return out;
}

function compose(ctx, o) {
  const { x0, y0, x1, y1 } = o;
  const dx = o.camera.originX + x0 * o.tile; const dy = o.camera.originY + y0 * o.tile;
  const dw = (x1 - x0 + 1) * o.tile; const dh = (y1 - y0 + 1) * o.tile;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.globalCompositeOperation = 'screen';
  ctx.drawImage(boostCanvas, dx, dy, dw, dh);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.drawImage(shadowCanvas, dx, dy, dw, dh);
  ctx.restore();
}
