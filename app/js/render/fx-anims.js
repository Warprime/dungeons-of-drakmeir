// Animated effects over the map (Sprites mode): frame strips from art/sprites/fx (sprites.json
// fxStrips), played once where something happens. Phase 1: blood when a creature is hit, leaving a
// stain on the floor that fades over some turns (visuals.json fx.blood.stain; drawn with the map).
// How each looks: visuals.json fx.blood (strip, frame speed, size, and a colour per material).
// Looks only: the random turn and mirror come from their own seeded stream, never the game's, so
// replays and daily seeds don't change.

import { createRng, hashString } from '../core/rng.js?v=0.19.37';

export function createFxAnims(spriteData, sprites, look, now) {
  const rng = createRng(hashString('fx-anims'));
  const live = []; // { strip, frames, size, x, y, angle, flip, start, frameMs, scale, lift, recolor }
  const recolored = new Map(); // 'strip|colour' -> canvas: the strip in another colour, made once
  const stains = []; // { strip, size, frame, x, y, angle, flip, turn, appearAt, recolor }
  let stainFloor = null; // stains belong to one floor of one run

  // The strip in another colour: 'color' keeps each pixel's lightness and takes the hue (green goo);
  // 'source-atop' paints over it (pale bone dust); amount is how strongly.
  function stripImage(name, recolor) {
    const info = spriteData?.fxStrips?.[name];
    const src = info && sprites.at({ sheet: info.sheet, col: 0, row: 0 });
    if (!src) return null;
    if (!recolor?.color && !recolor?.darken) return src.img;
    const k = `${name}|${recolor.color}|${recolor.blend}|${recolor.amount}|${recolor.darken ?? 0}`;
    if (recolored.has(k)) return recolored.get(k);
    const c = document.createElement('canvas');
    c.width = src.img.naturalWidth; c.height = src.img.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(src.img, 0, 0);
    if (recolor.color) {
      g.globalCompositeOperation = recolor.blend ?? 'color';
      g.globalAlpha = recolor.amount ?? 1;
      g.fillStyle = recolor.color;
      g.fillRect(0, 0, c.width, c.height);
    }
    if (recolor.darken) { // stains: dried, darker than the fresh spray
      g.globalCompositeOperation = 'source-atop';
      g.globalAlpha = recolor.darken;
      g.fillStyle = '#000';
      g.fillRect(0, 0, c.width, c.height);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'destination-in'; // back to the strip's own pixels
    g.drawImage(src.img, 0, 0);
    recolored.set(k, c);
    return c;
  }

  // A creature was hit at (x, y). blood: what it is (turn-beats.js: flesh, ooze, risen ...);
  // dir: [dx, dy] the blow travelled, so the spray flies on past it, or null (any way).
  // turn, floor: the game turn and a key for the floor, for the stain it leaves.
  // Returns the time the stain appears (once the spray has landed), or null if none.
  function blood(x, y, kind, dir, turn, floor) {
    const b = look?.blood;
    const as = b?.looks?.[kind] ?? b?.looks?.flesh;
    const info = b && spriteData?.fxStrips?.[b.strip];
    if (!as || as.none || !info) return;
    const base = ((b.angle ?? 0) * Math.PI) / 180; // which way the picture sprays
    const angle = dir ? Math.atan2(dir[1], dir[0]) - base : rng.next() * Math.PI * 2;
    const flip = rng.chance(0.5);
    const scale = (b.size ?? 1) * (as.size ?? 1);
    live.push({
      strip: b.strip, frames: info.frames, size: info.size, x, y, angle, flip,
      start: now(), frameMs: b.frameMs ?? 20, scale, lift: b.lift ?? 0, recolor: as,
    });
    const st = b.stain;
    if (!st || as.noStain) return null;
    if (floor !== stainFloor) { stains.length = 0; stainFloor = floor; }
    const appearAt = now() + (st.frame ?? 0) * (b.frameMs ?? 20); // when the spray reaches that frame
    stains.push({ strip: b.strip, size: info.size, frame: st.frame ?? 0, x, y, angle, flip, turn, appearAt, scale,
      recolor: { ...as, darken: st.darken ?? 0 } });
    while (stains.length > (st.max ?? 60)) stains.shift(); // the oldest go first
    return appearAt;
  }

  // The stains on this floor, drawn with the map (under creatures and wall rims). Each fades out over
  // stain.turns; shade(x, y): how bright the square is drawn (null: not seen, skip).
  function drawStains(ctx, originX, originY, tile, turn, floor, shade) {
    const st = look?.blood?.stain;
    if (!st || floor !== stainFloor) return;
    const t = now();
    for (let i = stains.length - 1; i >= 0; i--) {
      const s = stains[i];
      const left = 1 - (turn - s.turn) / (st.turns ?? 30);
      if (left <= 0) { stains.splice(i, 1); continue; }
      if (t < s.appearAt) continue;
      const light = shade(s.x, s.y);
      if (light == null) continue;
      const img = stripImage(s.strip, s.recolor);
      if (!img) continue;
      const size = tile * s.scale;
      ctx.save();
      // Darker squares show less of it, the way the floor under it is darkened.
      ctx.globalAlpha = Math.max(0, Math.min(1, (st.alpha ?? 1) * left * (0.25 + 0.75 * light)));
      ctx.translate(originX + (s.x + 0.5) * tile, originY + (s.y + 0.5) * tile);
      ctx.rotate(s.angle);
      if (s.flip) ctx.scale(1, -1);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, s.frame * s.size, 0, s.size, s.size, -size / 2, -size / 2, size, size);
      ctx.restore();
    }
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

  function clear() { live.length = 0; stains.length = 0; stainFloor = null; }

  return { blood, active, draw, drawStains, clear };
}
