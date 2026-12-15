// Creatures you hear but can't see (game/hearing.js, event 'fx:heard'): footprints pointing the
// way each one went, or spreading rings for those with no feet and anything in water. A fainter
// mark is left where it came from, so a few turns read as a trail. All fade over visuals.heard.fadeMs.

export function createHeard(look, now) {
  const marks = []; // { x, y, fromX, fromY, size, kind, start }

  // Two small prints side by side, the leading one a little ahead, pointing along angle a.
  function feet(ctx, cx, cy, a, tile) {
    const len = tile * 0.13;
    const wid = tile * 0.07;
    const side = tile * 0.1;
    for (const [s, ahead] of [[-1, 0.08], [1, -0.08]]) {
      const px = cx + Math.cos(a + Math.PI / 2) * side * s + Math.cos(a) * ahead * tile;
      const py = cy + Math.sin(a + Math.PI / 2) * side * s + Math.sin(a) * ahead * tile;
      ctx.beginPath();
      ctx.ellipse(px, py, len, wid, a, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function rings(ctx, cx, cy, t, tile) {
    const r = tile * (0.14 + 0.3 * t);
    ctx.lineWidth = Math.max(1, tile * 0.04);
    for (const f of [1, 0.55]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r * f, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  return {
    add(steps) { const t = now(); for (const s of steps) marks.push({ ...s, start: t }); },
    clear() { marks.length = 0; },
    active() { return marks.length > 0; },

    // seen(x, y): whether that square is in view (a mark there is dropped: you can see what's there).
    draw(ctx, camera, tile, seen) {
      for (let i = marks.length - 1; i >= 0; i--) {
        const m = marks[i];
        const t = (now() - m.start) / look.fadeMs;
        if (t >= 1) { marks.splice(i, 1); continue; }
        const style = look[m.kind] ?? look.feet;
        const a = Math.atan2(m.y - m.fromY, m.x - m.fromX);
        ctx.save();
        ctx.fillStyle = style.color;
        ctx.strokeStyle = style.color;
        for (const [x, y, strength] of [[m.fromX, m.fromY, look.trailAlpha], [m.x, m.y, 1]]) {
          if (seen(x, y)) continue;
          ctx.globalAlpha = style.alpha * strength * (1 - t);
          const cx = camera.originX + (x + m.size / 2) * tile;
          const cy = camera.originY + (y + m.size / 2) * tile;
          if (m.kind === 'ripple') rings(ctx, cx, cy, t, tile);
          else feet(ctx, cx, cy, a, tile);
        }
        ctx.restore();
      }
    },
  };
}
