// Animated effects over the map (Sprites mode): frame strips from art/sprites/fx (sprites.json
// fxStrips), played once where something happens. Phase 1: blood when a creature is hit.
// How each looks: visuals.json fx.blood (strip, frame speed, size, and a colour per material).
// Looks only: the random turn and mirror come from their own seeded stream, never the game's, so
// replays and daily seeds don't change.

import { createRng, hashString } from '../core/rng.js?v=0.19.13';

export function createFxAnims(spriteData, sprites, look, now) {
  const rng = createRng(hashString('fx-anims'));
  const live = []; // { strip, frames, size, x, y, angle, flip, start, frameMs, scale, lift, recolor }
  const recolored = new Map(); // 'strip|colour' -> canvas: the strip in another colour, made once

  // The strip in another colour: 'color' keeps each pixel's lightness and takes the hue (green goo);
  // 'source-atop' paints over it (pale bone dust); amount is how strongly.
  function stripImage(name, recolor) {
    const info = spriteData?.fxStrips?.[name];
    const src = info && sprites.at({ sheet: info.sheet, col: 0, row: 0 });
    if (!src) return null;
    if (!recolor?.color) return src.img;
    const k = `${name}|${recolor.color}|${recolor.blend}|${recolor.amount}`;
    if (recolored.has(k)) return recolored.get(k);
    const c = document.createElement('canvas');
    c.width = src.img.naturalWidth; c.height = src.img.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(src.img, 0, 0);
    g.globalCompositeOperation = recolor.blend ?? 'color';
    g.globalAlpha = recolor.amount ?? 1;
    g.fillStyle = recolor.color;
    g.fillRect(0, 0, c.width, c.height);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'destination-in'; // back to the strip's own pixels
    g.drawImage(src.img, 0, 0);
    recolored.set(k, c);
    return c;
  }

  // A creature was hit at (x, y). blood: what it is (turn-beats.js: flesh, ooze, risen ...);
  // dir: [dx, dy] the blow travelled, so the spray flies on past it, or null (any way).
  function blood(x, y, kind, dir) {
    const b = look?.blood;
    const as = b?.looks?.[kind] ?? b?.looks?.flesh;
    const info = b && spriteData?.fxStrips?.[b.strip];
    if (!as || as.none || !info) return;
    const base = ((b.angle ?? 0) * Math.PI) / 180; // which way the picture sprays
    const angle = dir ? Math.atan2(dir[1], dir[0]) - base : rng.next() * Math.PI * 2;
    live.push({
      strip: b.strip, frames: info.frames, size: info.size, x, y, angle, flip: rng.chance(0.5),
      start: now(), frameMs: b.frameMs ?? 20, scale: (b.size ?? 1) * (as.size ?? 1), lift: b.lift ?? 0, recolor: as,
    });
  }

  const active = () => live.length > 0;

  // visible(x, y): the square can be seen now (an effect on a square gone dark isn't drawn).
  function draw(ctx, camera, tile, visible) {
    const t = now();
    for (let i = live.length - 1; i >= 0; i--) {
      const e = live[i];
      const f = Math.floor((t - e.start) / e.frameMs);
      if (f >= e.frames) { live.splice(i, 1); continue; }
      if (f < 0 || !visible(e.x, e.y)) continue;
      const img = stripImage(e.strip, e.recolor);
      if (!img) continue;
      const s = tile * e.scale;
      ctx.save();
      ctx.translate(camera.originX + (e.x + 0.5) * tile, camera.originY + (e.y + 0.5 - e.lift) * tile);
      ctx.rotate(e.angle);
      if (e.flip) ctx.scale(1, -1); // mirrored across the way it flies, so no two look the same
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, f * e.size, 0, e.size, e.size, -s / 2, -s / 2, s, s);
      ctx.restore();
    }
  }

  function clear() { live.length = 0; }

  return { blood, active, draw, clear };
}
