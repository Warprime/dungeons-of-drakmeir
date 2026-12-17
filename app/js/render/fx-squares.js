// Square states in Sprites mode (effects phase 5): frozen water as an ice sheet, electrified water
// crackling, steam rising. Frozen is still (drawn with the map, drawFrozen); sparks and steam move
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
  const pics = () => spriteData?.fxSquares ?? {};
  const frameMs = () => 1000 / (look?.fps ?? 10);

  // Once a turn (renderer trackAnimations).
  function update(state) {
    sparks = []; steam = [];
    for (const [k, s] of state.env) {
      if (!s.electrified && !s.steam) continue;
      const [x, y] = k.split(',').map(Number);
      if (s.electrified) sparks.push([x, y]);
      if (s.steam) steam.push([x, y]);
    }
  }

  const active = (visible) => sparks.some(([x, y]) => visible(x, y)) || steam.some(([x, y]) => visible(x, y));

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

  function clear() { sparks = []; steam = []; }

  return { update, active, frameMs, drawFrozen, drawSparks, drawSteam, clear };
}
