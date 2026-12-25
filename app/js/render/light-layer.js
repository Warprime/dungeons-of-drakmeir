// Wall shadows (docs/light-water-plan.md B2, after The Heist's vision cones): the outline of where each light
// reaches, cast against the squares that block sight. Drawing only: the game still lights and shows whole
// squares (js/game/lighting.js); this shapes the light inside the squares it shows, and (spill, Eric
// 2026-12-24) lets it fall on remembered squares too, so light edges follow the walls' angles.
//
// Units are squares: square (x, y) covers x..x+1, y..y+1; a light sits in the middle of its square.

import { collectSources } from '../game/lighting.js?v=0.19.99';

// Distance along a ray from (ox, oy) in direction (dx, dy) to the first blocking square, at most maxD.
function rayHit(ox, oy, dx, dy, maxD, blockers) {
  const invX = dx !== 0 ? 1 / dx : 1e12;
  const invY = dy !== 0 ? 1 / dy : 1e12;
  let best = maxD;
  for (const [bx, by] of blockers) {
    let t0x = (bx - ox) * invX; let t1x = (bx + 1 - ox) * invX;
    if (t0x > t1x) { const t = t0x; t0x = t1x; t1x = t; }
    let t0y = (by - oy) * invY; let t1y = (by + 1 - oy) * invY;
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
export function lightOutline(ox, oy, r, isBlocker, stepDeg = 3, rim = 0) {
  const blockers = [];
  const sx = Math.floor(ox); const sy = Math.floor(oy);
  const R = Math.ceil(r) + 1;
  for (let y = sy - R; y <= sy + R; y++) {
    for (let x = sx - R; x <= sx + R; x++) {
      if ((x !== sx || y !== sy) && isBlocker(x, y)) blockers.push([x, y]);
    }
  }
  const angles = [];
  const steps = Math.ceil(360 / stepDeg);
  for (let i = 0; i < steps; i++) angles.push((i / steps) * Math.PI * 2 - Math.PI);
  const EPS = 0.0005;
  const r2 = (r + 1.5) * (r + 1.5);
  for (const [bx, by] of blockers) {
    for (const [cx, cy] of [[bx, by], [bx + 1, by], [bx, by + 1], [bx + 1, by + 1]]) {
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

const hexRgb = (hex) => { const n = parseInt((hex ?? '#ffffff').slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

// The lights to shade with this turn, from the game's own list (lighting.js collectSources; burning squares
// are left out). A creature's light only counts while you see the creature, so a shadow never gives away
// something unseen; fixed lights (braziers, fungus, daylight, dropped torches) once their square is known.
// lightData: { defs: data.lightSources, config: data.config.light }.
export function collectLights(state, lightData, isMagic, seenNow, seenEver) {
  if (!lightData?.defs || !state?.player) return [];
  const cfg = lightData.config ?? {};
  const out = [];
  for (const s of collectSources(state, lightData.defs, [], isMagic)) {
    const def = s.def;
    if (!def?.glow) continue;
    const fixed = s.owner === 'ground' || s.owner === 'terrain';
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

// Shadows and lit sides for every light over the squares on screen. For each light, inside its reach:
// - what its rays can't reach is darkened by look.darker x its light there (visible squares), or back to plain
//   remembered darkness (remembered squares the light spilled onto);
// - what they do reach is lit look.lighter x its light, in the light's colour (screen blend).
// look.walls: 'lit' (walls keep the game's light) or 'rim' (walls dark except a look.rim-square edge where the
// light meets them). Each light's layers are drawn at look.perSquare pixels a square and scaled up smoothly.
// o: { camera, tile, x0, y0, x1, y1, seen(x, y), isBlocker(x, y), lights, memoryDarkness, spill }.
let shadowCanvas = null; let boostCanvas = null; let work = null;
const canvasOf = (c, w, h) => { c ??= document.createElement('canvas'); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } return c; };
export function drawShadows(ctx, look, o) {
  if (!look?.on || !o.lights?.length) return;
  const P = look.perSquare ?? 16;
  const { x0, y0, x1, y1 } = o;
  const W = (x1 - x0 + 1) * P; const H = (y1 - y0 + 1) * P;
  shadowCanvas = canvasOf(shadowCanvas, W, H); boostCanvas = canvasOf(boostCanvas, W, H); work = canvasOf(work, W, H);
  const S = shadowCanvas.getContext('2d'); const B = boostCanvas.getContext('2d'); const T = work.getContext('2d');
  S.clearRect(0, 0, W, H); B.clearRect(0, 0, W, H);
  const m = o.memoryDarkness ?? 0.78;
  const darker = look.darker ?? 0.6; const lighter = look.lighter ?? 0.3;
  const rimWalls = look.walls === 'rim';
  const rim = rimWalls ? look.rim ?? 0.2 : 0;
  const STOPS = 8;
  let drew = false;
  for (const l of o.lights) {
    const lx0 = Math.max(x0, Math.floor(l.ox - l.r - 1)); const ly0 = Math.max(y0, Math.floor(l.oy - l.r - 1));
    const lx1 = Math.min(x1, Math.floor(l.ox + l.r + 1)); const ly1 = Math.min(y1, Math.floor(l.oy + l.r + 1));
    if (lx1 < lx0 || ly1 < ly0) continue;
    const cx = (l.ox - x0) * P; const cy = (l.oy - y0) * P; const R = (l.r + 1) * P;
    // Falloff as gradient stops (the light's own curve, sampled).
    const gradOf = (alphaFor) => {
      const g = T.createRadialGradient(cx, cy, 0, cx, cy, R);
      for (let k = 0; k <= STOPS; k++) { const t = k / STOPS; g.addColorStop(t, alphaFor(Math.min(1, amount(l, t * (l.r + 1) - 1e-9)))); }
      return g;
    };
    const gVisible = gradOf((c) => `rgba(0,0,0,${Math.min(0.95, darker * c)})`);
    const gRemembered = gradOf((c) => { const ds = m * (1 - c); return `rgba(0,0,0,${Math.max(0, (m - ds) / (1 - ds))})`; });
    const gWall = gradOf((c) => `rgba(0,0,0,${Math.min(0.95, (look.wallDarker ?? 0.85) * c)})`);
    const [r, g, b] = l.rgb;
    const gLit = gradOf((c) => `rgba(${r},${g},${b},${Math.min(1, lighter * c)})`);
    const wedge = () => { // a cone light's beam
      T.beginPath(); T.moveTo(cx, cy);
      T.arc(cx, cy, R, l.cone.a - l.cone.half, l.cone.a + l.cone.half); T.closePath();
    };
    const outline = lightOutline(l.ox, l.oy, l.r + 1, o.isBlocker, look.stepDeg ?? 3, rim);
    const polygon = () => {
      T.beginPath();
      outline.forEach(([px, py], i) => { const X = (px - x0) * P; const Y = (py - y0) * P; if (i) T.lineTo(X, Y); else T.moveTo(X, Y); });
      T.closePath();
    };
    // 1. Shadow: the light's squares, minus where its rays reach.
    T.globalCompositeOperation = 'source-over';
    T.clearRect(0, 0, W, H);
    T.save();
    if (l.cone) { wedge(); T.clip(); }
    let any = false;
    for (let y = ly0; y <= ly1; y++) {
      for (let x = lx0; x <= lx1; x++) {
        const s = o.seen(x, y);
        if (!s || s.grey) continue;
        const wall = o.isBlocker(x, y);
        if (wall && !rimWalls) continue; // walls keep their own light
        if (wall) T.fillStyle = gWall;
        else if (s.visible) T.fillStyle = gVisible;
        else if (o.spill) T.fillStyle = gRemembered;
        else continue;
        T.fillRect((x - x0) * P, (y - y0) * P, P, P);
        any = true;
      }
    }
    T.restore();
    if (!any) continue;
    T.globalCompositeOperation = 'destination-out';
    T.fillStyle = '#000';
    polygon(); T.fill();
    S.drawImage(work, 0, 0);
    // 2. Lit side: the same squares in the light's colour, kept to where its rays reach.
    if (lighter > 0) {
      T.globalCompositeOperation = 'source-over';
      T.clearRect(0, 0, W, H);
      T.fillStyle = gLit;
      for (let y = ly0; y <= ly1; y++) {
        for (let x = lx0; x <= lx1; x++) {
          const s = o.seen(x, y);
          if (!s || s.grey || (!s.visible && !o.spill) || (o.isBlocker(x, y) && !rimWalls)) continue;
          T.fillRect((x - x0) * P, (y - y0) * P, P, P);
        }
      }
      T.globalCompositeOperation = 'destination-in';
      polygon(); T.fill();
      if (l.cone) { wedge(); T.fill(); }
      B.globalCompositeOperation = 'lighter';
      B.drawImage(work, 0, 0);
    }
    drew = true;
  }
  if (!drew) return;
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
