// Something is holding a creature (or you): a web is drawn as a web over it; anything else
// (snare, bite, paralysis) as a ring; stone as a grey wash. Shapes, not just colors. Looks: visuals.held,
// or a picture from sprites.json heldLooks in Sprites mode. light(x, y): how lit the square is, 0-1.

export function createHeld(looks, spriteData, sprites, spritesOn) {
  function draw(ctx, camera, tile, dpr, kind, dx, dy, light) {
    const held = spritesOn() && spriteData?.heldLooks?.[kind];
    const heldSpr = held && sprites.item(held.look);
    if (heldSpr) { // a picture over the creature (sprites.json heldLooks), lit like its square
      const [x, y] = [Math.round(dx), Math.round(dy)];
      const s = tile * (held.size ?? 1);
      ctx.globalAlpha = held.alpha ?? 1;
      sprites.drawShaded(ctx, heldSpr, camera.originX + (dx + 0.5) * tile - s / 2, camera.originY + (dy + 0.5 - (held.lift ?? 0)) * tile - s / 2, s, s,
        1 - sprites.memoryDarkness * (1 - light(x, y)), null, 0, dpr);
      ctx.globalAlpha = 1;
      return;
    }
    const look = looks[kind] ?? looks.default;
    const cx = camera.originX + (dx + 0.5) * tile;
    const cy = camera.originY + (dy + 0.5) * tile;
    if (look.style === 'stone') { // turned to stone: a grey wash over the square
      ctx.save();
      ctx.globalAlpha = look.alpha;
      ctx.fillStyle = look.color;
      ctx.fillRect(camera.originX + dx * tile, camera.originY + dy * tile, tile, tile);
      ctx.restore();
      return;
    }
    const r = tile * 0.46;
    ctx.save();
    ctx.globalAlpha = look.alpha;
    ctx.strokeStyle = look.color;
    ctx.lineWidth = Math.max(1, tile * look.lineWidth);
    ctx.beginPath();
    if (look.style === 'web') {
      for (let i = 0; i < 8; i++) { // spokes
        const a = (Math.PI / 4) * i + Math.PI / 8;
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
      for (const ring of [0.45, 0.8]) { // two rings of thread
        for (let i = 0; i <= 8; i++) {
          const a = (Math.PI / 4) * i + Math.PI / 8;
          const [x, y] = [cx + Math.cos(a) * r * ring, cy + Math.sin(a) * r * ring];
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
      }
    } else {
      ctx.setLineDash([tile * 0.08, tile * 0.06]);
      ctx.arc(cx, cy, r * 0.9, 0, Math.PI * 2);
    }
    ctx.stroke();
    ctx.restore();
  }
  return { draw };
}
