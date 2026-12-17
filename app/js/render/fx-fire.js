// Fire in Sprites mode (effects phase 2): flames on burning squares, embers and smoke rising from
// them and from campfires and braziers. Looks: visuals.json fx.fire; the flame pictures are the strip
// art/sprites/fx/fire.png (sprites.json fxStrips), cut from Eric's spells_small sheet.
// The pictures are stills, so they flicker: every step (fps a second) each flame may mirror and
// stretch a little. Embers and smoke follow fixed paths worked out from the square and the time, so
// nothing is stored and nothing random is drawn: looks only, the game's seeded RNG is never touched.
// The screen is redrawn at fps while a fire is in sight (renderer.js), not every frame.

// A number 0..1 from whole numbers, the same every time (a cheap integer hash).
function hash(a, b, c = 0, d = 0) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2246822519) ^ Math.imul(d | 0, 3266489917);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function createFxFire(spriteData, sprites, look, now) {
  let squares = []; // burning squares on this floor: { x, y, k, frame, scale }
  let risers = []; // where embers and smoke rise from: { x, y, embers, smoke }

  // Once a turn (renderer trackAnimations): which squares burn and what rises where.
  // terrainSources: [{ id, x, y }] squares whose terrain smokes (campfire, brazier: fx.fire.sources).
  function update(state, terrainSources) {
    const f = look?.fire;
    squares = []; risers = [];
    if (!f) return;
    for (const [k, s] of state.env) {
      const [x, y] = k.split(',').map(Number);
      if (s.burning) {
        const b = s.burning;
        const left = b.total ? b.turnsLeft / b.total : 1;
        const set = (b.intensity ?? 1) < 1 ? f.frames.half : b.turnsLeft <= (f.dyingTurns ?? 1) ? f.frames.dying : f.frames.full;
        squares.push({ x, y, k, frame: set[Math.floor(hash(x, y, 1) * set.length)], scale: (f.minScale ?? 0.6) + (1 - (f.minScale ?? 0.6)) * left });
        risers.push({ x, y, embers: f.embers?.perSquare ?? 0, smoke: f.smoke?.perSquare ?? 0 });
      } else if (s.embers) {
        risers.push({ x, y, embers: f.embers?.perEmbers ?? 0, smoke: f.smoke?.perEmbers ?? 0 });
      }
    }
    for (const src of terrainSources) {
      const r = f.sources?.[src.id];
      if (r) risers.push({ x: src.x, y: src.y, embers: r.embers ?? 0, smoke: r.smoke ?? 0 });
    }
  }

  // Anything to animate in sight? visible(x, y): the square can be seen now.
  const active = (visible) => squares.some((s) => visible(s.x, s.y)) || risers.some((r) => visible(r.x, r.y));
  const frameMs = () => 1000 / (look?.fire?.fps ?? 10);

  // The flames, over the floor and under the creatures. appear(k): 0..1 as a new fire fades in.
  function drawFlames(ctx, camera, tile, visible, appear) {
    const f = look?.fire;
    const info = f && spriteData?.fxStrips?.[f.strip];
    const src = info && sprites.at({ sheet: info.sheet, col: 0, row: 0 });
    if (!src) return;
    const step = Math.floor(now() / frameMs());
    ctx.imageSmoothingEnabled = false;
    for (const s of squares) {
      if (!visible(s.x, s.y)) continue;
      const stretch = 1 + (f.flicker ?? 0.08) * (hash(s.x, s.y, step, 2) * 2 - 1);
      const w = tile * (f.size ?? 1) * s.scale * (2 - stretch);
      const h = tile * (f.size ?? 1) * s.scale * stretch;
      const flip = f.mirror !== false && hash(s.x, s.y, step, 3) < 0.5;
      ctx.save();
      ctx.globalAlpha = appear(s.k);
      ctx.translate(camera.originX + (s.x + 0.5) * tile, camera.originY + (s.y + 1 - (f.sink ?? 0)) * tile);
      if (flip) ctx.scale(-1, 1);
      ctx.drawImage(src.img, s.frame * info.size, 0, info.size, info.size, -w / 2, -h, w, h);
      ctx.restore();
    }
  }

  // Embers and smoke, over everything on the map: each follows its own path up from its square and
  // starts again lower down, a little to the side, when it fades out.
  function drawRising(ctx, camera, tile, visible) {
    const f = look?.fire;
    if (!f) return;
    const t = Math.floor(now() / frameMs()) * frameMs(); // held for a step, like the flames
    const e = f.embers; const sm = f.smoke;
    for (const r of risers) {
      if (!visible(r.x, r.y)) continue;
      const cx = camera.originX + (r.x + 0.5) * tile;
      const base = camera.originY + (r.y + 0.8) * tile;
      for (let i = 0; i < r.smoke && sm; i++) {
        const { p, cycle } = path(r, i + 100, t, sm.periodMs);
        const x = cx + ((hash(r.x, r.y, i, cycle) - 0.5) * (sm.spread ?? 0.4) + Math.sin(p * 3 + i) * (sm.sway ?? 0.1)) * tile;
        const y = base - ((sm.start ?? 0.5) + p * (sm.rise ?? 1.5)) * tile;
        ctx.globalAlpha = (sm.alpha ?? 0.25) * Math.sin(Math.PI * p);
        ctx.fillStyle = sm.color;
        ctx.beginPath();
        ctx.arc(x, y, tile * (sm.size ?? 0.3) * (0.5 + p), 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = 0; i < r.embers && e; i++) {
        const { p, cycle } = path(r, i, t, e.periodMs);
        const x = cx + ((hash(r.x, r.y, i, cycle) - 0.5) * (e.spread ?? 0.7) + Math.sin(p * 7 + i * 2) * (e.sway ?? 0.12)) * tile;
        const y = base - p * (e.rise ?? 1.2) * tile;
        const px = Math.max(1, Math.round(tile * (e.size ?? 0.05)));
        ctx.globalAlpha = 1 - p;
        ctx.fillStyle = e.colors[(i + cycle) % e.colors.length];
        ctx.fillRect(Math.round(x), Math.round(y), px, px);
      }
    }
    ctx.globalAlpha = 1;
  }

  // How far (0..1) the i-th ember or puff from riser r is along its way up, and which time round.
  function path(r, i, t, periodMs = 1500) {
    const period = periodMs * (0.7 + 0.6 * hash(r.x, r.y, i, 7));
    const run = t / period + hash(r.x, r.y, i, 9);
    return { p: run % 1, cycle: Math.floor(run) };
  }

  function clear() { squares = []; risers = []; }

  return { update, active, frameMs, drawFlames, drawRising, clear };
}
