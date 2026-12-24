// Treasure Hunter perk: a gold outline on each crate, barrel or heap that still holds something
// (state.treasureMarks, kept by game/camp-loot.js markTreasure). Look: visuals.json treasureGlow.

export function drawTreasureGlow(ctx, camera, tile, state, look) {
  const marks = state.treasureMarks;
  if (!look || !marks?.size || !state.player?.treasureHunter) return;
  const inset = tile * look.inset;
  ctx.save();
  ctx.strokeStyle = look.color;
  ctx.globalAlpha = look.alpha;
  ctx.lineWidth = Math.max(1, tile * look.width);
  for (const k of marks) {
    if (!state.memory?.has(k)) continue;
    const [x, y] = k.split(',').map(Number);
    ctx.strokeRect(camera.originX + x * tile + inset, camera.originY + y * tile + inset, tile - inset * 2, tile - inset * 2);
  }
  ctx.restore();
}
