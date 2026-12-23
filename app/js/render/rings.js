// Rings spreading out from you: Wait = Search draws a thin ring over the squares round you
// (visuals.searchRing); each step draws the same ring much fainter, out as far as a sleeper
// hears you (visuals.stepRing, Eric 2026-12-23). Both fade over searchRing.ms.

export function createRings(visuals, now) {
  const rings = []; // { x, y, reach, start, faint }

  function add(x, y, reach, faint = 1) { rings.push({ x, y, reach, start: now(), faint }); }

  // A step: false when step rings are off.
  function step(x, y, noise = 0) {
    const look = visuals.stepRing;
    if (!look) return false;
    add(x, y, Math.max(1, (look.baseReach ?? 2) + noise), look.alphaScale ?? 0.25);
    return true;
  }

  function draw(ctx, camera, tile) {
    const look = visuals.searchRing;
    if (!look) { rings.length = 0; return; }
    for (const p of [...rings]) {
      // At least 0: a redraw outside a frame (a setting changed) reads the last frame's time, which can be before the start.
      const t = Math.max(0, (now() - p.start) / look.ms);
      if (t >= 1) { rings.splice(rings.indexOf(p), 1); continue; }
      const k = 1 - (1 - t) * (1 - t); // fast, then slowing
      ctx.globalAlpha = look.alpha * (1 - t) * p.faint;
      ctx.strokeStyle = look.color;
      ctx.lineWidth = Math.max(1, tile * 0.04);
      ctx.beginPath();
      ctx.arc(camera.originX + (p.x + 0.5) * tile, camera.originY + (p.y + 0.5) * tile, tile * (0.3 + k * (look.radius + (p.reach - 1) - 0.3)), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  return { add, step, draw, clear: () => { rings.length = 0; }, active: () => rings.length > 0 };
}
