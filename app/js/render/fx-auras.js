// Effects that stay on a creature from turn to turn (effects phase 6):
//   channel: a caster charging its big spell ('fx:channel' { id, kind } from game/monster-casting.js;
//            it lasts while the monster is channeling): a glow pulsing in the spell's colour and
//            sparks spiralling in. Both display modes: it warns you to get out of the way.
//   burning: you on fire after drinking a Potion of Flame (player.conditions.burning): flames
//            from the fire strip over you (Sprites mode).
//   poisoned: you poisoned (player.conditions.poison): green-brown motes drifting up off you and
//            fading (Eric 2026-12-24). Both display modes.
// Moves at visuals.json fx.auras.fps (the screen redraws at the fire's pace while one is in sight).
// Looks only: the motion comes from the time and the creature's id, never the game's randomness.

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

// Two unrelated numbers 0-1 for one mote (an integer mix: neighbours don't line up).
function mix(i, salt) {
  let h = Math.imul(i * 374761393 + salt * 668265263, 1274126177);
  h ^= h >>> 13;
  h = Math.imul(h, 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function createFxAuras(spriteData, sprites, visuals, now) {
  const look = () => visuals.fx.auras ?? {};
  const kinds = new Map(); // monster id -> spell kind (fire, cold, lightning, death)

  function channel({ id, kind }) { kinds.set(id, kind ?? 'death'); }

  // o: { state, visible(x, y), sprites (on) }
  const channeling = (state, visible) => state.monsters.filter((m) => (m.channeling || m.breathCone) && m.hp > 0 && !m.hidden && visible(m.x, m.y));
  const burning = (state, spritesOn) => spritesOn && state.player.conditions?.burning?.turns > 0 && !!spriteData?.fxStrips?.fire;
  const poisoned = (state) => !!state.player.conditions?.poison && !state.dead && !!look().poisoned;
  const active = (state, visible, spritesOn) => channeling(state, visible).length > 0 || burning(state, spritesOn) || poisoned(state);

  // pos(id, x, y): where a creature is drawn (it may be sliding), in squares.
  function draw({ ctx, camera, tile, state, visible, spritesOn, pos }) {
    const t = now();
    const ch = look().channel;
    // A breath being drawn (game/breath.js): its cone shown on the floor, pulsing in its colour.
    const cone = look().breathCone;
    if (cone) {
      const pulse = 0.5 + 0.5 * Math.sin((t / (cone.pulseMs ?? 500)) * Math.PI * 2);
      for (const m of channeling(state, visible)) {
        // m.warnArea: the squares a big spell around its caster will hit (the Banshee's Wail, game/monster-casting.js).
        const squares = m.breathCone ?? m.warnArea;
        if (!squares) continue;
        ctx.fillStyle = visuals.fx.dotColors?.[m.breathCone ? m.breathKind ?? 'fire' : kinds.get(m.id) ?? 'death'] ?? '#ff9a30';
        ctx.globalAlpha = (cone.alphaMin ?? 0.18) + ((cone.alphaMax ?? 0.4) - (cone.alphaMin ?? 0.18)) * pulse;
        for (const [x, y] of squares) {
          if (!visible(x, y)) continue;
          ctx.fillRect(camera.originX + x * tile + 1, camera.originY + y * tile + 1, tile - 2, tile - 2);
        }
      }
      ctx.globalAlpha = 1;
    }
    if (ch) {
      for (const m of channeling(state, visible)) {
        const [dx, dy] = pos(m.id, m.x, m.y);
        const s = m.size ?? 1;
        drawChannel(ctx, ch, visuals.fx.dotColors?.[m.breathCone ? m.breathKind : kinds.get(m.id) ?? 'death'] ?? '#b070f0',
          camera.originX + (dx + s / 2) * tile, camera.originY + (dy + s / 2) * tile, tile * s, t, hash(m.id));
      }
    }
    const b = look().burning;
    if (b && burning(state, spritesOn)) {
      const [dx, dy] = pos('player', state.player.x, state.player.y);
      drawFlames(ctx, b, camera.originX + (dx + 0.5) * tile, camera.originY + (dy + 1) * tile, tile, t);
    }
    if (poisoned(state)) {
      const [dx, dy] = pos('player', state.player.x, state.player.y);
      drawMotes(ctx, look().poisoned, camera.originX + (dx + 0.5) * tile, camera.originY + (dy + 1) * tile, tile, t);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // Motes rising from the bottom of your square (bx, by): each starts somewhere across your body,
  // drifts up and sideways a little, and fades in then out. Square pixels, like the art.
  function drawMotes(ctx, pz, bx, by, tile, t) {
    const n = pz.count ?? 7;
    const period = pz.riseMs ?? 1500;
    const colors = pz.colors ?? ['#7a9a30'];
    const d = Math.max(2, Math.round(tile * (pz.size ?? 0.07)));
    ctx.save();
    for (let i = 0; i < n; i++) {
      const seed = mix(i, 1); // where across the body it starts
      const k = ((t / period) + mix(i, 2)) % 1; // 0 starting out, 1 gone (each on its own beat)
      const x = bx + (seed - 0.5) * tile * (pz.width ?? 0.6) + Math.sin(k * 6.283 + seed * 9) * tile * (pz.sway ?? 0.06);
      const y = by - tile * ((pz.from ?? 0.2) + k * (pz.rise ?? 1));
      ctx.globalAlpha = (pz.alpha ?? 0.85) * Math.sin(Math.PI * k);
      ctx.fillStyle = colors[i % colors.length];
      ctx.fillRect(Math.round(x - d / 2), Math.round(y - d / 2), d, d);
    }
    ctx.restore();
  }

  function drawChannel(ctx, ch, color, cx, cy, size, t, seed) {
    const pulse = 0.5 + 0.5 * Math.sin((t / (ch.pulseMs ?? 700)) * Math.PI * 2);
    const r = size * (ch.glowSize ?? 0.7) * (0.85 + 0.15 * pulse);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = (ch.glowAlpha ?? 0.45) * (0.6 + 0.4 * pulse);
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    // Sparks spiralling in from radius to the middle, one after another.
    const n = ch.sparks ?? 8;
    const period = ch.spiralMs ?? 900;
    const d = Math.max(2, Math.round(size * (ch.sparkSize ?? 0.07)));
    ctx.fillStyle = ch.sparkCore ?? '#ffffff';
    for (let i = 0; i < n; i++) {
      const k = ((t / period) + i / n + seed) % 1; // 0 at the rim, 1 at the middle
      const a = seed * 6.283 + i * (6.283 / n) + k * (ch.turns ?? 1.2) * 6.283;
      const rr = size * (ch.radius ?? 0.75) * (1 - k);
      ctx.globalAlpha = Math.sin(Math.PI * k);
      ctx.fillStyle = i % 2 ? color : (ch.sparkCore ?? '#ffffff');
      ctx.fillRect(Math.round(cx + Math.cos(a) * rr - d / 2), Math.round(cy + Math.sin(a) * rr * 0.8 - d / 2), d, d);
    }
    ctx.restore();
  }

  // Flames standing on the bottom of your square (bx, by), flickering between frames and mirrored.
  function drawFlames(ctx, b, bx, by, tile, t) {
    const info = spriteData.fxStrips.fire;
    const src = sprites.at({ sheet: info.sheet, col: 0, row: 0 });
    if (!src) return;
    const step = Math.floor(t / (1000 / (look().fps ?? 8)));
    const frames = b.frames ?? [3];
    const f = frames[step % frames.length];
    const w = tile * (b.size ?? 0.8) * (1 + ((step * 7) % 3 - 1) * (b.flicker ?? 0.06));
    const h = w * (1 + ((step * 5) % 3 - 1) * (b.flicker ?? 0.06));
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = b.alpha ?? 0.85;
    ctx.translate(bx, by - tile * (b.sink ?? 0.05));
    if (step % 2) ctx.scale(-1, 1);
    ctx.drawImage(src.img, f * info.size, 0, info.size, info.size, -w / 2, -h, w, h);
    ctx.restore();
  }

  function clear() { kinds.clear(); }

  return { channel, active, draw, clear };
}
