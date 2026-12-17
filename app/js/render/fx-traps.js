// A trap going off, in Sprites mode (effects phase 4). 'fx:trap' { id, x, y, dir, victim } comes
// from game/traps.js when you set one off or see it go off. Monster spells use the same parts:
// 'fx:cast' { id, x, y, from } (game/monster-casting.js: mend, chant, raise; sprites.json fxCasts).
// Each plays a list of parts (sprites.json fxTraps[id] / fxCasts[id]), each with its own delay (ms):
//   strip: an animated strip (art/sprites/fx) played once   pop: a still that grows in, then fades
//   rise: a still that thrusts up out of the floor            swing: a still that sweeps through the
//   square the way the trap pushes (dir)                     fall: count stills dropping from above
//   dust: grey puffs spreading out                           ring: rings spreading out (an alarm)
//   glow: a soft coloured light swelling and fading          motes: sparks drifting up
//   float: a still rising up out of the square, fading in and out
//   link: a line of light from the caster (from) to the square
// Looks only: positions come from a hash, never the game's random numbers.

function hash(a, b, c = 0) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function createFxTraps(spriteData, sprites, now) {
  const live = []; // { part, x, y, dir, from, start, ms, seed }

  function partMs(p) {
    const info = p.strip && spriteData?.fxStrips?.[p.strip];
    if (info) return info.frames * (p.frameMs ?? 30);
    return (p.ms ?? 400) + (p.kind === 'fall' ? 80 : 0); // a falling piece fades for 80 ms after it lands
  }

  function play(parts, { x, y, dir, from }) {
    if (!Array.isArray(parts)) return;
    const t = now();
    for (const part of parts) {
      if (part.kind === 'link' && !from) continue;
      const staggered = part.kind === 'motes' ? 0 : (part.count ? (part.count - 1) * (part.stagger ?? 0) : 0);
      live.push({ part, x, y, dir, from, start: t + (part.delay ?? 0), ms: partMs(part) + staggered, seed: Math.floor(t) + x * 31 + y });
    }
  }
  const trap = (e) => play(spriteData?.fxTraps?.[e.id], e);
  const cast = (e) => play(spriteData?.fxCasts?.[e.id], e);

  const active = () => live.length > 0;

  // o: { ctx, camera, tile, visible(x, y) }
  function draw({ ctx, camera, tile, visible }) {
    const t = now();
    for (let i = live.length - 1; i >= 0; i--) {
      const e = live[i];
      const age = t - e.start;
      if (age > e.ms) { live.splice(i, 1); continue; }
      if (age < 0 || !visible(e.x, e.y)) continue;
      const cx = camera.originX + (e.x + 0.5) * tile; const cy = camera.originY + (e.y + 0.5) * tile;
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      if (e.from) e.fromPx = [camera.originX + (e.from[0] + 0.5) * tile, camera.originY + (e.from[1] + 0.5) * tile];
      KINDS[e.part.kind ?? (e.part.strip ? 'strip' : 'pop')]?.(ctx, e, age, cx, cy, tile);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  const fadeOut = (k, from = 0.6) => (k < from ? 1 : Math.max(0, 1 - (k - from) / (1 - from)));
  function still(ctx, look, x, y, w, h) {
    const spr = sprites.item(look);
    if (spr) ctx.drawImage(spr.img, spr.sx, spr.sy, spr.size, spr.size, x, y, w, h);
  }

  const KINDS = {
    strip(ctx, e, age, cx, cy, tile) {
      const info = spriteData?.fxStrips?.[e.part.strip];
      const src = info && sprites.at({ sheet: info.sheet, col: 0, row: 0 });
      if (!src) return;
      const f = Math.min(info.frames - 1, Math.floor(age / (e.part.frameMs ?? 30)));
      const s = tile * (e.part.size ?? 1);
      ctx.drawImage(src.img, f * info.size, 0, info.size, info.size, cx - s / 2, cy - s / 2, s, s);
    },
    pop(ctx, e, age, cx, cy, tile) {
      const k = age / e.ms;
      const scale = k < 0.25 ? 0.4 + 0.6 * (k / 0.25) : 1;
      const s = tile * (e.part.size ?? 1) * scale;
      ctx.globalAlpha = fadeOut(k, 0.5);
      still(ctx, e.part.look, cx - s / 2, cy - s / 2, s, s);
    },
    // Up out of the floor fast, holds, fades: the picture's bottom stays on the square's bottom.
    rise(ctx, e, age, cx, cy, tile) {
      const k = age / e.ms;
      const up = Math.min(1, k / 0.15);
      const s = tile * (e.part.size ?? 1);
      const bottom = cy + tile / 2;
      ctx.globalAlpha = fadeOut(k, 0.55);
      ctx.beginPath(); ctx.rect(cx - s, bottom - s * 1.5, s * 2, s * 1.5); ctx.clip(); // nothing below the floor line
      still(ctx, e.part.look, cx - s / 2, bottom - s * up, s, s);
    },
    // Sweeps in from the side it comes from (against dir), through the square, then fades.
    swing(ctx, e, age, cx, cy, tile) {
      const k = age / e.ms;
      const [dx, dy] = e.dir ?? [1, 0];
      const reach = e.part.reach ?? 1.4;
      const p = Math.min(1, k / 0.35); // the swing takes the first part of the time
      const along = (-reach + (reach + 0.3) * (1 - (1 - p) * (1 - p))) * tile; // fast, slowing as it hits
      const s = tile * (e.part.size ?? 1);
      ctx.globalAlpha = fadeOut(k, 0.5);
      ctx.translate(cx + dx * along, cy + dy * along);
      ctx.rotate((1 - p) * (e.part.turn ?? 0.6) * (dx || dy || 1));
      still(ctx, e.part.look, -s / 2, -s / 2, s, s);
    },
    // count pieces drop from height squares up, each a little later (stagger), and vanish on landing.
    fall(ctx, e, age, cx, cy, tile) {
      const n = e.part.count ?? 3;
      const fallMs = e.part.ms ?? 260;
      for (let j = 0; j < n; j++) {
        const a = age - j * (e.part.stagger ?? 60);
        if (a < 0 || a > fallMs + 80) continue;
        const k = Math.min(1, a / fallMs);
        const ox = (hash(e.seed, e.x * 7 + j, e.y) - 0.5) * 0.6 * tile;
        const oy = (hash(e.seed, e.y * 5 + j, e.x + 3) - 0.5) * 0.4 * tile;
        const y = cy + oy - (1 - k * k) * (e.part.height ?? 1.6) * tile; // speeding up as it falls
        const s = tile * (e.part.size ?? 0.4) * (0.8 + 0.4 * hash(e.seed, j, 11));
        ctx.globalAlpha = a > fallMs ? 1 - (a - fallMs) / 80 : 1;
        still(ctx, e.part.look, cx + ox - s / 2, y - s / 2, s, s);
      }
    },
    dust(ctx, e, age, cx, cy, tile) {
      const k = age / e.ms;
      const n = e.part.count ?? 6;
      ctx.fillStyle = e.part.color ?? '#9a9088';
      for (let j = 0; j < n; j++) {
        const ang = (j / n) * Math.PI * 2 + hash(e.seed, j, 5);
        const dist = (e.part.spread ?? 0.5) * tile * (1 - (1 - k) * (1 - k));
        const r = tile * (e.part.size ?? 0.22) * (0.6 + k);
        ctx.globalAlpha = (e.part.alpha ?? 0.5) * (1 - k);
        ctx.beginPath();
        ctx.arc(cx + Math.cos(ang) * dist, cy + tile * 0.2 + Math.sin(ang) * dist * 0.6, r, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    ring(ctx, e, age, cx, cy, tile) {
      const n = e.part.count ?? 3;
      ctx.strokeStyle = e.part.color ?? '#ffe080';
      ctx.lineWidth = Math.max(1.5, tile * 0.05);
      for (let j = 0; j < n; j++) {
        const k = (age - j * (e.part.stagger ?? 180)) / (e.part.ms ?? 600);
        if (k < 0 || k > 1) continue;
        ctx.globalAlpha = 1 - k;
        ctx.beginPath();
        ctx.arc(cx, cy, tile * (0.3 + k * (e.part.radius ?? 2)), 0, Math.PI * 2);
        ctx.stroke();
      }
    },
    glow(ctx, e, age, cx, cy, tile) {
      const k = age / e.ms;
      const r = tile * (e.part.size ?? 0.8) * (0.7 + 0.3 * Math.min(1, k / 0.3));
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, e.part.color ?? '#80ff80');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (e.part.alpha ?? 0.6) * Math.sin(Math.PI * Math.min(1, k));
      ctx.fillStyle = g;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    },
    motes(ctx, e, age, cx, cy, tile) {
      const n = e.part.count ?? 8;
      ctx.fillStyle = e.part.color ?? '#c0ff90';
      for (let j = 0; j < n; j++) {
        const life = e.part.lifeMs ?? 500;
        const a = age - j * ((e.ms - life) / Math.max(1, n - 1));
        if (a < 0 || a > life) continue;
        const k = a / life;
        const x = cx + (hash(e.seed, j, 21) - 0.5) * (e.part.spread ?? 0.7) * tile + Math.sin(k * 6 + j) * tile * 0.04;
        const y = cy + tile * 0.3 - k * (e.part.rise ?? 0.9) * tile;
        const s = Math.max(2, tile * (e.part.size ?? 0.07));
        ctx.globalAlpha = Math.sin(Math.PI * k);
        ctx.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s);
      }
    },
    float(ctx, e, age, cx, cy, tile) {
      const k = age / e.ms;
      const s = tile * (e.part.size ?? 1);
      ctx.globalAlpha = (e.part.alpha ?? 1) * Math.sin(Math.PI * k);
      still(ctx, e.part.look, cx - s / 2, cy - s / 2 - k * (e.part.rise ?? 0.6) * tile, s, s);
    },
    // A line of light from the caster, drawn out to the target, then fading.
    link(ctx, e, age, cx, cy, tile) {
      if (!e.fromPx) return;
      const k = age / e.ms;
      const [fx, fy] = e.fromPx;
      const p = Math.min(1, k / 0.35);
      const tx = fx + (cx - fx) * p, ty = fy + (cy - fy) * p;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = fadeOut(k, 0.4) * (e.part.alpha ?? 0.8);
      ctx.lineCap = 'round';
      for (const [w, c] of [[e.part.glowWidth ?? 0.14, e.part.glow ?? '#40c040'], [e.part.width ?? 0.05, e.part.color ?? '#d0ffc0']]) {
        ctx.strokeStyle = c;
        ctx.lineWidth = Math.max(1, tile * w);
        ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(tx, ty); ctx.stroke();
      }
    },
  };

  function clear() { live.length = 0; }

  return { trap, cast, active, draw, clear };
}
