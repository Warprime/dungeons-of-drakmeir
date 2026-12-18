// Level up: a burst of gold on the hero before the perk card comes up (Eric 2026-12-17: the card
// came so fast a click on the map picked a perk by accident). Both display modes. 'fx:levelUp' { text }
// from ui/level-ui.js (text: the words, text.json levelUp.banner); the look is visuals.json levelUpFx. Looks only: no game random numbers.

export function createLevelUpFx(visuals, now) {
  const live = []; // { start, text }
  const look = () => visuals.levelUpFx;

  const add = (e) => { if (look()) live.push({ start: now(), text: e?.text ?? '' }); };
  const active = () => live.length > 0;
  const clear = () => { live.length = 0; };

  // pos: the hero's drawn square (it may still be sliding), in squares.
  function draw(ctx, camera, tile, pos, font) {
    const l = look();
    if (!l) return;
    for (let i = live.length - 1; i >= 0; i--) {
      const t = (now() - live[i].start) / l.ms;
      if (t >= 1) { live.splice(i, 1); continue; }
      const [px, py] = pos();
      const cx = camera.originX + (px + 0.5) * tile;
      const cy = camera.originY + (py + 0.5) * tile;
      const fade = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
      ctx.save();
      // A column of light standing up out of the hero's square.
      const h = tile * l.pillarHeight * Math.min(1, t / 0.25);
      const w = tile * 0.7;
      const g = ctx.createLinearGradient(0, cy + tile * 0.4, 0, cy + tile * 0.4 - h);
      g.addColorStop(0, l.glow);
      g.addColorStop(1, 'rgba(255,240,160,0)');
      ctx.fillStyle = g;
      for (const [share, a] of [[1, 0.3], [0.65, 0.45], [0.3, 0.8]]) { // soft edges: a bright core in a fainter haze
        ctx.globalAlpha = l.pillarAlpha * fade * a;
        ctx.fillRect(cx - (w * share) / 2, cy + tile * 0.4 - h, w * share, h);
      }
      // Rings spreading out over the floor.
      ctx.strokeStyle = l.color;
      ctx.lineWidth = Math.max(1.5, tile * 0.06);
      for (let r = 0; r < l.rings; r++) {
        const k = (t - r * l.ringStagger) / (1 - r * l.ringStagger);
        if (k <= 0 || k >= 1) continue;
        ctx.globalAlpha = (1 - k) * 0.9;
        ctx.beginPath();
        ctx.arc(cx, cy, tile * (0.3 + k * l.ringRadius), 0, Math.PI * 2);
        ctx.stroke();
      }
      // Sparks flung up and out, falling back a little.
      ctx.fillStyle = l.color;
      const s = Math.max(2, tile * 0.09);
      for (let j = 0; j < l.sparks; j++) {
        const a = (j / l.sparks) * Math.PI * 2;
        const d = tile * l.sparkReach * Math.min(1, t * 1.6);
        const x = cx + Math.cos(a) * d * 0.8;
        const y = cy + Math.sin(a) * d * 0.5 - tile * (1.4 * t - 0.9 * t * t);
        ctx.globalAlpha = fade * (j % 2 ? 1 : 0.7);
        ctx.fillRect(x - s / 2, y - s / 2, s, s);
      }
      // The words, popping in above the hero.
      const pop = Math.min(1, t / 0.15);
      ctx.globalAlpha = fade;
      ctx.font = font(tile * l.fontScale * (0.6 + 0.4 * pop));
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = Math.max(2, tile * 0.08);
      ctx.strokeStyle = visuals.background;
      const ty = cy - tile * (1.25 + 0.3 * t);
      ctx.strokeText(live[i].text, cx, ty);
      ctx.fillStyle = l.color;
      ctx.fillText(live[i].text, cx, ty);
      ctx.restore();
    }
  }

  return { add, active, clear, draw };
}
