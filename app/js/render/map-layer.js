// The map layer (render/renderer.js hands it a view): terrain, water and what lies over it (bridges),
// things standing on the floor, known traps, tile states (fire, ice, steam, gas), coloured light, and
// the cached map canvas it is all drawn into once a turn. Split out of renderer.js (2026-12-17).
// v: live getters ctx (settable: the cache is drawn through it), state, dpr, camera; and the renderer's
// shared pieces (sprites, walls, water, data, glyph helpers, light, effect modules).

import { getCell, key } from '../game/grid.js?v=0.19.43';

export function createMapLayer(v) {
  const { sprites, walls, water, spriteData, visuals, terrainDefs, tile, mainFont, spritesOn, wallsOn, waterOn,
    drawGlyph, glyphText, toGrey, tint, brightness, darkSightAt, fireAlpha, fxSquares, fxAnims, floorKey, gasDots,
    now, fireStart } = v;

  // Things standing on the floor (chests, stairs, campfires, banners...) are drawn in front of the
  // wall rims, which reach half a square into the floor around rock: drawTerrain draws only the
  // floor under them, and drawStanding draws them after the walls.
  // A chest's picture is its type's (treasure.json: chest-iron ...), else the plain chest look.
  const chestLookAt = (x, y) => v.state.chests?.find((c) => c.x === x && c.y === y)?.type;
  // A square's look by the rock next to it (sprites.json terrainByWalls): a web in a corner is a corner web.
  function wallLook(cell, x, y) {
    const byWalls = spriteData?.terrainByWalls?.[cell];
    if (!byWalls) return null;
    const rock = (dx, dy) => { const c = getCell(v.state.grid, x + dx, y + dy); return c == null || walls.isRock(c); };
    if (!rock(0, -1)) return null;
    const w = rock(-1, 0); const e = rock(1, 0);
    return byWalls[w && !e ? 'nw' : e && !w ? 'ne' : 'n'] ?? null;
  }
  // A dungeon's own look for some terrain (sprites.json terrainByDungeon: cave stairs in the Black
  // Warren, wooden ones in the mine), else 'default', else the terrain's own pictures.
  const dungeonLook = (cell) => {
    const by = spriteData.terrainByDungeon;
    return by?.[v.state.run?.dungeon]?.[cell] ?? by?.default?.[cell] ?? null;
  };
  // One style per floor for terrain whose styles don't mix (sprites.json lookPerFloor: the spiked or
  // the caged brazier), picked from the floor's seed and number. Looks only.
  const floorLook = (cell) => {
    const looks = spriteData.lookPerFloor?.[cell];
    if (!Array.isArray(looks) || !looks.length) return null;
    let h = 0;
    for (const ch of floorKey()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return looks[h % looks.length];
  };
  const terrainSprite = (cell, x, y) => {
    const type = cell === 'chest' ? chestLookAt(x, y) : null;
    // An opened chest keeps its kind's look (v.state.openChests, game/chests.js), else the plain one.
    const opened = cell === 'chest-open' ? v.state.openChests?.find((c) => c.x === x && c.y === y)?.type : null;
    const byWalls = wallLook(cell, x, y);
    const own = dungeonLook(cell) ?? floorLook(cell);
    return (type && sprites.terrain(`chest-${type}`, x, y)) || (opened && sprites.terrain(`chest-open-${opened}`, x, y)) || (byWalls && sprites.terrain(byWalls, x, y))
      || (own && sprites.terrain(own, x, y)) || sprites.terrain(cell, x, y);
  };
  // Sprites mode: a bridge over the water under it, its picture (steps running up the square) turned
  // to cross the river: the way the bridge runs, or across the water beside it. sprites.json overWater.
  // Does this span (a bridge) run east-west? Its neighbours say: the same terrain beside it, or water only above/below.
  function spansAcross(cell, x, y) {
    const at = (dx, dy) => getCell(v.state.grid, x + dx, y + dy);
    const wet = (dx, dy) => !!terrainDefs[at(dx, dy)]?.waterDepth;
    return at(-1, 0) === cell || at(1, 0) === cell || ((wet(0, -1) || wet(0, 1)) && !(wet(-1, 0) || wet(1, 0)));
  }
  function drawOverWater(cell, px, py, visible, light, x, y) {
    const ow = spriteData.overWater[cell];
    const across = spansAcross(cell, x, y);
    const own = across && ow.across ? sprites.terrain(ow.across, x, y) : null; // its own east-west picture
    const spr = own ?? sprites.terrain(cell, x, y);
    const floor = sprites.terrain('floor', x, y);
    if (!spr || !floor || !waterOn()) return false;
    sprites.drawTile(v.ctx, floor, px, py, tile, v.dpr);
    water.drawAt(v.ctx, x, y, px, py, tile, v.dpr);
    v.ctx.save();
    v.ctx.translate(px + tile / 2, py + tile / 2);
    if (across && !own) v.ctx.rotate(Math.PI / 2);
    sprites.drawTile(v.ctx, spr, -tile / 2, -tile / 2, tile, v.dpr);
    v.ctx.restore();
    v.ctx.globalAlpha = sprites.memoryDarkness * (visible ? 1 - light : 1);
    v.ctx.fillStyle = '#000';
    v.ctx.fillRect(px, py, tile, tile);
    v.ctx.globalAlpha = 1;
    return true;
  }
  // The posts at a span's ends (sprites.json overWater ends), drawn after all the ground: they reach over the land.
  function drawSpanEnds(cell, px, py, visible, light, x, y) {
    const ends = spriteData?.overWater?.[cell]?.ends;
    if (!ends || !waterOn()) return;
    const across = spansAcross(cell, x, y);
    const sides = across ? [['w', -1, 0], ['e', 1, 0]] : [['n', 0, -1], ['s', 0, 1]];
    const shade = 1 - sprites.memoryDarkness * (visible ? 1 - light : 1);
    for (const [side, dx, dy] of sides) {
      const end = ends[side];
      if (!end || getCell(v.state.grid, x + dx, y + dy) === cell) continue;
      const spr = sprites.terrain(end.look, x, y);
      if (spr) sprites.drawShaded(v.ctx, spr, px + (end.at[0] ?? 0) * tile, py + (end.at[1] ?? 0) * tile, tile, tile, shade, null, 0, v.dpr);
    }
  }
  const stands = (cell) => (spriteData.dualWalls?.inFront ?? []).includes(cell); // a sprite with floor showing round it
  const standsInFront = (cell) => wallsOn() && stands(cell);
  const glyphOnFloorFor = (cell, spr) => !spr && spritesOn() && spriteData.glyphTerrainOnFloor && !visuals.terrain[cell]?.fill;

  function drawTerrain(cell, px, py, visible, light, x, y, grey = false) {
    if (wallsOn() && walls.isRock(cell)) cell = 'floor'; // the rock itself is drawn by walls.js, over this
    if (waterOn() && water.isWater(cell)) {
      const under = sprites.terrain('floor', x, y);
      if (under) {
        sprites.drawTile(v.ctx, under, px, py, tile, v.dpr);
        water.drawAt(v.ctx, x, y, px, py, tile, v.dpr);
        v.ctx.globalAlpha = sprites.memoryDarkness * (visible ? 1 - light : 1);
        v.ctx.fillStyle = '#000';
        v.ctx.fillRect(px, py, tile, tile);
        v.ctx.globalAlpha = 1;
        return;
      }
    }
    if (spritesOn() && spriteData?.overWater?.[cell] && drawOverWater(cell, px, py, visible, light, x, y)) return;
    let spr = spritesOn() ? terrainSprite(cell, x, y) : null;
    // Glyph-only terrain (webs, stairs) sits on a floor sprite instead of a black square.
    let glyphOnFloor = glyphOnFloorFor(cell, spr);
    if (wallsOn() && (glyphOnFloor || (spr && standsInFront(cell)))) { spr = null; glyphOnFloor = true; cell = 'floor'; }
    if (glyphOnFloor) spr = sprites.terrain('floor', x, y);
    else if (spr && stands(cell)) { const under = sprites.terrain('floor', x, y); if (under) sprites.drawTile(v.ctx, under, px, py, tile, v.dpr); }
    if (spr) {
      // Same fade as the glyph look: remembered tiles are dark, lit tiles brighten toward full.
      const under = spriteData.terrainUnderlay?.[cell];
      if (under) { v.ctx.fillStyle = under; v.ctx.fillRect(px, py, tile, tile); }
      sprites.drawTile(v.ctx, spr, px, py, tile, v.dpr);
      v.ctx.globalAlpha = sprites.memoryDarkness * (visible ? 1 - light : 1);
      v.ctx.fillStyle = '#000';
      v.ctx.fillRect(px, py, tile, tile);
      v.ctx.globalAlpha = 1;
      if (!glyphOnFloor || cell === 'floor') return;
      const g = visuals.terrain[cell];
      drawGlyph(g.glyph, visible ? g.color : g.memoryColor, px, py, visible ? Math.max(0.35, light) : 1);
      return;
    }
    const look = visuals.terrain[cell];
    if (!look) return;
    if (look.fill) {
      const inset = look.fillInset ?? 1;
      v.ctx.fillStyle = look.memoryFill;
      v.ctx.fillRect(px + inset, py + inset, tile - inset * 2, tile - inset * 2);
      if (visible) {
        v.ctx.globalAlpha = light;
        v.ctx.fillStyle = grey ? toGrey(look.fill) : look.fill;
        v.ctx.fillRect(px + inset, py + inset, tile - inset * 2, tile - inset * 2);
        v.ctx.globalAlpha = 1;
      }
    }
    if (look.stack) {
      drawStack(look, look.memoryColor, px, py, 1, x, y);
      if (visible) drawStack(look, grey ? toGrey(look.color) : look.color, px, py, light, x, y);
    } else if (look.glyph) {
      drawGlyph(look.glyph, look.memoryColor, px, py);
      if (visible) drawGlyph(look.glyph, grey ? toGrey(look.color) : look.color, px, py, light);
    }
  }

  // After the walls (Sprites mode with dual-grid walls): what stands on the floor, over the rims.
  function drawStanding(cell, px, py, visible, light, x, y) {
    if (walls.isRock(cell) || cell === 'floor') return;
    const spr = terrainSprite(cell, x, y);
    if (spr && standsInFront(cell)) {
      // Only the picture's own pixels are shaded: the floor under it was shaded already (drawTerrain),
      // and a black square over the whole tile darkened it twice (a dark box round barrels and chests).
      sprites.drawShaded(v.ctx, spr, px, py, tile, tile, 1 - sprites.memoryDarkness * (visible ? 1 - light : 1), null, 0, v.dpr);
      return;
    }
    if (!glyphOnFloorFor(cell, spr)) return;
    const g = visuals.terrain[cell];
    if (g?.glyph) drawGlyph(g.glyph, visible ? g.color : g.memoryColor, px, py, visible ? Math.max(0.35, light) : 1);
  }

  // Water: the glyph stacked look.stack times (1 = ankle deep ... 5 = too deep to wade), so depth
  // reads by count, not by shade. Rows shift sideways in a wave that runs across neighbouring tiles.
  function drawStack(look, color, px, py, alpha, x, y) {
    const n = look.stack;
    const scale = n <= 1 ? 1 : n <= 3 ? 0.72 : 0.58;
    const gap = tile / (n + 1);
    v.ctx.globalAlpha = alpha;
    v.ctx.fillStyle = color;
    for (let i = 0; i < n; i++) {
      const shift = ((x + y + i) % 2 ? 1 : -1) * tile * 0.1;
      v.ctx.save();
      v.ctx.translate(px + tile / 2 + shift, py + gap * (i + 1) + 1);
      v.ctx.scale(scale, scale);
      glyphText(look.glyph, 0, 0);
      v.ctx.restore();
    }
    v.ctx.globalAlpha = 1;
  }

  // Tile states (burning, frozen, electrified, steam) drawn over terrain.
  function drawStates(x, y, px, py, visible, light = 1) {
    const s = v.state.env.get(key(x, y));
    if (!s || !visible) return;
    const looks = visuals.states;
    if (s.frozen && !(spritesOn() && fxSquares.drawFrozen(v.ctx, x, y, px, py, tile, light))) { // Sprites: an ice sheet (fx-squares.js)
      v.ctx.globalAlpha = looks.frozen.alpha;
      v.ctx.fillStyle = looks.frozen.fill;
      v.ctx.fillRect(px, py, tile, tile);
      v.ctx.globalAlpha = 1;
    }
    if (s.steam && !spritesOn()) { // Sprites: puffs rising (fx-squares.js)
      v.ctx.globalAlpha = looks.steam.alpha;
      v.ctx.fillStyle = looks.steam.fill;
      v.ctx.fillRect(px, py, tile, tile);
      v.ctx.globalAlpha = 1;
    }
    if (s.burning) {
      // Flames replace the tile's own glyph; they fade in when they spread and dim as they burn out.
      // Half flames (e.g. a Potion of Flame's outer ring) draw fainter.
      const appear = fireAlpha(key(x, y)) * ((s.burning.intensity ?? 1) < 1 ? looks.burning.halfAlpha : 1);
      const strength = (0.5 + 0.5 * (s.burning.turnsLeft / s.burning.total)) * appear;
      v.ctx.globalAlpha = appear * (spritesOn() ? looks.burning.spriteFill ?? 1 : 1);
      v.ctx.fillStyle = looks.burning.fill;
      v.ctx.fillRect(px, py, tile, tile);
      v.ctx.globalAlpha = 1;
      if (!spritesOn()) drawGlyph(looks.burning.glyph, looks.burning.color, px, py, strength); // Sprites: flames (fx-fire.js)
    } else if (s.embers) {
      v.ctx.globalAlpha = spritesOn() ? looks.embers.spriteFill ?? 1 : 1;
      v.ctx.fillStyle = looks.embers.fill;
      v.ctx.fillRect(px, py, tile, tile);
      v.ctx.globalAlpha = 1;
      if (!spritesOn()) drawGlyph(looks.embers.glyph, looks.embers.color, px, py); // Sprites: embers rising (fx-fire.js)
    }
    if (s.electrified && !spritesOn()) drawGlyph(looks.electrified.glyph, looks.electrified.color, px, py); // Sprites: sparks (fx-squares.js)
    if (s.gas) drawGas(s.gas, px, py);
  }

  const knownTrapAt = (x, y) => v.state.traps?.find((t) => t.known && t.x === x && t.y === y);
  // Sprites mode: a known trap with a picture (terrain trap.<id>) lies on the floor, drawn with the
  // floor so wall rims stay over it. Shaded like the floor: remembered ones dark.
  const trapSprite = (trap, x, y) => (trap && spritesOn() ? sprites.terrain(`trap.${trap.id}`, x, y) : null);
  function drawTrapSprite(x, y, px, py, visible, light, grey) {
    const shade = 1 - sprites.memoryDarkness * (visible && !grey ? 1 - light : 1);
    const spr = trapSprite(knownTrapAt(x, y), x, y) || (spritesOn() && sprites.decor(getCell(v.state.grid, x, y), x, y));
    if (spr) { sprites.drawShaded(v.ctx, spr, px, py, tile, tile, shade, null, 0, v.dpr); return; }
    // A trap that went off and left something behind (a snapped tripwire): sprites.json spentTraps.
    const spent = spritesOn() && v.state.spentTraps?.find((t) => t.x === x && t.y === y);
    const look = spent && spriteData.spentTraps?.[spent.id];
    const pic = look && sprites.terrain(look.look, x, y);
    if (!pic) return;
    v.ctx.globalAlpha = look.alpha ?? 1;
    sprites.drawShaded(v.ctx, pic, px, py, tile, tile, shade, null, 0, v.dpr);
    v.ctx.globalAlpha = 1;
  }

  // Known traps replace the floor glyph. Remembered ones draw faint.
  function drawTrap(x, y, px, py, visible, light, grey) {
    const trap = knownTrapAt(x, y);
    const look = trap && visuals.traps?.[trap.id];
    if (!look || trapSprite(trap, x, y)) return; // drawn with the floor (drawTrapSprite)
    if (look.chestMark) { // a trapped chest keeps its own glyph and gets a warning corner
      if (grey) return;
      v.ctx.globalAlpha = visible ? 1 : visuals.traps.memoryAlpha;
      v.ctx.fillStyle = visuals.traps.chestMarkColor;
      v.ctx.beginPath();
      v.ctx.moveTo(px + tile - 2, py + 2);
      v.ctx.lineTo(px + tile - 2, py + tile * 0.35);
      v.ctx.lineTo(px + tile * 0.65, py + 2);
      v.ctx.fill();
      v.ctx.globalAlpha = 1;
      return;
    }
    v.ctx.fillStyle = visuals.background;
    v.ctx.fillRect(px + 1, py + 1, tile - 2, tile - 2);
    if (!visible) drawGlyph(look.glyph, look.color, px, py, visuals.traps.memoryAlpha);
    else drawGlyph(look.glyph, grey ? toGrey(look.color) : look.color, px, py, Math.max(visuals.traps.memoryAlpha, light));
  }

  // Gas: a haze that thickens with density, plus 1-3 dots (thin / thick / toxic) so the level
  // reads without relying on color. Sprites: a fainter haze (spriteFill), the clouds drift over it
  // (fx-squares.js drawGas).
  function drawGas(density, px, py) {
    const look = visuals.states.gas;
    const clouds = spritesOn() && fxSquares.drawsGas();
    v.ctx.globalAlpha = Math.min(look.maxAlpha, look.baseAlpha + look.alphaPerDensity * density) * (clouds ? look.spriteFill ?? 1 : 1);
    v.ctx.fillStyle = look.fill;
    v.ctx.fillRect(px, py, tile, tile);
    if (clouds) { v.ctx.globalAlpha = 1; return; }
    v.ctx.globalAlpha = 0.9;
    v.ctx.fillStyle = look.dot;
    const level = gasDots(density);
    const d = Math.max(2, Math.round(tile / 12));
    const spots = [[0.25, 0.25], [0.75, 0.25], [0.5, 0.75]];
    for (let i = 0; i < level; i++) v.ctx.fillRect(px + tile * spots[i][0] - d / 2, py + tile * spots[i][1] - d / 2, d, d);
    v.ctx.globalAlpha = 1;
  }

  function tintTile(x, y, px, py, light) {
    if (tint(x, y, visuals.light.tintStrength, light)) {
      // Sprites: color the tile like colored light (visuals.light.spriteTintBlend), not a flat wash
      // that would lift its shadows into a fog. ASCII keeps the wash: it is what lights the black floor.
      if (spritesOn()) v.ctx.globalCompositeOperation = visuals.light.spriteTintBlend ?? 'source-over';
      v.ctx.fillRect(px, py, tile, tile);
      v.ctx.globalCompositeOperation = 'source-over';
      v.ctx.globalAlpha = 1;
    }
  }

  function drawMap() {
    const { grid } = v.state;
    const x0 = Math.max(0, Math.floor(-v.camera.originX / tile));
    const y0 = Math.max(0, Math.floor(-v.camera.originY / tile));
    const x1 = Math.min(grid.width - 1, Math.ceil((v.camera.cssWidth - v.camera.originX) / tile));
    const y1 = Math.min(grid.height - 1, Math.ceil((v.camera.cssHeight - v.camera.originY) / tile));

    // How each square on screen is seen: null = never (stays black).
    const seen = (x, y) => {
      const k = key(x, y);
      const visible = v.state.visible.has(k);
      if (!visible && !v.state.memory.has(k)) return null;
      const grey = visible && v.state.darkSeen?.has(k);
      return { visible, grey, light: grey ? darkSightAt(x, y) : visible ? Math.max(brightness(x, y), darkSightAt(x, y)) : 0 };
    };
    const each = (fn) => {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const s = seen(x, y);
          if (s) fn(x, y, v.camera.originX + x * tile, v.camera.originY + y * tile, s);
        }
      }
    };
    if (waterOn()) water.update(grid, getCell);
    each((x, y, px, py, s) => { drawTerrain(getCell(grid, x, y), px, py, s.visible, s.light, x, y, s.grey); drawTrapSprite(x, y, px, py, s.visible, s.light, s.grey); });
    // Blood stains (fx-anims.js): on the floor, under wall rims and creatures; remembered squares dim.
    if (spritesOn()) {
      fxAnims.drawStains(v.ctx, v.camera.originX, v.camera.originY, tile, v.state.run.turn, floorKey(), (x, y) => {
        const s = seen(x, y);
        return s && 1 - sprites.memoryDarkness * (s.visible ? 1 - s.light : 1);
      });
    }
    if (wallsOn()) {
      // Same darkening as terrain sprites: remembered squares dark, lit squares toward full.
      const shadeAt = (x, y) => {
        const s = seen(x, y);
        return s && 1 - sprites.memoryDarkness * (s.visible ? 1 - s.light : 1);
      };
      walls.draw(v.ctx, { x0, y0, x1, y1 }, v.camera.originX, v.camera.originY, tile, v.dpr, (x, y) => getCell(grid, x, y), shadeAt);
      each((x, y, px, py, s) => drawStanding(getCell(grid, x, y), px, py, s.visible, s.light, x, y));
    }
    if (spritesOn()) each((x, y, px, py, s) => drawSpanEnds(getCell(grid, x, y), px, py, s.visible, s.light, x, y));
    each((x, y, px, py, s) => {
      if (s.visible && !s.grey) tintTile(x, y, px, py, s.light);
      drawTrap(x, y, px, py, s.visible, s.light, s.grey);
      drawStates(x, y, px, py, s.visible, s.light);
    });
  }

  // The map layer (terrain, walls, traps, light, fire, gas) only changes when a turn happens, but a
  // slide redraws the screen every frame, and redrawing every sprite each frame stuttered on phones
  // (Sprites mode: several draws per square). So the map is drawn once per turn into a canvas a few
  // squares bigger than the screen, and each frame copies it into place. Drawn directly while a new
  // fire fades in (the only part of it that changes with time).
  const MAP_MARGIN = 3; // squares past each edge of the screen, so a slide never runs off the cache
  const mapCache = { canvas: null, valid: false, x0: 0, y0: 0, x1: -1, y1: -1, dpr: 0 };
  function invalidateMap() { mapCache.valid = false; }
  function fireFading() {
    const t = now();
    for (const start of fireStart.values()) if (t - start < visuals.animation.fireFadeMs) return true;
    return false;
  }
  function drawMapLayer() {
    if (fireFading()) { drawMap(); return; }
    const c = mapCache;
    const x0 = Math.floor(-v.camera.originX / tile); const y0 = Math.floor(-v.camera.originY / tile);
    const x1 = Math.ceil((v.camera.cssWidth - v.camera.originX) / tile); const y1 = Math.ceil((v.camera.cssHeight - v.camera.originY) / tile);
    if (!c.valid || c.dpr !== v.dpr || x0 < c.x0 || y0 < c.y0 || x1 > c.x1 || y1 > c.y1) {
      buildMapCache(x0 - MAP_MARGIN, y0 - MAP_MARGIN, x1 + MAP_MARGIN, y1 + MAP_MARGIN);
    }
    const w = (c.x1 - c.x0 + 1) * tile; const h = (c.y1 - c.y0 + 1) * tile;
    v.ctx.imageSmoothingEnabled = false;
    v.ctx.drawImage(c.canvas, v.camera.originX + c.x0 * tile, v.camera.originY + c.y0 * tile, w, h);
  }
  function buildMapCache(x0, y0, x1, y1) {
    const c = mapCache;
    const w = (x1 - x0 + 1) * tile; const h = (y1 - y0 + 1) * tile;
    if (!c.canvas) c.canvas = document.createElement('canvas');
    const pw = Math.round(w * v.dpr); const ph = Math.round(h * v.dpr);
    if (c.canvas.width !== pw || c.canvas.height !== ph) { c.canvas.width = pw; c.canvas.height = ph; }
    const cctx = c.canvas.getContext('2d');
    cctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    cctx.clearRect(0, 0, w, h);
    cctx.font = mainFont; cctx.textAlign = 'center'; cctx.textBaseline = 'middle';
    // drawMap draws through the renderer's ctx at the camera's origin: point both at the cache for the moment
    // (the renderer's own glyph helpers draw through v.ctx too).
    const saved = { ctx: v.ctx, originX: v.camera.originX, originY: v.camera.originY, cssWidth: v.camera.cssWidth, cssHeight: v.camera.cssHeight };
    v.ctx = cctx;
    Object.assign(v.camera, { originX: -x0 * tile, originY: -y0 * tile, cssWidth: w, cssHeight: h });
    try { drawMap(); } finally {
      v.ctx = saved.ctx;
      Object.assign(v.camera, { originX: saved.originX, originY: saved.originY, cssWidth: saved.cssWidth, cssHeight: saved.cssHeight });
    }
    Object.assign(c, { valid: true, x0, y0, x1, y1, dpr: v.dpr });
  }

  return { drawMapLayer, invalidateMap };
}
