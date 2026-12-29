// Square states in Sprites mode (effects phase 5): frozen water as an ice sheet, electrified water
// crackling, steam rising, gas clouds drifting (drawGas, over the creatures), and waterfalls
// churning where water drops from the floor above (drawFalls: Eric's falling water, a bright splash, ripples, spray). Frozen is still (drawn with the map, drawFrozen); sparks and steam move
// (drawSparks under the creatures, drawSteam over them) at fx.squares.fps, like the fire.
// Pictures: sprites.json fxSquares (Eric's spells_small); steam's look: visuals.json fx.squares.
// Looks only: the flicker comes from a hash of the square and the time, never the game's randomness.

function hash(a, b, c = 0, d = 0) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2246822519) ^ Math.imul(d | 0, 3266489917);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function createFxSquares(spriteData, sprites, look, now) {
  let sparks = []; // [x, y] electrified squares
  let steam = []; // [x, y]
  let gas = []; // [x, y, level 1-3] (renderer gasDots: thin / thick / toxic)
  let falls = []; // [x, y] (state.waterfalls)
  const pics = () => spriteData?.fxSquares ?? {};
  const frameMs = () => 1000 / (look?.fps ?? 10);

  // Once a turn (renderer trackAnimations).
  function update(state, gasLevel) {
    sparks = []; steam = []; gas = [];
    falls = (state.waterfalls ?? []).map(([x, y]) => [x, y]);
    for (const [k, s] of state.env) {
      if (!s.electrified && !s.steam && !s.gas) continue;
      const [x, y] = k.split(',').map(Number);
      if (s.electrified) sparks.push([x, y]);
      if (s.steam) steam.push([x, y]);
      if (s.gas) gas.push([x, y, gasLevel(s.gas)]);
    }
  }

  const inSight = (list, visible) => list.some(([x, y]) => visible(x, y));
  const active = (visible) => (!!look?.falls && inSight(falls, visible)) || inSight(sparks, visible) || inSight(steam, visible) || (!!pics().gas && inSight(gas, visible));
  const drawsGas = () => !!sprites.item(pics().gas?.look ?? '');

  // An ice sheet over a frozen square, turned and mirrored by the square so a frozen pool doesn't
  // look tiled. Drawn with the map (px, py: the square's corner), shade: how lit (0..1).
  function drawFrozen(ctx, x, y, px, py, tile, shade) {
    const f = pics().frozen;
    const spr = f && sprites.item(f.look);
    if (!spr) return false;
    ctx.save();
    ctx.globalAlpha = (f.alpha ?? 0.85) * (0.35 + 0.65 * shade);
    ctx.translate(px + tile / 2, py + tile / 2);
    ctx.rotate(Math.floor(hash(x, y, 3) * 4) * (Math.PI / 2));
    if (hash(x, y, 4) < 0.5) ctx.scale(-1, 1);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(spr.img, spr.sx, spr.sy, spr.size, spr.size, -tile / 2, -tile / 2, tile, tile);
    ctx.restore();
    return true;
  }

  // Sparks: each step a square shows one of the spark pictures, turned, or now and then nothing.
  function drawSparks(ctx, camera, tile, visible) {
    const e = pics().electrified;
    if (!e?.looks?.length) return;
    const step = Math.floor(now() / frameMs());
    ctx.imageSmoothingEnabled = false;
    for (const [x, y] of sparks) {
      if (!visible(x, y)) continue;
      if (hash(x, y, step, 1) < (e.gaps ?? 0.25)) continue; // the crackle comes and goes
      const spr = sprites.item(e.looks[Math.floor(hash(x, y, step, 2) * e.looks.length)]);
      if (!spr) continue;
      const s = tile * (e.size ?? 0.9);
      ctx.save();
      ctx.globalAlpha = e.alpha ?? 0.9;
      ctx.translate(camera.originX + (x + 0.5) * tile, camera.originY + (y + 0.5) * tile);
      ctx.rotate(Math.floor(hash(x, y, step, 3) * 4) * (Math.PI / 2));
      ctx.drawImage(spr.img, spr.sx, spr.sy, spr.size, spr.size, -s / 2, -s / 2, s, s);
      ctx.restore();
    }
  }

  // Steam: pale puffs rising from the square and spreading, fewer as it thins out.
  function drawSteam(ctx, camera, tile, visible) {
    const sm = look?.steam;
    if (!sm) return;
    const t = Math.floor(now() / frameMs()) * frameMs();
    ctx.fillStyle = sm.color;
    for (const [x, y] of steam) {
      if (!visible(x, y)) continue;
      const n = sm.perSquare ?? 3;
      for (let i = 0; i < n; i++) {
        const period = (sm.periodMs ?? 1600) * (0.7 + 0.6 * hash(x, y, i, 7));
        const run = t / period + hash(x, y, i, 9);
        const p = run % 1; const cycle = Math.floor(run);
        const cx = camera.originX + (x + 0.5 + (hash(x, y, i, cycle) - 0.5) * 0.7 + Math.sin(p * 4 + i) * 0.08) * tile;
        const cy = camera.originY + (y + 0.7 - p * (sm.rise ?? 1)) * tile;
        ctx.globalAlpha = (sm.alpha ?? 0.35) * Math.sin(Math.PI * p);
        ctx.beginPath();
        ctx.arc(cx, cy, tile * (sm.size ?? 0.22) * (0.6 + p), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // Gas: the green cloud picture, as many puffs as the gas level (1 thin, 2 thick, 3 toxic) so the
  // level reads without relying on colour. Each drifts in a slow loop and swells and shrinks a little.
  // The puffs go onto their own layer first, then the layer goes down at layerAlpha once, so
  // overlapping puffs merge into one haze instead of stacking into a solid lump.
  let layer = null;
  function drawGas(ctx, camera, tile, visible) {
    const g = pics().gas;
    const spr = g && sprites.item(g.look);
    if (!spr) return;
    const shown = gas.filter(([x, y]) => visible(x, y));
    if (!shown.length) return;
    const W = ctx.canvas.width, H = ctx.canvas.height;
    if (!layer) layer = document.createElement('canvas');
    if (layer.width !== W || layer.height !== H) { layer.width = W; layer.height = H; }
    const lc = layer.getContext('2d');
    lc.setTransform(ctx.getTransform());
    lc.save(); lc.setTransform(1, 0, 0, 1, 0, 0); lc.clearRect(0, 0, W, H); lc.restore();
    lc.imageSmoothingEnabled = false;
    const t = now();
    const spots = g.spots ?? [[0.5, 0.5]];
    for (let level = 1; level <= 3; level++) { // thicker gas over thinner, each at its own strength
      lc.globalAlpha = (g.alpha ?? [0.5, 0.6, 0.7])[level - 1] ?? 0.6;
      for (const [x, y, lv] of shown) {
        if (lv !== level) continue;
        const size = (g.size ?? [1, 1, 1])[level - 1] ?? 1;
        for (let i = 0; i < level; i++) {
          const [sx, sy] = level === 1 ? [0.5, 0.5] : spots[i % spots.length];
          const period = (g.periodMs ?? 3000) * (0.8 + 0.4 * hash(x, y, i, 5));
          const a = (t / period + hash(x, y, i, 6)) * Math.PI * 2;
          const cx = camera.originX + (x + sx + Math.cos(a) * (g.drift ?? 0.1)) * tile;
          const cy = camera.originY + (y + sy + Math.sin(a) * (g.drift ?? 0.1) * 0.6) * tile;
          const s = tile * size * (1 + Math.sin(a * 2) * (g.swell ?? 0.06));
          lc.save();
          lc.translate(cx, cy);
          if (hash(x, y, i, 8) < 0.5) lc.scale(-1, 1);
          lc.drawImage(spr.img, spr.sx, spr.sy, spr.size, spr.size, -s / 2, -s / 2, s, s);
          lc.restore();
        }
      }
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = g.layerAlpha ?? 0.5;
    ctx.drawImage(layer, 0, 0);
    ctx.restore();
  }

  // Water falling from the floor above into its pool, seen from above: a bright churning splash,
  // ripples spreading out, and spray flying off. Looks: visuals.json fx.squares.falls.
  // Eric's waterfall (sprites.json fxStrips.waterfall, visuals fx.squares.falls.art): a column of
  // falling water art.height squares tall standing on the waterfall's square, the lip at its top
  // (where the water pours over the edge of the hole above; the lip pieces take turns every lipMs, so
  // the foam churns) and the falling water below it, scrolling down one square every scrollMs. Which
  // pieces a waterfall starts on comes from its square. Returns false without the art.
  // Lit like everything else (Eric 2026-12-29): the column is put together on a scratch canvas and
  // darkened there by light (0-1: how bright its square is), so only the water's own pixels go dark,
  // then laid down at art.alpha (see-through: you can walk behind a waterfall).
  let fallScratch = null;
  function drawFallArt(ctx, a, x, y, left, bottom, tile, light) {
    const info = a && spriteData?.fxStrips?.[a.strip];
    const src = info && sprites.at({ sheet: info.sheet, col: 0, row: 0 });
    if (!src) return false;
    const t = now();
    const n = info.size;
    const h = a.height ?? 2;
    const top = bottom - h * tile;
    const lips = a.lips ?? [0], bodies = a.bodies ?? [1];
    const lip = lips[(Math.floor(t / (a.lipMs ?? 250)) + Math.floor(hash(x, y, 21) * lips.length)) % lips.length];
    const body = bodies[Math.floor(hash(x, y, 22) * bodies.length)];
    const dpr = ctx.getTransform().a || 1; // css -> device pixels
    const w = Math.max(1, Math.round(tile * dpr)), cell = w, H = Math.max(1, Math.round(h * tile * dpr));
    fallScratch ??= document.createElement('canvas');
    if (fallScratch.width !== w || fallScratch.height !== H) { fallScratch.width = w; fallScratch.height = H; }
    const g = fallScratch.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, w, H);
    // The falling water: the body piece over and over down the column, moving down (under the lip).
    const off = ((t / (a.scrollMs ?? 600)) % 1) * cell;
    for (let py = off - cell; py < H; py += cell) g.drawImage(src.img, body * n, 0, n, n, 0, Math.round(py), cell, cell);
    g.clearRect(0, 0, w, cell);
    g.drawImage(src.img, lip * n, 0, n, n, 0, 0, cell, cell);
    if (light < 1) {
      g.globalCompositeOperation = 'source-atop';
      g.globalAlpha = 1 - light;
      g.fillStyle = '#000';
      g.fillRect(0, 0, w, H);
    }
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = a.alpha ?? 1;
    ctx.drawImage(fallScratch, 0, 0, w, H, left, top, tile, h * tile);
    ctx.restore();
    return true;
  }

  // Waterfalls in two parts (Eric 2026-12-29: you stand behind a waterfall, not on it).
  // drawFalls: the ground part, ripples spreading over the pool, drawn with the floor.
  // drawFallAt: the column of falling water, its splash and spray, drawn with the creatures in its
  // square's row (renderer drawActors), so whoever stands in the rows behind it is drawn behind it.
  // light(x, y): how bright a square is drawn (0-1; the renderer's light and dark sight).
  const litOf = (f, light, x, y) => Math.max(f.minLight ?? 0, Math.min(1, light(x, y)));
  function drawFalls(ctx, camera, tile, visible, light = () => 1) {
    const f = look?.falls;
    if (!f) return;
    const t = Math.floor(now() / frameMs()) * frameMs();
    for (const [x, y] of falls) {
      if (!visible(x, y)) continue;
      const cx = camera.originX + (x + 0.5) * tile, cy = camera.originY + (y + 0.5) * tile;
      const lit = litOf(f, light, x, y);
      ctx.save();
      ctx.strokeStyle = f.ripple ?? '#d8f0ff';
      ctx.lineWidth = Math.max(1, tile * 0.04);
      const n = f.ripples ?? 3;
      for (let i = 0; i < n; i++) {
        const k = ((t / (f.rippleMs ?? 1200)) + i / n) % 1;
        ctx.globalAlpha = (f.rippleAlpha ?? 0.6) * (1 - k) * lit;
        ctx.beginPath();
        ctx.ellipse(cx, cy, tile * (0.25 + k * (f.rippleReach ?? 0.9)), tile * (0.2 + k * (f.rippleReach ?? 0.9)) * 0.8, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // The waterfalls to stand up among the creatures: [x, y] of each one in sight (Sprites mode).
  const fallsInSight = (visible) => (look?.falls ? falls.filter(([x, y]) => visible(x, y)) : []);

  function drawFallAt(ctx, camera, tile, x, y, light = () => 1) {
    const f = look?.falls;
    if (!f) return;
    const t = Math.floor(now() / frameMs()) * frameMs();
    const cx = camera.originX + (x + 0.5) * tile, cy = camera.originY + (y + 0.5) * tile;
    const lit = litOf(f, light, x, y);
    const art = drawFallArt(ctx, f.art, x, y, camera.originX + x * tile, camera.originY + (y + 1) * tile - tile * (f.art?.sink ?? 0.35), tile, lit);
    ctx.save();
    // The falling water: a bright churn that never sits still (over the art: the splash at its foot).
    const step = Math.floor(t / frameMs());
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, tile * (f.size ?? 0.45));
    g.addColorStop(0, f.core ?? '#ffffff');
    g.addColorStop(0.55, f.color ?? '#a8d8f8');
    g.addColorStop(1, 'rgba(120,180,230,0)');
    ctx.globalAlpha = (0.85 + 0.15 * hash(x, y, step, 11)) * (art ? f.art.churnAlpha ?? 0.6 : 1) * lit;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, tile * (f.size ?? 0.45) * (0.92 + 0.12 * hash(x, y, step, 12)), 0, Math.PI * 2);
    ctx.fill();
    // Spray: drops flung out and falling back.
    ctx.fillStyle = f.core ?? '#ffffff';
    const d = Math.max(2, Math.round(tile * 0.06));
    for (let i = 0; i < (f.spray ?? 8); i++) {
      const period = (f.sprayMs ?? 700) * (0.7 + 0.6 * hash(x, y, i, 13));
      const run = t / period + hash(x, y, i, 14);
      const k = run % 1, cyc = Math.floor(run);
      const a = hash(x, y, i, cyc) * Math.PI * 2;
      const r = tile * (0.25 + k * (f.sprayReach ?? 0.5));
      ctx.globalAlpha = (1 - k) * lit;
      ctx.fillRect(Math.round(cx + Math.cos(a) * r - d / 2), Math.round(cy + Math.sin(a) * r * 0.8 - Math.sin(Math.PI * k) * tile * 0.2 - d / 2), d, d);
    }
    ctx.restore();
  }

  function clear() { sparks = []; steam = []; gas = []; falls = []; }

  // A slime's poison trail (state.trails, poison.js; visuals.json slimeTrail): a few green blobs on the
  // square, fading as it dries up. Both display modes; blob places come from the square, not the game's dice.
  function drawTrails(ctx, camera, tile, visible, trails, t) {
    if (!t || !trails?.size) return;
    ctx.save();
    ctx.fillStyle = t.color;
    for (const tr of trails.values()) {
      if (!visible(tr.x, tr.y)) continue;
      ctx.globalAlpha = t.alpha * Math.min(1, tr.left / tr.total + 0.25);
      for (let i = 0; i < t.blobs; i++) {
        const h = ((tr.x * 73856093) ^ (tr.y * 19349663) ^ (i * 83492791)) >>> 0;
        const ox = ((h % 100) / 100 - 0.5) * 0.5;
        const oy = (((h >>> 8) % 100) / 100 - 0.5) * 0.4;
        const r = 0.16 + ((h >>> 16) % 100) / 100 * 0.12;
        ctx.beginPath();
        ctx.ellipse(camera.originX + (tr.x + 0.5 + ox) * tile, camera.originY + (tr.y + 0.6 + oy) * tile, r * tile, r * tile * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  return { update, active, frameMs, drawFrozen, drawSparks, drawSteam, drawGas, drawsGas, drawFalls, fallsInSight, drawFallAt, drawTrails, clear };
}
