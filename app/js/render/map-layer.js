// The map layer (render/renderer.js hands it a view): terrain, water and what lies over it (bridges),
// things standing on the floor, known traps, tile states (fire, ice, steam, gas), coloured light, and
// the cached map canvas it is all drawn into once a turn. Split out of renderer.js (2026-12-17).
// v: live getters ctx (settable: the cache is drawn through it), state, dpr, camera; and the renderer's
// shared pieces (sprites, walls, water, data, glyph helpers, light, effect modules).

import { getCell, key } from '../game/grid.js?v=0.20.38';
import { drawShadows, drawReveal, collectLights, wallRects, spillAt as lightsSpillAt } from './light-layer.js?v=0.20.38';

export function createMapLayer(v) {
  const { sprites, walls, water, spriteData, visuals, terrainDefs, tile, mainFont, spritesOn, wallsOn, waterOn,
    drawGlyph, glyphText, toGrey, tint, brightness, darkSightAt, fireAlpha, fxSquares, fxAnims, floorKey, gasDots,
    now, fireStart } = v;

  // Smooth light (visuals.light.smooth, Sprites mode): squares are drawn without their own darkness,
  // then one darkness layer (and the light's colour) covers the map, a value per square blended across
  // square edges like the water's depth: each square's middle keeps its own light, its edges meet the
  // neighbour's halfway. Off: each square darkens on its own (hard steps at square edges).
  const smoothOn = () => spritesOn() && !!visuals.light.smooth;
  const darkOf = (visible, light) => sprites.memoryDarkness * (visible ? 1 - light : 1);
  const shadeFor = (visible, light) => (smoothOn() ? 1 : 1 - darkOf(visible, light));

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
  // The floor under things (and under water, rails, standing things): the dungeon's own floor if it has one.
  const floorSprite = (x, y) => { const own = dungeonLook('floor'); return (own && sprites.terrain(own, x, y)) || sprites.terrain('floor', x, y); };
  // Mine track (sprites.json rails): each track square's terrain says which sides its rails open to
  // (opens: ew, ns, nsew for a crossing, or a curve's two sides); a straight piece's picture comes from its
  // neighbours: where the line stops, its end piece on that side (end-n = the line's north end). A torn-up
  // square (rails.broken) shows a broken stub from one side. A cart stands on its rails.
  const rails = spriteData?.rails;
  const SIDE = { n: [0, -1, 's'], s: [0, 1, 'n'], e: [1, 0, 'w'], w: [-1, 0, 'e'] };
  const isRail = (cell) => !!(rails?.opens?.[cell] || (rails?.broken && cell === rails.broken));
  // Does the square on side s of (x, y) carry rails into this one?
  const railsFrom = (x, y, s) => {
    const [dx, dy, back] = SIDE[s];
    const c = getCell(v.state.grid, x + dx, y + dy);
    return !!rails.opens?.[c]?.includes(back) || c === rails.broken;
  };
  function railSprite(cell, x, y) {
    const look = (name) => sprites.terrain(rails.looks?.[name], x, y);
    if (rails?.broken && cell === rails.broken) {
      const ew = railsFrom(x, y, 'e') || railsFrom(x, y, 'w');
      const [a, b] = ew ? ['e', 'w'] : ['s', 'n'];       // stub from the a side breaks off toward b, or the other way
      return (x + y) % 2 ? look(`broken-${b}`) : look(`broken-${a}`);
    }
    const opens = rails?.opens?.[cell];
    if (!opens) return null;
    let name = opens;
    if (opens === 'ew' || opens === 'ns') {
      const [a, b] = opens;
      const ja = railsFrom(x, y, a);
      const jb = railsFrom(x, y, b);
      if (ja !== jb) name = `end-${ja ? b : a}`;
    }
    return look(name) ?? look(opens);
  }
  const terrainSprite = (cell, x, y) => {
    const type = cell === 'chest' ? chestLookAt(x, y) : null;
    // An opened chest keeps its kind's look (v.state.openChests, game/chests.js), else the plain one.
    const opened = cell === 'chest-open' ? v.state.openChests?.find((c) => c.x === x && c.y === y)?.type : null;
    const byWalls = wallLook(cell, x, y);
    // Terrain drawn as another (sprites.json drawAs: wet floor, the daylight grate square look like floor)
    // takes that terrain's dungeon look too: the mine's or the sewer's own floor, not the cave's.
    const own = dungeonLook(cell) ?? floorLook(cell) ?? (spriteData.drawAs?.[cell] ? dungeonLook(spriteData.drawAs[cell]) : null);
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
  // sprites.json overWater: an entry with 'as' is drawn like that one (the sewer bridges like the goblin bridge).
  function overWaterOf(cell) {
    const ow = spriteData?.overWater?.[cell];
    return ow?.as ? { ...spriteData.overWater[ow.as], ...ow } : ow;
  }
  function drawOverWater(cell, px, py, visible, light, x, y) {
    const ow = overWaterOf(cell);
    const across = spansAcross(cell, x, y);
    const own = across && ow.across ? sprites.terrain(ow.across, x, y) : null; // its own east-west picture
    const spr = own ?? sprites.terrain(cell, x, y);
    const floor = floorSprite(x, y);
    if (!spr || !floor || !waterOn()) return false;
    sprites.drawTile(v.ctx, floor, px, py, tile, v.dpr);
    water.drawAt(v.ctx, x, y, px, py, tile, v.dpr);
    v.ctx.save();
    v.ctx.translate(px + tile / 2, py + tile / 2);
    if (across && !own) v.ctx.rotate(Math.PI / 2);
    sprites.drawTile(v.ctx, spr, -tile / 2, -tile / 2, tile, v.dpr);
    v.ctx.restore();
    v.ctx.globalAlpha = 1 - shadeFor(visible, light);
    v.ctx.fillStyle = '#000';
    v.ctx.fillRect(px, py, tile, tile);
    v.ctx.globalAlpha = 1;
    return true;
  }
  // The posts at a span's ends (sprites.json overWater ends), drawn after all the ground: they reach over the land.
  function drawSpanEnds(cell, px, py, visible, light, x, y) {
    const ends = overWaterOf(cell)?.ends;
    if (!ends || !waterOn()) return;
    const across = spansAcross(cell, x, y);
    const sides = across ? [['w', -1, 0], ['e', 1, 0]] : [['n', 0, -1], ['s', 0, 1]];
    const shade = shadeFor(visible, light);
    for (const [side, dx, dy] of sides) {
      const end = ends[side];
      if (!end || getCell(v.state.grid, x + dx, y + dy) === cell) continue;
      const spr = sprites.terrain(end.look, x, y);
      if (spr) sprites.drawShaded(v.ctx, spr, px + (end.at[0] ?? 0) * tile, py + (end.at[1] ?? 0) * tile, tile, tile, shade, null, 0, v.dpr);
    }
  }
  const stands = (cell) => (spriteData.dualWalls?.inFront ?? []).includes(cell); // a sprite with floor showing round it
  const standsInFront = (cell) => wallsOn() && stands(cell);
  // A statue in Sprites mode is a stone figure the renderer draws with the creatures (renderer.js
  // drawStatues): the floor shows here, never its glyph. null when none of its looks has a picture.
  const figureAt = (cell, x, y) => (spritesOn() && visuals.terrain[cell]?.figures ? sprites.figureFor(visuals.terrain[cell].figures, x, y) : null);
  const glyphOnFloorFor = (cell, spr) => !spr && spritesOn() && spriteData.glyphTerrainOnFloor && !visuals.terrain[cell]?.fill;

  function drawTerrain(cell, px, py, visible, light, x, y, grey = false) {
    if (wallsOn() && walls.isRock(cell)) cell = 'floor'; // the rock itself is drawn by walls.js, over this
    if (waterOn() && water.isWater(cell)) {
      const under = floorSprite(x, y);
      if (under) {
        sprites.drawTile(v.ctx, under, px, py, tile, v.dpr);
        water.drawAt(v.ctx, x, y, px, py, tile, v.dpr);
        v.ctx.globalAlpha = 1 - shadeFor(visible, light);
        v.ctx.fillStyle = '#000';
        v.ctx.fillRect(px, py, tile, tile);
        v.ctx.globalAlpha = 1;
        return;
      }
    }
    if (spritesOn() && overWaterOf(cell) && drawOverWater(cell, px, py, visible, light, x, y)) return;
    // Rails on the floor (a cart's are drawn here too, the cart itself after the walls: drawStanding).
    const rail = spritesOn() ? railSprite(cell, x, y) : null;
    const railFloor = rail && floorSprite(x, y);
    if (railFloor) {
      sprites.drawTile(v.ctx, railFloor, px, py, tile, v.dpr);
      if (waterOn()) water.drawAt(v.ctx, x, y, px, py, tile, v.dpr); // water spilling over, under the rails
      sprites.drawTile(v.ctx, rail, px, py, tile, v.dpr);
      const cart = stands(cell) && !wallsOn() ? terrainSprite(cell, x, y) : null; // with the walls: drawStanding
      if (cart) sprites.drawTile(v.ctx, cart, px, py, tile, v.dpr);
      v.ctx.globalAlpha = 1 - shadeFor(visible, light);
      v.ctx.fillStyle = '#000';
      v.ctx.fillRect(px, py, tile, tile);
      v.ctx.globalAlpha = 1;
      return;
    }
    let spr = spritesOn() ? terrainSprite(cell, x, y) : null;
    // Glyph-only terrain (webs, stairs) sits on a floor sprite instead of a black square.
    let glyphOnFloor = glyphOnFloorFor(cell, spr);
    if (wallsOn() && (glyphOnFloor || (spr && standsInFront(cell)))) { spr = null; glyphOnFloor = true; cell = 'floor'; }
    if (glyphOnFloor) spr = floorSprite(x, y);
    else if (spr && stands(cell)) {
      const under = floorSprite(x, y);
      if (under) sprites.drawTile(v.ctx, under, px, py, tile, v.dpr);
      if (under && waterOn()) water.drawAt(v.ctx, x, y, px, py, tile, v.dpr); // water spilling over, under what stands here
    }
    if (spr) {
      // Same fade as the glyph look: remembered tiles are dark, lit tiles brighten toward full.
      const under = spriteData.terrainUnderlay?.[cell];
      if (under) { v.ctx.fillStyle = under; v.ctx.fillRect(px, py, tile, tile); }
      sprites.drawTile(v.ctx, spr, px, py, tile, v.dpr);
      // Wet floor's film and water spilling over from beside it (water.js decides which squares get any).
      if (waterOn() && !stands(cell)) water.drawAt(v.ctx, x, y, px, py, tile, v.dpr);
      v.ctx.globalAlpha = 1 - shadeFor(visible, light);
      v.ctx.fillStyle = '#000';
      v.ctx.fillRect(px, py, tile, tile);
      v.ctx.globalAlpha = 1;
      if (!glyphOnFloor || cell === 'floor' || figureAt(cell, x, y)) return;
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
    if (spritesOn() && isRail(cell) && !stands(cell) && railSprite(cell, x, y)) return; // bare rails: drawn with the floor
    const spr = terrainSprite(cell, x, y);
    if (spr && standsInFront(cell)) {
      // Treasure Hunter (Eric 2026-12-26): a thin gold edge round the picture of a crate, barrel, cart or
      // heap that still holds something (game/camp-loot.js markTreasure), fading with the light like it.
      const gold = visuals.treasureGlow;
      if (gold && v.state.player?.treasureHunter && v.state.treasureMarks?.has(`${x},${y}`)) {
        v.ctx.globalAlpha = gold.alpha * Math.max(gold.minAlpha ?? 0, shadeFor(visible, light));
        sprites.drawOutline(v.ctx, spr, px, py, tile, tile, gold.color, gold.edge, v.dpr);
        v.ctx.globalAlpha = 1;
      }
      // Only the picture's own pixels are shaded: the floor under it was shaded already (drawTerrain),
      // and a black square over the whole tile darkened it twice (a dark box round barrels and chests).
      sprites.drawShaded(v.ctx, spr, px, py, tile, tile, shadeFor(visible, light), null, 0, v.dpr);
      return;
    }
    if (!glyphOnFloorFor(cell, spr) || figureAt(cell, x, y)) return;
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

  // An oil coat (environment.js coatOil: an Oil Flask's splash on track, rubble, a banner...): the oil
  // square's puddle drawn over the square, or in ASCII its colour washed over it (visuals.states.oilCoat).
  // ASCII: called before the square's own glyph (under: true), Sprites: after its picture.
  function drawOilCoat(x, y, px, py, visible, light, grey, under) {
    if (!v.state.env.get(key(x, y))?.oiled) return;
    const spr = spritesOn() ? terrainSprite('oil', x, y) : null;
    if (!!spr === under) return;
    if (spr) {
      const shade = smoothOn() ? 1 : 1 - sprites.memoryDarkness * (visible && !grey ? 1 - light : 1);
      sprites.drawShaded(v.ctx, spr, px, py, tile, tile, shade, null, 0, v.dpr);
      return;
    }
    const look = visuals.states.oilCoat ?? {};
    const oil = visuals.terrain.oil;
    v.ctx.globalAlpha = (look.alpha ?? 0.5) * (visible ? light : 1);
    v.ctx.fillStyle = visible && !grey ? oil.fill : oil.memoryFill;
    v.ctx.fillRect(px, py, tile, tile);
    v.ctx.globalAlpha = 1;
  }

  const knownTrapAt = (x, y) => v.state.traps?.find((t) => t.known && t.x === x && t.y === y);
  // Sprites mode: a known trap with a picture (terrain trap.<id>) lies on the floor, drawn with the
  // floor so wall rims stay over it. Shaded like the floor: remembered ones dark.
  const trapSprite = (trap, x, y) => (trap && spritesOn() ? sprites.terrain(`trap.${trap.id}`, x, y) : null);
  function drawTrapSprite(x, y, px, py, visible, light, grey) {
    const shade = smoothOn() ? 1 : 1 - sprites.memoryDarkness * (visible && !grey ? 1 - light : 1);
    const spr = trapSprite(knownTrapAt(x, y), x, y) || (spritesOn() && sprites.decor(getCell(v.state.grid, x, y), x, y, v.state.run?.dungeon));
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

  // A secret door you've found but not opened: the wall keeps its own look, with this mark on it
  // (visuals.secretDoor; Eric 2026-12-23). Opened, it's a plain doorway.
  function drawSecretDoor(x, y, px, py, visible, light, grey) {
    const look = visuals.secretDoor;
    if (!look || !v.state.secretDoors?.some((d) => d.found && !d.opened && d.x === x && d.y === y)) return;
    const color = grey ? toGrey(look.color) : look.color;
    drawGlyph(look.glyph, color, px, py, visible ? Math.max(visuals.traps.memoryAlpha, light) : visuals.traps.memoryAlpha);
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

  // One pixel per square (plus a border square each side), stretched over the map with smoothing on, so
  // each pixel's middle lands on its square's middle and the values blend across square edges.
  let lowDark = null; let lowTint = null; let tintLayer = null;
  function lowCanvas(c, w, h) {
    if (!c) c = document.createElement('canvas');
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    return c;
  }
  function drawSmoothLight(x0, y0, x1, y1, seen) {
    const W = x1 - x0 + 3; const H = y1 - y0 + 3;
    const dark = new Float32Array(W * H).fill(-1);
    lowDark = lowCanvas(lowDark, W, H); lowTint = lowCanvas(lowTint, W, H);
    const dImg = new ImageData(W, H); const tImg = new ImageData(W, H);
    let tinted = false;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const x = x0 - 1 + i; const y = y0 - 1 + j;
      const s = seen(x, y);
      if (!s) continue;
      // A remembered square inside a light (shadow spill): lit as if seen; drawShadows then darkens back
      // whatever of it the light can't reach past the walls.
      const spill = s.visible ? null : spillAt(x, y);
      dark[j * W + i] = spill ? darkOf(true, Math.min(1, spill.L)) : darkOf(s.visible, s.light);
      if (spill) {
        const p = (j * W + i) * 4;
        tImg.data[p] = spill.rgb[0]; tImg.data[p + 1] = spill.rgb[1]; tImg.data[p + 2] = spill.rgb[2];
        tImg.data[p + 3] = Math.round(Math.min(1, visuals.light.tintStrength * spill.tint * Math.min(1, spill.L)) * 255);
        tinted = true;
      } else if (s.visible && !s.grey && tint(x, y, visuals.light.tintStrength, s.light)) { // the light's colour (tintTile)
        const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(v.ctx.fillStyle);
        if (m) {
          const p = (j * W + i) * 4;
          tImg.data[p] = parseInt(m[1], 16); tImg.data[p + 1] = parseInt(m[2], 16); tImg.data[p + 2] = parseInt(m[3], 16);
          tImg.data[p + 3] = Math.round(v.ctx.globalAlpha * 255);
          tinted = true;
        }
        v.ctx.globalAlpha = 1;
      }
    }
    // Squares never seen take their seen neighbours' darkness (they are not drawn: this only keeps a
    // seen square's edge from fading toward black or toward full light).
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const p = j * W + i;
      let d = dark[p];
      if (d < 0) {
        let sum = 0; let n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const ii = i + dx; const jj = j + dy;
          if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue;
          const q = dark[jj * W + ii];
          if (q >= 0) { sum += q; n++; }
        }
        d = n ? sum / n : sprites.memoryDarkness;
      }
      dImg.data[p * 4 + 3] = Math.round(d * 255);
      dark[p] = d;
    }
    lastDark = { data: dark, W, H, ox: x0 - 1, oy: y0 - 1 }; // for drawShadows
    lowDark.getContext('2d').putImageData(dImg, 0, 0);
    const ctx = v.ctx;
    const dx = v.camera.originX + (x0 - 1) * tile; const dy = v.camera.originY + (y0 - 1) * tile;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'low'; // plain blending between neighbours
    ctx.globalCompositeOperation = 'source-atop'; // only over what is drawn: squares never seen stay empty
    ctx.drawImage(lowDark, dx, dy, W * tile, H * tile);
    ctx.restore();
    if (!tinted) return;
    // The light's colour: blended the same way, kept to what is drawn, then laid on like tintTile does.
    lowTint.getContext('2d').putImageData(tImg, 0, 0);
    const cw = ctx.canvas.width; const ch = ctx.canvas.height;
    tintLayer = lowCanvas(tintLayer, cw, ch);
    const g = tintLayer.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, cw, ch);
    g.setTransform(ctx.getTransform());
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'low';
    g.drawImage(lowTint, dx, dy, W * tile, H * tile);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(ctx.canvas, 0, 0);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = visuals.light.spriteTintBlend ?? 'source-over';
    ctx.drawImage(tintLayer, 0, 0);
    ctx.restore();
  }

  // Soft edge where the explored map meets squares never seen (visuals.fog; docs/light-water-plan.md B1).
  // A small grid, fog.perSquare cells a square: never-seen cells full, seen cells empty; two box blurs give
  // a soft ramp that rounds corners and smooths the square steps. Only seen squares are faded (never-seen
  // ones stay full: nothing hidden shows), toward the background colour, over fog.fade of a square.
  // Built from our own numbers (no pixels read back from the art), drawn smoothed over the map.
  let fogCanvas = null; let revealCanvas = null;
  function boxBlur(src, dst, W, H, r) {
    const n = 2 * r + 1;
    for (let j = 0; j < H; j++) { // across
      const row = j * W; let sum = 0;
      for (let i = -r; i <= r; i++) sum += src[row + Math.min(W - 1, Math.max(0, i))];
      for (let i = 0; i < W; i++) {
        dst[row + i] = sum / n;
        sum += src[row + Math.min(W - 1, i + r + 1)] - src[row + Math.max(0, i - r)];
      }
    }
    for (let i = 0; i < W; i++) { // down (in place on dst, through a column copy)
      const col = new Float32Array(H);
      for (let j = 0; j < H; j++) col[j] = dst[j * W + i];
      let sum = 0;
      for (let j = -r; j <= r; j++) sum += col[Math.min(H - 1, Math.max(0, j))];
      for (let j = 0; j < H; j++) {
        dst[j * W + i] = sum / n;
        sum += col[Math.min(H - 1, j + r + 1)] - col[Math.max(0, j - r)];
      }
    }
  }
  // reveal(C, scale, ox, oy) (drawReveal): how much of each never-seen square at the edge the lights show;
  // fringe(x, y): such a square (drawn underneath by drawMap). Elsewhere never-seen squares are fully fog.
  function drawFog(x0, y0, x1, y1, seen, reveal = null, fringe = null) {
    const fog = visuals.fog;
    if (!fog?.on || !(fog.fade > 0)) return;
    const R = fog.perSquare ?? 8;
    const sx0 = x0 - 1, sy0 = y0 - 1; // one square past the screen each way, so its edges blur right
    const SW = x1 - x0 + 3, SH = y1 - y0 + 3;
    const W = SW * R, H = SH * R;
    const unseen = new Uint8Array(SW * SH);
    let any = false;
    for (let j = 0; j < SH; j++) for (let i = 0; i < SW; i++) {
      if (!seen(sx0 + i, sy0 + j)) { unseen[j * SW + i] = 1; any = true; }
    }
    if (!any) return;
    const a = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) a[y * W + x] = unseen[((y / R) | 0) * SW + ((x / R) | 0)];
    if (reveal && fringe) {
      revealCanvas ??= document.createElement('canvas');
      if (revealCanvas.width !== W || revealCanvas.height !== H) { revealCanvas.width = W; revealCanvas.height = H; }
      const rc = revealCanvas.getContext('2d', { willReadFrequently: true });
      reveal(rc, R, sx0, sy0);
      const rv = rc.getImageData(0, 0, W, H).data;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (!fringe(sx0 + ((x / R) | 0), sy0 + ((y / R) | 0))) continue;
        a[y * W + x] *= 1 - rv[(y * W + x) * 4 + 3] / 255;
      }
    }
    const own = a.slice(); // before the blur: how fogged each pixel is itself
    const r = Math.max(1, Math.round((fog.fade * R) / 2));
    const b = new Float32Array(W * H);
    boxBlur(a, b, W, H, r);
    boxBlur(b, a, W, H, r);
    // The blur is 0.5 right at the edge and 0 a fade-width in: doubled, the seen side runs 1 -> 0.
    const img = new ImageData(W, H);
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(visuals.background ?? '#000000');
    const [cr, cg, cb] = m ? [1, 2, 3].map((k) => parseInt(m[k], 16)) : [0, 0, 0];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const p = y * W + x;
      const t = Math.max(own[p], Math.min(1, a[p] * 2));
      const v2 = t * t * (3 - 2 * t); // eased at both ends: a straight ramp showed a line where it met the black
      if (v2 <= 0) continue;
      const q = p * 4;
      img.data[q] = cr; img.data[q + 1] = cg; img.data[q + 2] = cb;
      img.data[q + 3] = Math.round(v2 * 255);
    }
    if (!fogCanvas) fogCanvas = document.createElement('canvas');
    if (fogCanvas.width !== W || fogCanvas.height !== H) { fogCanvas.width = W; fogCanvas.height = H; }
    fogCanvas.getContext('2d').putImageData(img, 0, 0);
    const ctx = v.ctx;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.globalCompositeOperation = 'source-atop'; // only over what is drawn: never-seen squares stay empty
    ctx.drawImage(fogCanvas, v.camera.originX + sx0 * tile, v.camera.originY + sy0 * tile, SW * tile, SH * tile);
    ctx.restore();
  }

  // Wall shadows (light-layer.js; visuals.shadows, setting 'shadows', key H). The lights are collected once a
  // map build (drawMap). Shadow spill (shadows.spill, Eric 2026-12-24): a remembered square inside a light gets
  // its light as if seen; null when off, outside every light, or for squares that block sight. Drawing only:
  // the game still doesn't see those squares.
  const blocksAt = (x, y) => { const c = v.heldCell?.(x, y) ?? (v.state.grid ? getCell(v.state.grid, x, y) : null); return c == null || !!terrainDefs[c]?.blocksSight; };
  let shadowLights = [];
  let lastDark = null; // drawSmoothLight's darkness per square, this draw
  let shadowCache = {}; // drawShadows' layers, kept until the map changes (invalidateMap)
  let shadowOutlines = new Map(); let outlinesFloor = null; // each light's outline, kept for the floor
  const shadowsActive = () => !!visuals.shadows?.on && spritesOn() && !!v.shadowsOn?.();
  function spillAt(x, y) {
    if (!shadowLights.length || !visuals.shadows.spill || !smoothOn() || blocksAt(x, y)) return null;
    return lightsSpillAt(shadowLights, x, y);
  }

  // How a square is seen: null = never (stays black).
  function seenAt(x, y) {
    const k = key(x, y);
    const visible = v.state.visible.has(k);
    if (!visible && !v.state.memory.has(k)) return null;
    const grey = visible && v.state.darkSeen?.has(k);
    return { visible, grey, light: grey ? darkSightAt(x, y) : visible ? Math.max(brightness(x, y), darkSightAt(x, y)) : 0 };
  }

  // Known traps drawn again over what lies on them (bodies, blood, items: drawn after the map), with
  // a thin outline round the square (Eric 2026-12-24: a spiked pit was hidden under a body; looks:
  // visuals.traps.outline). Drawn every frame, straight onto the screen, after the items.
  function drawTrapMarks() {
    const out = visuals.traps?.outline;
    for (const trap of v.state.traps ?? []) {
      if (!trap.known) continue;
      const { x, y } = trap;
      const s = seenAt(x, y);
      const look = visuals.traps?.[trap.id];
      if (!s || look?.chestMark) continue; // a trapped chest has its own corner mark
      const px = v.camera.originX + x * tile; const py = v.camera.originY + y * tile;
      if (px < -tile || py < -tile || px > v.camera.cssWidth || py > v.camera.cssHeight) continue;
      const spr = trapSprite(trap, x, y);
      if (spr) sprites.drawShaded(v.ctx, spr, px, py, tile, tile, smoothOn() ? 1 : 1 - sprites.memoryDarkness * (s.visible && !s.grey ? 1 - s.light : 1), null, 0, v.dpr);
      else drawTrap(x, y, px, py, s.visible, s.light, s.grey);
      if (!out) continue;
      const w = Math.max(1, tile * out.width);
      v.ctx.globalAlpha = s.visible ? out.alpha : out.alpha * visuals.traps.memoryAlpha;
      v.ctx.strokeStyle = out.color;
      v.ctx.lineWidth = w;
      v.ctx.strokeRect(px + w / 2 + 0.5, py + w / 2 + 0.5, tile - w - 1, tile - w - 1);
      v.ctx.globalAlpha = 1;
    }
  }

  function drawMap() {
    const { grid } = v.state;
    walls.useDungeon(v.state.wallStyle ?? v.state.run?.dungeon); // the mines have their own walls; a Deep floor may use another's
    // A square still drawn as it was until its moment in the turn's playback (renderer.js heldCells:
    // a statue stands until the Basilisk's blow lands), else the real one.
    const cellAt = (x, y) => v.heldCell?.(x, y) ?? getCell(grid, x, y);
    const x0 = Math.max(0, Math.floor(-v.camera.originX / tile));
    const y0 = Math.max(0, Math.floor(-v.camera.originY / tile));
    const x1 = Math.min(grid.width - 1, Math.ceil((v.camera.cssWidth - v.camera.originX) / tile));
    const y1 = Math.min(grid.height - 1, Math.ceil((v.camera.cssHeight - v.camera.originY) / tile));

    const seen = seenAt;
    // Shadows: this turn's lights, and the never-seen squares at the edge of what you've seen that they may
    // partly show (drawFog keeps the fog off where they reach; the game still counts them unseen). Those get
    // their terrain and walls drawn (lit by these lights), nothing else: no traps, things, gas or fire.
    shadowLights = shadowsActive()
      ? collectLights(v.state, v.lightData, v.isMagic, (x, y) => v.state.visible.has(key(x, y)), (x, y) => !!seen(x, y)) : [];
    const fringe = new Map();
    if (shadowLights.length && visuals.fog?.on && visuals.shadows.revealEdge !== false) {
      const lit = (x, y) => shadowLights.some((l) => Math.hypot(x + 0.5 - l.ox, y + 0.5 - l.oy) <= l.r + 1.5);
      for (let y = y0 - 1; y <= y1 + 1; y++) {
        for (let x = x0 - 1; x <= x1 + 1; x++) {
          if (seen(x, y) || getCell(grid, x, y) == null || !lit(x, y)) continue;
          let edge = false;
          for (let dy = -1; dy <= 1 && !edge; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && seen(x + dx, y + dy)?.visible) { edge = true; break; }
          if (edge) fringe.set(key(x, y), { visible: true, grey: false, light: Math.min(1, lightsSpillAt(shadowLights, x, y)?.L ?? 0), fringe: true });
        }
      }
    }
    const seenF = fringe.size ? (x, y) => seen(x, y) ?? fringe.get(key(x, y)) ?? null : seen;
    const each = (fn) => {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const s = seen(x, y);
          if (s) fn(x, y, v.camera.originX + x * tile, v.camera.originY + y * tile, s);
        }
      }
    };
    if (waterOn()) water.update(grid, getCell);
    for (const [k, s] of fringe) { const [x, y] = k.split(',').map(Number); drawTerrain(cellAt(x, y), v.camera.originX + x * tile, v.camera.originY + y * tile, true, s.light, x, y, false); }
    each((x, y, px, py, s) => {
      drawOilCoat(x, y, px, py, s.visible, s.light, s.grey, true);
      drawTerrain(cellAt(x, y), px, py, s.visible, s.light, x, y, s.grey);
      drawOilCoat(x, y, px, py, s.visible, s.light, s.grey, false);
      drawTrapSprite(x, y, px, py, s.visible, s.light, s.grey);
    });
    // Blood stains (fx-anims.js): on the floor, under wall rims and creatures; remembered squares dim.
    if (spritesOn()) {
      fxAnims.drawStains(v.ctx, v.camera.originX, v.camera.originY, tile, v.state.run.turn, floorKey(), (x, y) => {
        const s = seen(x, y);
        return s && shadeFor(s.visible, s.light);
      });
    }
    if (wallsOn()) {
      // Same darkening as terrain sprites: remembered squares dark, lit squares toward full.
      const shadeAt = (x, y) => {
        const s = seenF(x, y);
        return s && shadeFor(s.visible, s.light);
      };
      walls.draw(v.ctx, { x0, y0, x1, y1 }, v.camera.originX, v.camera.originY, tile, v.dpr, cellAt, shadeAt, floorKey());
      each((x, y, px, py, s) => drawStanding(cellAt(x, y), px, py, s.visible, s.light, x, y));
    }
    if (spritesOn()) each((x, y, px, py, s) => drawSpanEnds(cellAt(x, y), px, py, s.visible, s.light, x, y));
    const smooth = smoothOn();
    lastDark = null;
    if (smooth) drawSmoothLight(x0, y0, x1, y1, seenF);
    each((x, y, px, py, s) => {
      if (s.visible && !s.grey && !smooth) tintTile(x, y, px, py, s.light);
      drawTrap(x, y, px, py, s.visible, s.light, s.grey);
      drawSecretDoor(x, y, px, py, s.visible, s.light, s.grey);
      drawStates(x, y, px, py, s.visible, s.light);
    });
    // Light stops at the rock as drawn (data/wall-casters.json), when the walls are dual-grid art.
    const casters = visuals.shadows?.artOutlines !== false && wallsOn() ? v.lightData?.casters : null;
    const rects = casters?.sheets ? (rx0, ry0, rx1, ry1, all) => wallRects(rx0, ry0, rx1, ry1, (i, j) => walls.pieceAt(i, j, cellAt), casters,
      (x, y) => { const c = cellAt(x, y); return c != null && !walls.isRock(c) && blocksAt(x, y); }, all) : null;
    const floorId = floorKey() + (v.state.run?.dungeon ?? '');
    if (outlinesFloor !== floorId) { outlinesFloor = floorId; shadowOutlines = new Map(); }
    if (shadowsActive()) { // also with no lights: the sight shadow (what the hero can't see from here)
      drawShadows(v.ctx, visuals.shadows, { camera: v.camera, tile, x0, y0, x1, y1, seen: seenF, isBlocker: blocksAt, rects,
        lights: shadowLights, spill: !!visuals.shadows.spill && smooth, memoryDarkness: sprites.memoryDarkness, cache: shadowCache, darkGrid: lastDark,
        outlines: shadowOutlines, hero: [v.state.player.x, v.state.player.y], sightR: v.lightData?.config?.viewDistance ?? 12 });
    }
    // Last: the explored map's edge fades out softly; at its edge, the lights shape it (fringe above).
    const reveal = fringe.size ? (C, scale, ox, oy) => drawReveal(C, { lights: shadowLights, isBlocker: blocksAt, rects, outlines: shadowOutlines,
      stepDeg: visuals.shadows.stepDeg, hero: [v.state.player.x, v.state.player.y], sightR: v.lightData?.config?.maxRadius ?? 8 }, scale, ox, oy) : null;
    if (spritesOn()) drawFog(x0, y0, x1, y1, seen, reveal, (x, y) => fringe.has(key(x, y)));
  }

  // The map layer (terrain, walls, traps, light, fire, gas) only changes when a turn happens, but a
  // slide redraws the screen every frame, and redrawing every sprite each frame stuttered on phones
  // (Sprites mode: several draws per square). So the map is drawn once per turn into a canvas a few
  // squares bigger than the screen, and each frame copies it into place. Drawn directly while a new
  // fire fades in (the only part of it that changes with time).
  //
  // Light fade (Eric 2026-12-18: on phones the lit squares flickered as you walked). The light used to
  // jump a whole square ahead at the start of each step while the hero slid there. Now the previous
  // turn's map is kept and the new one fades in over it for visuals.animation.lightFadeMs, so the
  // lit area glides with the hero. Both are anchored to the map, so each is copied to its own place.
  // A turn coming mid-fade first bakes what is on screen into a fresh old one covering the new turn's
  // area (tap-travel steps come faster than the fade: an old map kept at the walk's first area left the
  // edges of the screen uncovered, blinking dark at each step).
  const MAP_MARGIN = 3; // squares past each edge of the screen, so a slide never runs off the cache
  const newCache = () => ({ canvas: null, valid: false, x0: 0, y0: 0, x1: -1, y1: -1, dpr: 0, floor: null });
  let mapCache = newCache();
  let oldCache = newCache(); // the previous turn's map, fading out
  let spareCache = newCache(); // the canvas a mid-fade bake draws into
  let fadeStart = -Infinity;
  let noFade = false; // the next build shows at once (after drawing directly: the old picture is stale)
  function invalidateMap() { mapCache.valid = false; shadowCache = {}; }
  const fadeMs = () => visuals.animation.lightFadeMs ?? 0;
  // Never below 0: a fade started by a draw outside the frame loop (the clock now) can be followed by a
  // frame whose time is its start, a moment earlier, and the canvas ignores a negative alpha (drew at 1:
  // the new turn's light flashed for a frame).
  const fadeAlpha = () => (fadeMs() > 0 ? Math.max(0, Math.min(1, (now() - fadeStart) / fadeMs())) : 1);
  function fading() { return oldCache.valid && fadeAlpha() < 1; }
  function fireFading() {
    const t = now();
    for (const start of fireStart.values()) if (t - start < visuals.animation.fireFadeMs) return true;
    return false;
  }
  function blit(ctx, c, alpha) {
    ctx.globalAlpha = alpha;
    ctx.drawImage(c.canvas, v.camera.originX + c.x0 * tile, v.camera.originY + c.y0 * tile, (c.x1 - c.x0 + 1) * tile, (c.y1 - c.y0 + 1) * tile);
    ctx.globalAlpha = 1;
  }
  function drawMapLayer() {
    if (fireFading()) { drawMap(); noFade = true; return; }
    const c = mapCache;
    const x0 = Math.floor(-v.camera.originX / tile); const y0 = Math.floor(-v.camera.originY / tile);
    const x1 = Math.ceil((v.camera.cssWidth - v.camera.originX) / tile); const y1 = Math.ceil((v.camera.cssHeight - v.camera.originY) / tile);
    if (!c.valid) {
      // A new turn: fade from what is on screen now, on the same floor (not on arriving, or after drawing directly).
      const fade = !noFade && c.canvas && c.dpr === v.dpr && c.floor === floorKey() && fadeMs() > 0;
      if (fade && fading()) bake(x0 - MAP_MARGIN, y0 - MAP_MARGIN, x1 + MAP_MARGIN, y1 + MAP_MARGIN); // mid-fade: the blend shown right now
      else if (fade) { const t = oldCache; oldCache = mapCache; mapCache = t; } // the old map is the last one
      oldCache.valid = fade;
      if (fade) fadeStart = now();
      noFade = false;
      buildMapCache(x0 - MAP_MARGIN, y0 - MAP_MARGIN, x1 + MAP_MARGIN, y1 + MAP_MARGIN);
    } else if (c.dpr !== v.dpr || x0 < c.x0 || y0 < c.y0 || x1 > c.x1 || y1 > c.y1) {
      buildMapCache(x0 - MAP_MARGIN, y0 - MAP_MARGIN, x1 + MAP_MARGIN, y1 + MAP_MARGIN);
    }
    v.ctx.imageSmoothingEnabled = false;
    if (fading()) blit(v.ctx, oldCache, 1);
    blit(v.ctx, mapCache, fading() ? fadeAlpha() : 1);
  }
  // Mid-fade: draw what the screen shows (the old map, the current one over it at the fade's alpha; both
  // map-anchored) into a canvas covering the new turn's area, which becomes the old map; the current
  // one's canvas is then free for the new turn.
  function bake(x0, y0, x1, y1) {
    const b = spareCache;
    if (!b.canvas) b.canvas = document.createElement('canvas');
    const pw = Math.round((x1 - x0 + 1) * tile * v.dpr); const ph = Math.round((y1 - y0 + 1) * tile * v.dpr);
    if (b.canvas.width !== pw || b.canvas.height !== ph) { b.canvas.width = pw; b.canvas.height = ph; }
    const g = b.canvas.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, pw, ph);
    g.imageSmoothingEnabled = false;
    const at = (c) => [Math.round((c.x0 - x0) * tile * v.dpr), Math.round((c.y0 - y0) * tile * v.dpr)];
    g.drawImage(oldCache.canvas, ...at(oldCache));
    g.globalAlpha = fadeAlpha();
    g.drawImage(mapCache.canvas, ...at(mapCache));
    g.globalAlpha = 1;
    Object.assign(b, { valid: true, x0, y0, x1, y1, dpr: v.dpr, floor: floorKey() });
    spareCache = oldCache; oldCache = b;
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
    Object.assign(c, { valid: true, x0, y0, x1, y1, dpr: v.dpr, floor: floorKey() });
  }

  return { drawMapLayer, drawTrapMarks, invalidateMap, fading };
}
