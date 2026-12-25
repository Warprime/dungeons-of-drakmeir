// Wall shadows (docs/light-water-plan.md B2, after The Heist's vision cones): the outline of where a light
// reaches, cast against the squares that block sight. Drawing only: the game still lights and shows whole
// squares (js/game/lighting.js); this shapes the light inside the squares it already lit, so a wall's corner
// throws a clean wedge instead of a square step.
//
// Units are squares: square (x, y) covers x..x+1, y..y+1; a light sits in the middle of its square.

// Distance along a ray from (ox, oy) at angle a to the first blocking square, at most maxD.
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
// isBlocker(x, y): the square stops light. The light's own square never does (a torch in a doorway).
export function lightOutline(ox, oy, r, isBlocker, stepDeg = 3) {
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
    pts.push([ox + dx * d, oy + dy * d]);
  }
  return pts;
}

// Shadows from the hero's light over the squares you can see (prototype: the hero's light only).
// Inside each visible square, what the hero's light can't reach past a wall is darkened, strongest next to the
// hero and fading to nothing at the light's edge (look.minInSight: the darkest a shadow may make a visible
// square, 0-1 brightness). Drawn at look.perSquare pixels a square and scaled up smoothly: a soft-edged wedge.
// o: { camera, tile, x0, y0, x1, y1, seen(x, y), player, isBlocker(x, y) }.
let shadowCanvas = null;
export function drawShadows(ctx, look, o) {
  const light = o.player?.light;
  const r = light?.glow ?? 0;
  if (!look?.on || r <= 0) return;
  const P = look.perSquare ?? 16;
  const ox = o.player.x + 0.5; const oy = o.player.y + 0.5;
  const bx0 = Math.max(o.x0, Math.floor(ox - r - 1)); const by0 = Math.max(o.y0, Math.floor(oy - r - 1));
  const bx1 = Math.min(o.x1, Math.floor(ox + r + 1)); const by1 = Math.min(o.y1, Math.floor(oy + r + 1));
  if (bx1 < bx0 || by1 < by0) return;
  const W = (bx1 - bx0 + 1) * P; const H = (by1 - by0 + 1) * P;
  if (!shadowCanvas) shadowCanvas = document.createElement('canvas');
  if (shadowCanvas.width !== W || shadowCanvas.height !== H) { shadowCanvas.width = W; shadowCanvas.height = H; }
  const g = shadowCanvas.getContext('2d');
  g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, W, H);
  const cx = (ox - bx0) * P; const cy = (oy - by0) * P;
  const strength = 1 - (look.minInSight ?? 0.35);
  const grad = g.createRadialGradient(cx, cy, 0, cx, cy, (r + 1) * P);
  grad.addColorStop(0, `rgba(0,0,0,${strength})`);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  let any = false;
  const m = o.memoryDarkness ?? 0.78;
  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      const s = o.seen(x, y);
      if (!s || s.grey || o.isBlocker(x, y)) continue; // walls keep their own light
      if (s.visible) {
        g.fillStyle = grad;
      } else {
        // A remembered square the light spilled onto (lit as if seen, darkness m(1 - L)): outside the light
        // it goes back to plain remembered darkness m. Black at alpha a over it: 1 - (1 - m(1-L))(1 - a) = m.
        const L = o.spillAt?.(x, y) ?? 0;
        if (L <= 0) continue;
        const ds = m * (1 - Math.min(1, L));
        g.fillStyle = `rgba(0,0,0,${Math.max(0, (m - ds) / (1 - ds))})`;
      }
      g.fillRect((x - bx0) * P, (y - by0) * P, P, P);
      any = true;
    }
  }
  if (!any) return;
  // Cut out where the light reaches: what's left is the shadow.
  const pts = lightOutline(ox, oy, r + 1, o.isBlocker, look.stepDeg ?? 3); // as far as the falloff runs
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = '#000';
  g.beginPath();
  pts.forEach(([px, py], i) => { const X = (px - bx0) * P; const Y = (py - by0) * P; if (i) g.lineTo(X, Y); else g.moveTo(X, Y); });
  g.closePath();
  g.fill();
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.globalCompositeOperation = 'source-atop';
  ctx.drawImage(shadowCanvas, o.camera.originX + bx0 * o.tile, o.camera.originY + by0 * o.tile, (bx1 - bx0 + 1) * o.tile, (by1 - by0 + 1) * o.tile);
  ctx.restore();
}
