// Canvas renderer. Listens for 'state:changed' and 'preview:changed'; emits 'camera:changed'
// so input can convert taps to tiles. Look comes from data/visuals.json.

import { EventBus } from '../core/event-bus.js';
import { getCell, key } from '../game/grid.js';

export function createRenderer(canvas, visuals, maxDpr) {
  const ctx = canvas.getContext('2d');
  const tile = visuals.tileSize;
  let state = null;
  let preview = null;
  let targeting = null; // { valid: [[x,y]], target: [x,y] | null, region: [[x,y]] }
  let camera = { originX: 0, originY: 0, tile, cssWidth: 0, cssHeight: 0 };

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    camera.cssWidth = rect.width;
    camera.cssHeight = rect.height;
    draw();
  }

  function updateCamera() {
    const { player } = state;
    // Player tile centered in the view.
    camera.originX = camera.cssWidth / 2 - (player.x + 0.5) * tile;
    camera.originY = camera.cssHeight / 2 - (player.y + 0.5) * tile;
    EventBus.emit('camera:changed', { ...camera });
  }

  const lightAt = (x, y) => state.light.get(key(x, y));

  function brightness(x, y) {
    return lightAt(x, y)?.brightness ?? 0;
  }

  function tint(x, y, strength, light) {
    const cell = lightAt(x, y);
    if (!cell || strength <= 0) return;
    const [r, g, b] = cell.rgb;
    ctx.globalAlpha = strength * light;
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    return true;
  }

  function drawGlyph(glyph, color, px, py, alpha = 1) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillText(glyph, px + tile / 2, py + tile / 2 + 1);
    ctx.globalAlpha = 1;
  }

  // Visible tiles draw the remembered (dark) look first, then the lit look on top
  // at the light's brightness, so the edge of the light fades smoothly into darkness.
  function drawTerrain(cell, px, py, visible, light) {
    const look = visuals.terrain[cell];
    if (!look) return;
    if (look.fill) {
      const inset = look.fillInset ?? 1;
      ctx.fillStyle = look.memoryFill;
      ctx.fillRect(px + inset, py + inset, tile - inset * 2, tile - inset * 2);
      if (visible) {
        ctx.globalAlpha = light;
        ctx.fillStyle = look.fill;
        ctx.fillRect(px + inset, py + inset, tile - inset * 2, tile - inset * 2);
        ctx.globalAlpha = 1;
      }
    }
    if (look.glyph) {
      drawGlyph(look.glyph, look.memoryColor, px, py);
      if (visible) drawGlyph(look.glyph, look.color, px, py, light);
    }
  }

  // Tile states (burning, frozen, electrified, steam) drawn over terrain.
  function drawStates(x, y, px, py, visible) {
    const s = state.env.get(key(x, y));
    if (!s || !visible) return;
    const looks = visuals.states;
    if (s.frozen) {
      ctx.globalAlpha = looks.frozen.alpha;
      ctx.fillStyle = looks.frozen.fill;
      ctx.fillRect(px, py, tile, tile);
      ctx.globalAlpha = 1;
    }
    if (s.steam) {
      ctx.globalAlpha = looks.steam.alpha;
      ctx.fillStyle = looks.steam.fill;
      ctx.fillRect(px, py, tile, tile);
      ctx.globalAlpha = 1;
    }
    if (s.burning) {
      // Flames replace the tile's own glyph; they dim as the fire burns out.
      const strength = 0.5 + 0.5 * (s.burning.turnsLeft / s.burning.total);
      ctx.fillStyle = looks.burning.fill;
      ctx.fillRect(px, py, tile, tile);
      drawGlyph(looks.burning.glyph, looks.burning.color, px, py, strength);
    }
    if (s.electrified) drawGlyph(looks.electrified.glyph, looks.electrified.color, px, py);
  }

  function tintTile(x, y, px, py, light) {
    if (tint(x, y, visuals.light.tintStrength, light)) {
      ctx.fillRect(px, py, tile, tile);
      ctx.globalAlpha = 1;
    }
  }

  function drawMap() {
    const { grid } = state;
    const x0 = Math.max(0, Math.floor(-camera.originX / tile));
    const y0 = Math.max(0, Math.floor(-camera.originY / tile));
    const x1 = Math.min(grid.width - 1, Math.ceil((camera.cssWidth - camera.originX) / tile));
    const y1 = Math.min(grid.height - 1, Math.ceil((camera.cssHeight - camera.originY) / tile));

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const k = key(x, y);
        const visible = state.visible.has(k);
        if (!visible && !state.memory.has(k)) continue;
        const px = camera.originX + x * tile;
        const py = camera.originY + y * tile;
        const light = visible ? brightness(x, y) : 0;
        drawTerrain(getCell(grid, x, y), px, py, visible, light);
        if (visible) tintTile(x, y, px, py, light);
        drawStates(x, y, px, py, visible);
      }
    }
  }

  function drawPreview() {
    if (!preview || !preview.length) return;
    ctx.fillStyle = visuals.pathPreview.color;
    preview.forEach(([x, y], i) => {
      const last = i === preview.length - 1;
      const px = camera.originX + x * tile;
      const py = camera.originY + y * tile;
      if (last) {
        ctx.strokeStyle = visuals.pathPreview.target;
        ctx.lineWidth = 2;
        ctx.strokeRect(px + 2, py + 2, tile - 4, tile - 4);
      } else {
        ctx.fillRect(px + tile * 0.4, py + tile * 0.4, tile * 0.2, tile * 0.2);
      }
    });
  }

  function mixColor(hex, rgb, amount) {
    const n = parseInt(hex.slice(1), 16);
    const base = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    const out = base.map((c, i) => Math.round(c + (rgb[i] - c) * amount));
    return `rgb(${out[0]},${out[1]},${out[2]})`;
  }

  // Draws a glyph lit by the light on its tile, its color shifted toward that light's color.
  function drawLit(look, x, y, minBrightness = visuals.light.actorMinBrightness) {
    const cell = lightAt(x, y);
    const lit = Math.max(minBrightness, cell?.brightness ?? 0);
    const color = cell ? mixColor(look.color, cell.rgb, visuals.light.actorTintStrength) : look.color;
    drawGlyph(look.glyph, color, camera.originX + x * tile, camera.originY + y * tile, lit);
  }

  function drawTargeting() {
    if (!targeting) return;
    const t = visuals.targeting;
    const box = ([x, y], color, fill) => {
      const px = camera.originX + x * tile;
      const py = camera.originY + y * tile;
      if (fill) { ctx.fillStyle = color; ctx.fillRect(px, py, tile, tile); } else {
        ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.strokeRect(px + 2, py + 2, tile - 4, tile - 4);
      }
    };
    (targeting.region ?? []).forEach((c) => box(c, t.mayBurn, true));
    targeting.valid.forEach((c) => box(c, t.valid, false));
    if (targeting.target) box(targeting.target, t.target, false);
  }

  function drawActors() {
    for (const g of state.groundLights) {
      if (state.visible.has(key(g.x, g.y))) drawLit(visuals.groundLights[g.source], g.x, g.y);
    }
    for (const m of state.monsters) {
      if (state.visible.has(key(m.x, m.y))) drawLit(visuals.actors[m.type], m.x, m.y);
    }
    drawLit(visuals.actors.player, state.player.x, state.player.y, 1);
  }

  function draw() {
    ctx.fillStyle = visuals.background;
    ctx.fillRect(0, 0, camera.cssWidth, camera.cssHeight);
    if (!state) return;
    updateCamera();
    ctx.font = visuals.font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawMap();
    drawPreview();
    drawTargeting();
    drawActors();
  }

  EventBus.on('state:changed', (s) => { state = s; draw(); });
  EventBus.on('preview:changed', (p) => { preview = p; draw(); });
  EventBus.on('targeting:changed', (t) => { targeting = t; draw(); });
  new ResizeObserver(resize).observe(canvas);
  resize();

  return { draw };
}
