// Canvas renderer. Listens for 'state:changed' and 'preview:changed'; emits 'camera:changed'
// so input can convert taps to tiles. Look comes from data/visuals.json.

import { EventBus } from '../core/event-bus.js?v=0.19.24';
import { getSettings } from '../core/settings.js?v=0.19.24';
import { getCell, key } from '../game/grid.js?v=0.19.24';
import { createSprites } from './sprites.js?v=0.19.24';
import { createWalls } from './walls.js?v=0.19.24';
import { createWater } from './water.js?v=0.19.24';
import { createMass } from './mass.js?v=0.19.24';
import { createHeard } from './heard.js?v=0.19.24';
import { createFxAnims } from './fx-anims.js?v=0.19.24';
import { createFxFire } from './fx-fire.js?v=0.19.24';
import { createFxMissiles } from './fx-missiles.js?v=0.19.24';
import { createFxTraps } from './fx-traps.js?v=0.19.24';
import { createFxAuras } from './fx-auras.js?v=0.19.24';
import { createFxSquares } from './fx-squares.js?v=0.19.24';

// heroGear(player) -> { armor, weapon }: what the hero wears and holds, for its look (sprites.json heroLooks).
export function createRenderer(canvas, visuals, maxDpr, itemKind, spriteData, gasConfig, heroGear = () => null, isMagic = () => false, sneakOn = () => 0, terrainDefs = {}) {
  const gasDots = (d) => (d >= gasConfig.toxicDensity ? 3 : d >= gasConfig.igniteDensity ? 2 : 1);
  let ctx = canvas.getContext('2d'); // points at the map cache while it is being drawn (buildMapCache)
  let dpr = 1;
  let useSprites = false; // the Display setting (☰ menu, or 'V'): ASCII or Sprites
  const sprites = createSprites(spriteData, () => { invalidateMap(); draw(); });
  const spritesOn = () => useSprites && sprites.enabled;
  const walls = createWalls(spriteData, sprites);
  const wallsOn = () => spritesOn() && walls.ready(); // dual-grid rock (walls.js) instead of per-square wall sprites
  // A bridge lies over water (sprites.json overWater): the water is drawn under it as that depth.
  const water = createWater(spriteData, sprites, (cell) => terrainDefs[cell]?.waterDepth ?? spriteData?.overWater?.[cell]?.depth);
  const waterOn = () => spritesOn() && water.ready(); // water squares: floor with a water picture over it (water.js)
  const mass = createMass(); // the Blob's cells as one soft mass (mass.js)
  // Bigger tiles with a mouse (PC), smaller on touch screens.
  const touch = matchMedia('(pointer: coarse)').matches;
  const tile = touch ? visuals.tileSize.touch : visuals.tileSize.desktop;
  const fontAt = (size) => visuals.font.replace('{size}', Math.round(size));
  const mainFont = fontAt(tile * visuals.fontScale);
  let state = null;
  let preview = null;
  let targeting = null; // { valid: [[x,y]], target: [x,y] | null, region: [[x,y]] }
  let aimView = null; // { target, path, impact, affected, danger }
  let inspected = null; // [x, y]: the tile the inspect panel describes

  // ---- animation: quick slides for movement, fade-in for new fire ----
  const motion = new Map(); // id -> { fx, fy, tx, ty, start }
  const fireStart = new Map(); // tile key -> start time
  let lastBurning = new Set();
  let lastRun = null;
  let lastFloor = null;
  let frame = null;
  // Animation time. Inside a frame it is the frame's own time (requestAnimationFrame's timestamp: when
  // it will be shown), not the clock when drawing got round to it: the frame right after a step starts
  // late by the time the turn took, and reading the clock there made the view jump ahead, then stall.
  let frameTime = null;
  // Animation time runs at k times real time from the moment k is set: the Speed setting (☰ menu:
  // turns play back faster) times the Test Arena's slow motion ('dev:timeScale', tools/arena.html).
  // Fire, embers and smoke keep real time (realNow).
  const pace = { k: 1, real0: 0, game0: 0, speed: 1, dev: 1 };
  const clock = (t) => pace.game0 + (t - pace.real0) * pace.k;
  const now = () => clock(frameTime ?? performance.now());
  const realNow = () => frameTime ?? performance.now();
  function setPace(change) {
    const t = performance.now();
    pace.game0 = clock(t); pace.real0 = t;
    Object.assign(pace, change);
    pace.k = Math.max(0.01, pace.speed * pace.dev);
  }
  EventBus.on('dev:timeScale', (k) => setPace({ dev: k || 1 }));
  const heard = createHeard(visuals.heard, now); // creatures you hear moving out of sight
  const fxAnims = createFxAnims(spriteData, sprites, visuals.fx, now); // blood and other animated effects (Sprites mode)
  const fxFire = createFxFire(spriteData, sprites, visuals.fx, realNow); // flames, embers and smoke (Sprites mode)
  const fxMissiles = createFxMissiles(spriteData, sprites, visuals.fx, now); // things in flight, bursts where they land
  const fxTraps = createFxTraps(spriteData, sprites, now); // traps going off, monster spells
  const fxAuras = createFxAuras(spriteData, sprites, visuals, realNow); // a caster charging, you on fire
  const fxSquares = createFxSquares(spriteData, sprites, visuals.fx.squares, realNow); // ice, sparks, steam
  const trapHits = new Map(); // who a trap just caught -> { dir, start }: its damage sprays blood
  let lastDrawn = -Infinity; // when the screen was last drawn (fire alone redraws at its own pace)

  // Bumps: an attack or a blocked move lunges partway toward the target and snaps back.
  const bumps = new Map(); // id -> { dx, dy, start }
  function bumpOffset(id) {
    const b = bumps.get(id);
    if (!b) return [0, 0];
    const t = (now() - b.start) / visuals.animation.bumpMs;
    if (t >= 1) { bumps.delete(id); return [0, 0]; }
    const k = Math.sin(Math.PI * t) * visuals.animation.bumpDistance; // out and back
    return [b.dx * k, b.dy * k];
  }

  function displayPos(id, x, y) {
    const [ox, oy] = bumpOffset(id);
    const m = motion.get(id);
    if (!m) return [x + ox, y + oy];
    const e = Math.max(0, Math.min(1, (now() - m.start) / m.ms)); // even speed; waiting slides stay put
    return [m.fx + (m.tx - m.fx) * e + ox, m.fy + (m.ty - m.fy) * e + oy];
  }

  function trackMotion(id, x, y, snap) {
    const m = motion.get(id);
    const moveMs = visuals.animation.moveMs;
    if (snap || !m) { motion.set(id, { fx: x, fy: y, tx: x, ty: y, start: 0, ms: moveMs }); return; }
    if (m.tx === x && m.ty === y) return;
    const [cx, cy] = displayPos(id, m.tx, m.ty); // retarget from where it is drawn right now
    // Moves coming one after another (walking, travel, a held key): the slide goes one square per gap
    // since the last move, so a run of steps keeps one steady speed and stays less than a square behind.
    // (Restarting a full eased slide every step made the view surge and slow on every square.)
    const since = m.start === Infinity ? Infinity : now() - m.start;
    const dist = Math.max(Math.abs(x - cx), Math.abs(y - cy));
    const ms = since < moveMs ? Math.max(1, since * dist) : moveMs;
    // A monster whose turn plays later waits in place until its beat ('fx:move').
    motion.set(id, { fx: cx, fy: cy, tx: x, ty: y, start: waitingMoves.has(id) ? Infinity : now(), ms: waitingMoves.has(id) ? moveMs : ms });
  }
  const waitingMoves = new Set();
  EventBus.on('turn:moves', ({ ids }) => { waitingMoves.clear(); for (const id of ids) waitingMoves.add(id); });
  EventBus.on('fx:move', ({ id }) => {
    waitingMoves.delete(id);
    const m = motion.get(id);
    if (m && m.start === Infinity) { m.start = now(); if (!frame) loop(); }
  });

  // Floating damage numbers and effect words (Settings: Damage numbers).
  const popups = []; // { x, y, text, kind, start, stack }
  EventBus.on('run:starting', () => { popups.length = 0; bumps.clear(); waitingMoves.clear(); heard.clear(); fxAnims.clear(); fxFire.clear(); fxMissiles.clear(); fxTraps.clear(); trapHits.clear(); fxSquares.clear(); fxAuras.clear(); });
  // Which way the blow that hit (x, y) travelled: the attacker's lunge just now, else a shot that just
  // landed there; null if neither (the spray then goes any way).
  const floorKey = () => `${state.run.seed}:${state.run.floor}`;
  function blowDir(x, y) {
    const t = now();
    let best = null;
    for (const b of bumps.values()) if (t - b.start < 250 && (!best || b.start > best.start)) best = b;
    if (best) return [best.dx, best.dy];
    return fxMissiles.shotInto(x, y);
  }
  EventBus.on('fx:popup', (p) => {
    // Blood comes with the damage number, timed to the same beat (shown even with numbers turned off),
    // only for a blow (a lunge or a shot landing): burning, poison and bleeding ticks don't spray.
    let dir = p.kind === 'damage' && p.blood && spritesOn() ? blowDir(p.x, p.y) : null;
    if (!dir && p.kind === 'damage' && p.blood && spritesOn()) { // a trap's damage: the way it pushed, else any way
      const hit = trapHits.get(p.id);
      if (hit && now() - hit.start < 1500) dir = hit.dir ?? 'any';
    }
    if (dir) {
      const stainAt = fxAnims.blood(p.x, p.y, p.blood, dir === 'any' ? null : dir, state.run.turn, floorKey());
      // The stain is drawn with the map: redraw it once the spray has landed.
      if (stainAt != null) setTimeout(() => { invalidateMap(); if (!frame) loop(); }, Math.max(0, (stainAt - now()) / pace.k) + 5);
      if (!frame) loop();
    }
    if (getSettings()?.popups === false) return;
    const stack = popups.filter((q) => q.x === p.x && q.y === p.y && now() - q.start < visuals.popups.ms / 2).length;
    popups.push({ ...p, start: now(), stack });
    if (!frame) loop();
  });
  function drawPopups() {
    const look = visuals.popups;
    ctx.font = fontAt(tile * look.fontScale);
    for (const p of [...popups]) {
      const t = (now() - p.start) / look.ms;
      if (t >= 1) { popups.splice(popups.indexOf(p), 1); continue; }
      // Follows the creature as it slides, so the number stays on it.
      const [dx, dy] = p.id && motion.has(p.id) ? displayPos(p.id, p.x, p.y) : [p.x, p.y];
      const cx = camera.originX + (dx + 0.5) * tile;
      const cy = camera.originY + (dy + 0.2 - p.stack * 0.35) * tile - t * look.rise * tile;
      ctx.globalAlpha = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
      ctx.lineWidth = Math.max(2, tile * 0.06);
      ctx.strokeStyle = visuals.background;
      ctx.strokeText(p.text, cx, cy);
      ctx.fillStyle = look.colors[p.kind] ?? look.colors.status;
      ctx.fillText(p.text, cx, cy);
    }
    ctx.globalAlpha = 1;
    ctx.font = mainFont;
  }

  function trackAnimations() {
    const snap = state.run !== lastRun || state.run.floor !== lastFloor;
    lastRun = state.run;
    lastFloor = state.run.floor;
    if (snap) { motion.clear(); fireStart.clear(); lastBurning = new Set(); }
    trackMotion('player', state.player.x, state.player.y, snap);
    const alive = new Set(['player']);
    for (const m of state.monsters) { trackMotion(m.id, m.x, m.y, snap); alive.add(m.id); }
    for (const id of [...motion.keys()]) if (!alive.has(id)) motion.delete(id);

    const burning = new Set();
    for (const [k, v] of state.env) if (v.burning) burning.add(k);
    for (const k of burning) if (!lastBurning.has(k) && !snap) fireStart.set(k, now());
    for (const k of [...fireStart.keys()]) if (!burning.has(k)) fireStart.delete(k);
    lastBurning = burning;
    // Embers and smoke also rise from campfires and braziers (visuals.json fx.fire.sources).
    const smokers = visuals.fx.fire?.sources ?? {};
    const g = state.grid; const found = [];
    for (let i = 0; i < g.cells.length; i++) if (smokers[g.cells[i]]) found.push({ id: g.cells[i], x: i % g.width, y: Math.floor(i / g.width) });
    for (const gl of state.groundLights ?? []) if (smokers[gl.source]) found.push({ id: gl.source, x: gl.x, y: gl.y }); // a dropped torch
    fxFire.update(state, found);
    fxSquares.update(state, gasDots);
  }

  // Fire (flames, embers, smoke) keeps the screen drawing while in sight, at its own slower pace;
  // anything else that moves redraws every frame.
  const fireInSight = () => !!state && ((spritesOn() && (fxFire.active(isVisibleTile) || fxSquares.active(isVisibleTile))) || fxAuras.active(state, isVisibleTile, spritesOn()));
  function animating() { return busy() || fireInSight(); }
  function busy() {
    const t = now();
    if (fxMissiles.active() || fxTraps.active() || bumps.size || popups.length || heard.active() || fxAnims.active()) return true;
    for (const m of motion.values()) if (t - m.start < m.ms) return true;
    for (const start of fireStart.values()) if (t - start < visuals.animation.fireFadeMs) return true;
    return false;
  }

  function loop(t) {
    frameTime = t ?? null;
    if (t == null || busy() || t - lastDrawn >= fxFire.frameMs() - 2) { draw(); lastDrawn = t ?? performance.now(); }
    const more = animating(); // judged at the frame's time too, or the last frame of a slide could stop short
    frameTime = null;
    frame = more ? requestAnimationFrame(loop) : null;
  }

  function fireAlpha(k) {
    const start = fireStart.get(k);
    if (start === undefined) return 1;
    return Math.min(1, (now() - start) / visuals.animation.fireFadeMs);
  }
  let camera = { originX: 0, originY: 0, tile, cssWidth: 0, cssHeight: 0 };

  function resize() {
    const rect = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    camera.cssWidth = rect.width;
    camera.cssHeight = rect.height;
    draw();
  }

  function updateCamera() {
    const { player } = state;
    // Player (as drawn, mid-slide) centered in the view. Bumps don't move the camera.
    const [bx, by] = bumpOffset('player');
    const [dpx, dpy] = displayPos('player', player.x, player.y);
    const [px, py] = [dpx - bx, dpy - by];
    camera.originX = Math.round(camera.cssWidth / 2 - (px + 0.5) * tile);
    camera.originY = Math.round(camera.cssHeight / 2 - (py + 0.5) * tile);
    EventBus.emit('camera:changed', { ...camera });
  }

  const lightAt = (x, y) => state.light.get(key(x, y));

  function brightness(x, y) {
    return lightAt(x, y)?.brightness ?? 0;
  }

  // How bright your own dark sight shows a square: visuals.darkVision near (next to you), fading to
  // edge at the end of its range; 0 beyond. A lit square in that range is never drawn darker than this.
  function darkSightAt(x, y) {
    const r = state.darkSightRadius ?? 0;
    const d = Math.hypot(x - state.player.x, y - state.player.y);
    if (!r || d > r + 0.5) return 0;
    const look = visuals.darkVision;
    const t = r <= 1 ? 0 : Math.min(1, Math.max(0, (d - 1) / (r - 1)));
    return look.near + (look.edge - look.near) * t;
  }

  function tint(x, y, strength, light) {
    const cell = lightAt(x, y);
    if (!cell || strength <= 0) return;
    const [r, g, b] = cell.rgb;
    ctx.globalAlpha = Math.min(1, strength * (cell.tint ?? 1) * light); // tint: light-sources.json, per source
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    return true;
  }

  function drawGlyph(glyph, color, px, py, alpha = 1, tier = null) {
    if (tier) strokeOutline(glyph, px + tile / 2, py + tile / 2 + 1, tier, tile);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    glyphText(glyph, px + tile / 2, py + tile / 2 + 1);
    ctx.globalAlpha = 1;
  }

  // Tough monsters and bosses: a thick outline behind the letter (visuals.actorTiers).
  // Drawn near full strength even in dim light, so a Bear never passes for a bat.
  function strokeOutline(glyph, cx, cy, tier, size) {
    ctx.globalAlpha = 0.95;
    ctx.strokeStyle = tier.outline;
    ctx.lineWidth = Math.max(2, size * tier.outlineWidth);
    ctx.lineJoin = 'round';
    glyphText(glyph, cx, cy, true);
    ctx.globalAlpha = 1;
  }

  // Monospace glyphs are narrow; stretch them sideways (visuals.glyphStretchX) so they fill a square tile.
  function glyphText(glyph, cx, cy, stroke = false) {
    const sx = visuals.glyphStretchX ?? 1;
    const put = (x, y) => (stroke ? ctx.strokeText(glyph, x, y) : ctx.fillText(glyph, x, y));
    if (sx === 1) { put(cx, cy); return; }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sx, 1);
    put(0, 0);
    ctx.restore();
  }

  // Visible tiles draw the remembered (dark) look first, then the lit look on top
  // at the light's brightness, so the edge of the light fades smoothly into darkness.
  // Grey for things seen only through Dark Vision (no light on them).
  function toGrey(hex) {
    const n = parseInt(hex.slice(1), 16);
    const g = Math.round(0.3 * ((n >> 16) & 255) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255));
    return `rgb(${g},${g},${g})`;
  }

  // Things standing on the floor (chests, stairs, campfires, banners...) are drawn in front of the
  // wall rims, which reach half a square into the floor around rock: drawTerrain draws only the
  // floor under them, and drawStanding draws them after the walls.
  // A chest's picture is its type's (treasure.json: chest-iron ...), else the plain chest look.
  const chestLookAt = (x, y) => state.chests?.find((c) => c.x === x && c.y === y)?.type;
  // A square's look by the rock next to it (sprites.json terrainByWalls): a web in a corner is a corner web.
  function wallLook(cell, x, y) {
    const byWalls = spriteData?.terrainByWalls?.[cell];
    if (!byWalls) return null;
    const rock = (dx, dy) => { const c = getCell(state.grid, x + dx, y + dy); return c == null || walls.isRock(c); };
    if (!rock(0, -1)) return null;
    const w = rock(-1, 0); const e = rock(1, 0);
    return byWalls[w && !e ? 'nw' : e && !w ? 'ne' : 'n'] ?? null;
  }
  // A dungeon's own look for some terrain (sprites.json terrainByDungeon: cave stairs in the Black
  // Warren, wooden ones in the mine), else 'default', else the terrain's own pictures.
  const dungeonLook = (cell) => {
    const by = spriteData.terrainByDungeon;
    return by?.[state.run?.dungeon]?.[cell] ?? by?.default?.[cell] ?? null;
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
    // An opened chest keeps its kind's look (state.openChests, game/chests.js), else the plain one.
    const opened = cell === 'chest-open' ? state.openChests?.find((c) => c.x === x && c.y === y)?.type : null;
    const byWalls = wallLook(cell, x, y);
    const own = dungeonLook(cell) ?? floorLook(cell);
    return (type && sprites.terrain(`chest-${type}`, x, y)) || (opened && sprites.terrain(`chest-open-${opened}`, x, y)) || (byWalls && sprites.terrain(byWalls, x, y))
      || (own && sprites.terrain(own, x, y)) || sprites.terrain(cell, x, y);
  };
  // Sprites mode: a bridge over the water under it, its picture (steps running up the square) turned
  // to cross the river: the way the bridge runs, or across the water beside it. sprites.json overWater.
  // Does this span (a bridge) run east-west? Its neighbours say: the same terrain beside it, or water only above/below.
  function spansAcross(cell, x, y) {
    const at = (dx, dy) => getCell(state.grid, x + dx, y + dy);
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
    sprites.drawTile(ctx, floor, px, py, tile, dpr);
    water.drawAt(ctx, x, y, px, py, tile, dpr);
    ctx.save();
    ctx.translate(px + tile / 2, py + tile / 2);
    if (across && !own) ctx.rotate(Math.PI / 2);
    sprites.drawTile(ctx, spr, -tile / 2, -tile / 2, tile, dpr);
    ctx.restore();
    ctx.globalAlpha = sprites.memoryDarkness * (visible ? 1 - light : 1);
    ctx.fillStyle = '#000';
    ctx.fillRect(px, py, tile, tile);
    ctx.globalAlpha = 1;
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
      if (!end || getCell(state.grid, x + dx, y + dy) === cell) continue;
      const spr = sprites.terrain(end.look, x, y);
      if (spr) sprites.drawShaded(ctx, spr, px + (end.at[0] ?? 0) * tile, py + (end.at[1] ?? 0) * tile, tile, tile, shade, null, 0, dpr);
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
        sprites.drawTile(ctx, under, px, py, tile, dpr);
        water.drawAt(ctx, x, y, px, py, tile, dpr);
        ctx.globalAlpha = sprites.memoryDarkness * (visible ? 1 - light : 1);
        ctx.fillStyle = '#000';
        ctx.fillRect(px, py, tile, tile);
        ctx.globalAlpha = 1;
        return;
      }
    }
    if (spritesOn() && spriteData?.overWater?.[cell] && drawOverWater(cell, px, py, visible, light, x, y)) return;
    let spr = spritesOn() ? terrainSprite(cell, x, y) : null;
    // Glyph-only terrain (webs, stairs) sits on a floor sprite instead of a black square.
    let glyphOnFloor = glyphOnFloorFor(cell, spr);
    if (wallsOn() && (glyphOnFloor || (spr && standsInFront(cell)))) { spr = null; glyphOnFloor = true; cell = 'floor'; }
    if (glyphOnFloor) spr = sprites.terrain('floor', x, y);
    else if (spr && stands(cell)) { const under = sprites.terrain('floor', x, y); if (under) sprites.drawTile(ctx, under, px, py, tile, dpr); }
    if (spr) {
      // Same fade as the glyph look: remembered tiles are dark, lit tiles brighten toward full.
      const under = spriteData.terrainUnderlay?.[cell];
      if (under) { ctx.fillStyle = under; ctx.fillRect(px, py, tile, tile); }
      sprites.drawTile(ctx, spr, px, py, tile, dpr);
      ctx.globalAlpha = sprites.memoryDarkness * (visible ? 1 - light : 1);
      ctx.fillStyle = '#000';
      ctx.fillRect(px, py, tile, tile);
      ctx.globalAlpha = 1;
      if (!glyphOnFloor || cell === 'floor') return;
      const g = visuals.terrain[cell];
      drawGlyph(g.glyph, visible ? g.color : g.memoryColor, px, py, visible ? Math.max(0.35, light) : 1);
      return;
    }
    const look = visuals.terrain[cell];
    if (!look) return;
    if (look.fill) {
      const inset = look.fillInset ?? 1;
      ctx.fillStyle = look.memoryFill;
      ctx.fillRect(px + inset, py + inset, tile - inset * 2, tile - inset * 2);
      if (visible) {
        ctx.globalAlpha = light;
        ctx.fillStyle = grey ? toGrey(look.fill) : look.fill;
        ctx.fillRect(px + inset, py + inset, tile - inset * 2, tile - inset * 2);
        ctx.globalAlpha = 1;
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
      sprites.drawShaded(ctx, spr, px, py, tile, tile, 1 - sprites.memoryDarkness * (visible ? 1 - light : 1), null, 0, dpr);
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
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    for (let i = 0; i < n; i++) {
      const shift = ((x + y + i) % 2 ? 1 : -1) * tile * 0.1;
      ctx.save();
      ctx.translate(px + tile / 2 + shift, py + gap * (i + 1) + 1);
      ctx.scale(scale, scale);
      glyphText(look.glyph, 0, 0);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  // Tile states (burning, frozen, electrified, steam) drawn over terrain.
  function drawStates(x, y, px, py, visible, light = 1) {
    const s = state.env.get(key(x, y));
    if (!s || !visible) return;
    const looks = visuals.states;
    if (s.frozen && !(spritesOn() && fxSquares.drawFrozen(ctx, x, y, px, py, tile, light))) { // Sprites: an ice sheet (fx-squares.js)
      ctx.globalAlpha = looks.frozen.alpha;
      ctx.fillStyle = looks.frozen.fill;
      ctx.fillRect(px, py, tile, tile);
      ctx.globalAlpha = 1;
    }
    if (s.steam && !spritesOn()) { // Sprites: puffs rising (fx-squares.js)
      ctx.globalAlpha = looks.steam.alpha;
      ctx.fillStyle = looks.steam.fill;
      ctx.fillRect(px, py, tile, tile);
      ctx.globalAlpha = 1;
    }
    if (s.burning) {
      // Flames replace the tile's own glyph; they fade in when they spread and dim as they burn out.
      // Half flames (e.g. a Potion of Flame's outer ring) draw fainter.
      const appear = fireAlpha(key(x, y)) * ((s.burning.intensity ?? 1) < 1 ? looks.burning.halfAlpha : 1);
      const strength = (0.5 + 0.5 * (s.burning.turnsLeft / s.burning.total)) * appear;
      ctx.globalAlpha = appear * (spritesOn() ? looks.burning.spriteFill ?? 1 : 1);
      ctx.fillStyle = looks.burning.fill;
      ctx.fillRect(px, py, tile, tile);
      ctx.globalAlpha = 1;
      if (!spritesOn()) drawGlyph(looks.burning.glyph, looks.burning.color, px, py, strength); // Sprites: flames (fx-fire.js)
    } else if (s.embers) {
      ctx.globalAlpha = spritesOn() ? looks.embers.spriteFill ?? 1 : 1;
      ctx.fillStyle = looks.embers.fill;
      ctx.fillRect(px, py, tile, tile);
      ctx.globalAlpha = 1;
      if (!spritesOn()) drawGlyph(looks.embers.glyph, looks.embers.color, px, py); // Sprites: embers rising (fx-fire.js)
    }
    if (s.electrified && !spritesOn()) drawGlyph(looks.electrified.glyph, looks.electrified.color, px, py); // Sprites: sparks (fx-squares.js)
    if (s.gas) drawGas(s.gas, px, py);
  }

  const knownTrapAt = (x, y) => state.traps?.find((t) => t.known && t.x === x && t.y === y);
  // Sprites mode: a known trap with a picture (terrain trap.<id>) lies on the floor, drawn with the
  // floor so wall rims stay over it. Shaded like the floor: remembered ones dark.
  const trapSprite = (trap, x, y) => (trap && spritesOn() ? sprites.terrain(`trap.${trap.id}`, x, y) : null);
  function drawTrapSprite(x, y, px, py, visible, light, grey) {
    const spr = trapSprite(knownTrapAt(x, y), x, y) || (spritesOn() && sprites.decor(getCell(state.grid, x, y), x, y));
    if (spr) sprites.drawShaded(ctx, spr, px, py, tile, tile, 1 - sprites.memoryDarkness * (visible && !grey ? 1 - light : 1), null, 0, dpr);
  }

  // Known traps replace the floor glyph. Remembered ones draw faint.
  function drawTrap(x, y, px, py, visible, light, grey) {
    const trap = knownTrapAt(x, y);
    const look = trap && visuals.traps?.[trap.id];
    if (!look || trapSprite(trap, x, y)) return; // drawn with the floor (drawTrapSprite)
    if (look.chestMark) { // a trapped chest keeps its own glyph and gets a warning corner
      if (grey) return;
      ctx.globalAlpha = visible ? 1 : visuals.traps.memoryAlpha;
      ctx.fillStyle = visuals.traps.chestMarkColor;
      ctx.beginPath();
      ctx.moveTo(px + tile - 2, py + 2);
      ctx.lineTo(px + tile - 2, py + tile * 0.35);
      ctx.lineTo(px + tile * 0.65, py + 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      return;
    }
    ctx.fillStyle = visuals.background;
    ctx.fillRect(px + 1, py + 1, tile - 2, tile - 2);
    if (!visible) drawGlyph(look.glyph, look.color, px, py, visuals.traps.memoryAlpha);
    else drawGlyph(look.glyph, grey ? toGrey(look.color) : look.color, px, py, Math.max(visuals.traps.memoryAlpha, light));
  }

  // Gas: a haze that thickens with density, plus 1-3 dots (thin / thick / toxic) so the level
  // reads without relying on color. Sprites: a fainter haze (spriteFill), the clouds drift over it
  // (fx-squares.js drawGas).
  function drawGas(density, px, py) {
    const look = visuals.states.gas;
    const clouds = spritesOn() && fxSquares.drawsGas();
    ctx.globalAlpha = Math.min(look.maxAlpha, look.baseAlpha + look.alphaPerDensity * density) * (clouds ? look.spriteFill ?? 1 : 1);
    ctx.fillStyle = look.fill;
    ctx.fillRect(px, py, tile, tile);
    if (clouds) { ctx.globalAlpha = 1; return; }
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = look.dot;
    const level = gasDots(density);
    const d = Math.max(2, Math.round(tile / 12));
    const spots = [[0.25, 0.25], [0.75, 0.25], [0.5, 0.75]];
    for (let i = 0; i < level; i++) ctx.fillRect(px + tile * spots[i][0] - d / 2, py + tile * spots[i][1] - d / 2, d, d);
    ctx.globalAlpha = 1;
  }

  function tintTile(x, y, px, py, light) {
    if (tint(x, y, visuals.light.tintStrength, light)) {
      // Sprites: color the tile like colored light (visuals.light.spriteTintBlend), not a flat wash
      // that would lift its shadows into a fog. ASCII keeps the wash: it is what lights the black floor.
      if (spritesOn()) ctx.globalCompositeOperation = visuals.light.spriteTintBlend ?? 'source-over';
      ctx.fillRect(px, py, tile, tile);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
  }

  function drawMap() {
    const { grid } = state;
    const x0 = Math.max(0, Math.floor(-camera.originX / tile));
    const y0 = Math.max(0, Math.floor(-camera.originY / tile));
    const x1 = Math.min(grid.width - 1, Math.ceil((camera.cssWidth - camera.originX) / tile));
    const y1 = Math.min(grid.height - 1, Math.ceil((camera.cssHeight - camera.originY) / tile));

    // How each square on screen is seen: null = never (stays black).
    const seen = (x, y) => {
      const k = key(x, y);
      const visible = state.visible.has(k);
      if (!visible && !state.memory.has(k)) return null;
      const grey = visible && state.darkSeen?.has(k);
      return { visible, grey, light: grey ? darkSightAt(x, y) : visible ? Math.max(brightness(x, y), darkSightAt(x, y)) : 0 };
    };
    const each = (fn) => {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const s = seen(x, y);
          if (s) fn(x, y, camera.originX + x * tile, camera.originY + y * tile, s);
        }
      }
    };
    if (waterOn()) water.update(grid, getCell);
    each((x, y, px, py, s) => { drawTerrain(getCell(grid, x, y), px, py, s.visible, s.light, x, y, s.grey); drawTrapSprite(x, y, px, py, s.visible, s.light, s.grey); });
    // Blood stains (fx-anims.js): on the floor, under wall rims and creatures; remembered squares dim.
    if (spritesOn()) {
      fxAnims.drawStains(ctx, camera.originX, camera.originY, tile, state.run.turn, floorKey(), (x, y) => {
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
      walls.draw(ctx, { x0, y0, x1, y1 }, camera.originX, camera.originY, tile, dpr, (x, y) => getCell(grid, x, y), shadeAt);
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
    const x0 = Math.floor(-camera.originX / tile); const y0 = Math.floor(-camera.originY / tile);
    const x1 = Math.ceil((camera.cssWidth - camera.originX) / tile); const y1 = Math.ceil((camera.cssHeight - camera.originY) / tile);
    if (!c.valid || c.dpr !== dpr || x0 < c.x0 || y0 < c.y0 || x1 > c.x1 || y1 > c.y1) {
      buildMapCache(x0 - MAP_MARGIN, y0 - MAP_MARGIN, x1 + MAP_MARGIN, y1 + MAP_MARGIN);
    }
    const w = (c.x1 - c.x0 + 1) * tile; const h = (c.y1 - c.y0 + 1) * tile;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(c.canvas, camera.originX + c.x0 * tile, camera.originY + c.y0 * tile, w, h);
  }
  function buildMapCache(x0, y0, x1, y1) {
    const c = mapCache;
    const w = (x1 - x0 + 1) * tile; const h = (y1 - y0 + 1) * tile;
    if (!c.canvas) c.canvas = document.createElement('canvas');
    const pw = Math.round(w * dpr); const ph = Math.round(h * dpr);
    if (c.canvas.width !== pw || c.canvas.height !== ph) { c.canvas.width = pw; c.canvas.height = ph; }
    const cctx = c.canvas.getContext('2d');
    cctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cctx.clearRect(0, 0, w, h);
    cctx.font = mainFont; cctx.textAlign = 'center'; cctx.textBaseline = 'middle';
    // drawMap draws through ctx at the camera's origin: point both at the cache for the moment.
    const saved = { ctx, originX: camera.originX, originY: camera.originY, cssWidth: camera.cssWidth, cssHeight: camera.cssHeight };
    ctx = cctx;
    Object.assign(camera, { originX: -x0 * tile, originY: -y0 * tile, cssWidth: w, cssHeight: h });
    try { drawMap(); } finally {
      ctx = saved.ctx;
      Object.assign(camera, { originX: saved.originX, originY: saved.originY, cssWidth: saved.cssWidth, cssHeight: saved.cssHeight });
    }
    Object.assign(c, { valid: true, x0, y0, x1, y1, dpr });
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

  const hexRgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

  // Draws a glyph lit by the light on its tile, its color shifted toward that light's color.
  // (dx, dy) is where to draw (mid-slide); (x, y) is the real tile whose light it uses.
  // span: squares across (2 = a 2×2 creature: its sprite fills the footprint, feet on its bottom row).
  // Creatures face the way they last stepped (faceX -1 left / 1 right). A picture faces right unless
  // its look says facesLeft (sprites.json actorFit, set in the Sprite Picker); a look with its own
  // picture never borrows its monster's setting.
  function flipFor(spriteId, faceX) {
    if (faceX == null) return false;
    return faceX !== (spriteData.actorFit?.[spriteId]?.facesLeft ? -1 : 1);
  }

  let lastHead = null; // { x, y } on screen: the top of the last creature picture drawLit drew, else null
  function drawLit(look, x, y, minBrightness = visuals.light.actorMinBrightness, dx = x, dy = y, spriteId = null, tier = null, span = 1, flip = false) {
    lastHead = null;
    const cell = lightAt(x, y);
    const lit = Math.max(minBrightness, cell?.brightness ?? 0, darkSightAt(x, y));
    const darkSeen = state.darkSeen?.has(key(x, y)); // seen only through Dark Vision: grey
    const spr = spriteId && spritesOn() ? sprites.actor(spriteId) : null;
    if (darkSeen && !spr) {
      drawGlyph(look.glyph, toGrey(look.color), camera.originX + dx * tile, camera.originY + dy * tile, darkSightAt(x, y) + 0.2, tier);
      return;
    }
    if (spr) {
      // Creatures stand up out of their square (sprites.json actorLook): bigger, their feet at
      // feetAt of the tile's height, the body rising out of it into the row above, with a soft
      // shadow placed relative to the feet. Each image's own feet line and body middle
      // (actors[id].feet / .mid, measured by tools/pack_sprites.py) land there, so empty space under
      // the feet doesn't float and art leaning to one side still stands over its square. Each look's
      // own size, lift (the creature only), shadow, shadowLift and shift come from sprites.json actorFit
      // (tools/sprite-picker.html).
      const look2 = spriteData.actorLook ?? {};
      const fit = sprites.fitOf(spriteId);
      const grow = fit.size;
      const size = tile * (look2.scale ?? 1) * grow * span;
      const left = camera.originX + dx * tile;
      const top = camera.originY + dy * tile;
      const groundY = top + tile * (span - 1 + (look2.feetAt ?? 1)); // where the feet stand (its bottom row)
      const feetY = groundY - tile * fit.lift; // lift raises only the creature (a bat flies over its shadow)
      const midX = left + tile * (span / 2 + fit.shift);
      const sh = look2.shadow;
      if (sh) {
        ctx.save();
        ctx.globalAlpha = sh.alpha * lit;
        ctx.fillStyle = '#000';
        ctx.beginPath();
        const shGrow = grow * fit.shadow * span;
        ctx.ellipse(midX, groundY - tile * ((sh.aboveFeet ?? 0) * grow * span + fit.shadowLift), tile * sh.width * shGrow / 2, tile * sh.height * shGrow / 2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      const ref = spriteData.actors?.[spriteId] ?? {};
      // The risen without a look of their own are their monster greyed out (visuals.risenColor).
      const wash = darkSeen ? [128, 128, 128] : look.greyed ? hexRgb(visuals.risenColor) : cell?.rgb;
      const washAmount = darkSeen ? 1 : look.greyed ? visuals.risenSpriteTint ?? 0.6 : cell ? visuals.light.actorTintStrength * 0.5 : 0;
      const blend = darkSeen ? 'saturation' : look.greyed ? 'source-over' : visuals.light.spriteTintBlend;
      if (flip) { ctx.save(); ctx.translate(midX * 2, 0); ctx.scale(-1, 1); } // mirrored about its middle
      // Where its head is drawn, for the awareness mark above it (actors[id].head, measured by the packer).
      lastHead = { x: midX, y: feetY - size * ((ref.feet ?? 1) - (ref.head ?? 0)) };
      sprites.drawShaded(ctx, spr, midX - size * (ref.mid ?? 0.5), feetY - size * (ref.feet ?? 1), size, size,
        darkSeen ? darkSightAt(x, y) + 0.2 : lit, wash, washAmount, dpr, blend);
      if (flip) ctx.restore();
      return;
    }
    const color = cell ? mixColor(look.color, cell.rgb, visuals.light.actorTintStrength) : look.color;
    if (look.scale) ctx.font = fontAt(tile * visuals.fontScale * look.scale); // small creatures draw smaller
    drawGlyph(look.glyph, color, camera.originX + dx * tile, camera.originY + dy * tile, lit, tier);
    if (look.scale) ctx.font = mainFont;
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

  // A flat picture on a square (gold, a Mimic's chest), shaded like terrain: dark when remembered,
  // brightening with the light. Returns false without a picture (draw the glyph instead).
  // Only the picture's own pixels are darkened (a scratch canvas), not the floor around it: a plain
  // black square over the tile showed as a dark box round the gold.
  function drawFlat(spr, x, y, visible) {
    if (!spr) return false;
    const px = camera.originX + x * tile;
    const py = camera.originY + y * tile;
    const light = visible ? Math.max(brightness(x, y), darkSightAt(x, y)) : 0;
    sprites.drawShaded(ctx, spr, px, py, tile, tile, 1 - sprites.memoryDarkness * (1 - light), null, 0, dpr);
    return true;
  }
  const goldSprite = (g) => (spritesOn() && g.gold ? sprites.item(`gold-${g.look ?? 'pile'}`) : null);
  // An item's picture: gold by its pile, potions, wands, staffs, rings and amulets by their look (the
  // same all run, known or not, so a picture never tells you what it is: potion.crimson, wand.oak), the
  // rest by id. null: draw the glyph.
  const itemSprite = (g) => {
    if (!spritesOn()) return null;
    if (g.gold) return goldSprite(g);
    if (!g.item) return null;
    const look = state.appearances?.get(g.item.id)?.sprite;
    // A torch or lantern left burning on the floor: its lit picture (small-torch.lit), if it has one.
    return (look && sprites.item(look)) || (g.lit && sprites.item(`${g.item.id}.lit`)) || sprites.item(g.item.id);
  };
  const mimicChestSprite = (m) => (spritesOn() && m.chestLook ? sprites.terrain(`chest-${m.chestLook}`, m.x, m.y) : null);

  function drawItems() {
    const look = visuals.corpse;
    for (const c of state.corpses ?? []) {
      const k = key(c.x, c.y);
      const seen = state.visible.has(k);
      if (!seen && !state.memory.has(k)) continue;
      if (drawBody(c, seen)) continue;
      const glyph = visuals.actors[c.type]?.glyph ?? '?';
      ctx.save();
      ctx.translate(camera.originX + (c.x + 0.5) * tile, camera.originY + (c.y + 0.5) * tile);
      ctx.rotate(Math.PI / 2);
      ctx.globalAlpha = seen ? look.alpha * Math.max(0.35, state.light?.get(k)?.brightness ?? 0.35) * 1.6 : look.memoryAlpha;
      ctx.fillStyle = state.darkSeen?.has(k) ? toGrey(look.color) : look.color;
      glyphText(glyph, 0, 0);
      ctx.restore();
    }
    for (const g of state.items) {
      const k = key(g.x, g.y);
      let look = g.gold ? visuals.items.gold : g.ammo ? visuals.items.ammo : visuals.items[itemKind(g.item)] ?? visuals.items.weapon;
      // Magical items (wands, staffs, rings, amulets, enchanted gear) are blue on the floor.
      if (g.item && isMagic(g.item)) look = { ...look, color: visuals.items.magicColor };
      if ((state.visible.has(k) || state.memory.has(k)) && drawFlat(itemSprite(g), g.x, g.y, state.visible.has(k))) continue;
      if (state.visible.has(k)) drawLit(look, g.x, g.y);
      else if (state.memory.has(k)) drawGlyph(look.glyph, look.color, camera.originX + g.x * tile, camera.originY + g.y * tile, visuals.items.memoryAlpha);
    }
  }

  // Sprites mode: a body is the creature's own picture, darkened and lying on its side (the way it
  // faced, so it falls forward). A big (2×2) creature's body is not turned: it lies where it stood,
  // dark. Looks: visuals.corpse. Returns false when there is no picture (the glyph is drawn instead).
  function drawBody(c, seen) {
    if (!spritesOn()) return false;
    const spriteId = sprites.lookFor(c.type, { tier: c.tier, traits: c.traits ?? [] }, false, c.as);
    const spr = sprites.actor(spriteId);
    if (!spr) return false;
    const look = visuals.corpse;
    const span = c.size ?? 1;
    const fit = sprites.fitOf(spriteId);
    const ref = spriteData.actors?.[spriteId] ?? {};
    const size = tile * span * fit.size * (look.spriteScale ?? 1);
    const light = seen ? Math.max(0.35, brightness(c.x, c.y)) : 1 - sprites.memoryDarkness;
    const lit = light * (look.spriteBrightness ?? 0.45);
    const cx = camera.originX + (c.x + span / 2) * tile;
    const cy = camera.originY + (c.y + span / 2) * tile;
    const flip = flipFor(spriteId, c.faceX);
    ctx.save();
    ctx.translate(cx, cy);
    if (span === 1) ctx.rotate((flip ? -1 : 1) * Math.PI / 2); // falls forward, the way it faced
    if (flip) ctx.scale(-1, 1);
    sprites.drawShaded(ctx, spr, -size * (ref.mid ?? 0.5), -size / 2, size, size, lit, null, 0, dpr);
    ctx.restore();
    return true;
  }

  // The inspected tile's outline, drawn before the creatures so a sprite standing there covers it.
  function drawInspect() {
    if (!inspected) return;
    const [x, y] = inspected;
    ctx.strokeStyle = visuals.inspect.lineColor;
    ctx.lineWidth = visuals.inspect.lineWidth;
    ctx.strokeRect(camera.originX + x * tile + 1, camera.originY + y * tile + 1, tile - 2, tile - 2);
  }

  // Blunt-weapon preview: where an adjacent enemy would be knocked, or that it would slam.
  function drawKnockback() {
    for (const kb of state.knockbackPreview ?? []) {
      if (kb.type === 'push') {
        const px = camera.originX + kb.to[0] * tile;
        const py = camera.originY + kb.to[1] * tile;
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = visuals.knockback.push;
        ctx.lineWidth = 2;
        ctx.strokeRect(px + 3, py + 3, tile - 6, tile - 6);
        ctx.setLineDash([]);
      } else {
        const px = camera.originX + kb.x * tile;
        const py = camera.originY + kb.y * tile;
        ctx.fillStyle = visuals.knockback.slam;
        ctx.font = fontAt(tile * 0.4);
        ctx.fillText('!', px + tile - 6, py + 7);
        ctx.font = mainFont;
      }
    }
  }

  function drawAim() {
    if (!aimView) return;
    const a = visuals.aim;
    const at = ([x, y]) => [camera.originX + x * tile, camera.originY + y * tile];
    for (const c of aimView.affected ?? []) {
      const [px, py] = at(c);
      ctx.fillStyle = aimView.danger && c[0] === state.player.x && c[1] === state.player.y ? a.danger : a.affected;
      ctx.fillRect(px, py, tile, tile);
    }
    ctx.fillStyle = a.path;
    for (const c of aimView.path ?? []) {
      const [px, py] = at(c);
      ctx.fillRect(px + tile * 0.42, py + tile * 0.42, tile * 0.16, tile * 0.16);
    }
    const box = aimView.impact ?? aimView.target;
    if (box) {
      const [px, py] = at(box);
      ctx.strokeStyle = a.impact;
      ctx.lineWidth = 2;
      ctx.strokeRect(px + 2, py + 2, tile - 4, tile - 4);
    }
    if (aimView.danger) {
      const [px, py] = at([state.player.x, state.player.y]);
      ctx.strokeStyle = a.danger;
      ctx.lineWidth = 2;
      ctx.strokeRect(px + 1, py + 1, tile - 2, tile - 2);
    }
  }

  // A 2×2 boss: one glyph spanning its whole footprint.
  function drawBig(look, m, dx, dy, size) {
    const cell = lightAt(m.x, m.y) ?? lightAt(m.x + 1, m.y + 1);
    const lit = Math.max(visuals.light.actorMinBrightness, cell?.brightness ?? 0);
    const color = cell ? mixColor(look.color, cell.rgb, visuals.light.actorTintStrength) : look.color;
    ctx.font = fontAt(tile * visuals.fontScale * size);
    const cx = camera.originX + dx * tile + (tile * size) / 2;
    const cy = camera.originY + dy * tile + (tile * size) / 2 + 2;
    const tier = visuals.actorTiers?.[m.tier];
    if (tier) strokeOutline(look.glyph, cx, cy, tier, tile * size * 0.6);
    ctx.globalAlpha = lit;
    ctx.fillStyle = color;
    glyphText(look.glyph, cx, cy);
    ctx.globalAlpha = 1;
    ctx.font = mainFont;
  }

  function drawActors() {
    drawItems();
    for (const g of state.groundLights) {
      if (!state.visible.has(key(g.x, g.y))) continue;
      if (spritesOn() && drawGroundLight(g)) continue;
      drawLit(visuals.groundLights[g.source], g.x, g.y);
    }
    drawMasses();
    // Back to front (by row), so a taller sprite in front overlaps the one behind it; the hero
    // is drawn in its row too.
    const row = (a) => (a ? a.y + (a.size ?? 1) - 1 : state.player.y); // a 2×2 creature stands on its bottom row
    const order = [...state.monsters, null].sort((a, b) => row(a) - row(b));
    for (const m of order) {
      if (m === null) { drawPlayer(); continue; }
      if (m.hidden) continue; // Glass Ooze in poor light
      const size = m.size ?? 1;
      const seen = size > 1
        ? [0, 1].some((ox) => [0, 1].some((oy) => state.visible.has(key(m.x + ox, m.y + oy))))
        : state.visible.has(key(m.x, m.y));
      // A disguised Mimic out of sight is remembered like a real chest: faint, where you saw it.
      if (!seen && m.disguised && m.disguiseSeen && state.memory.has(key(m.x, m.y))) {
        if (drawFlat(mimicChestSprite(m), m.x, m.y, false)) continue;
        const look = visuals.terrain.chest;
        drawGlyph(look.glyph, look.color, camera.originX + m.x * tile, camera.originY + m.y * tile, visuals.items.memoryAlpha);
        continue;
      }
      if (!seen) continue;
      const [dx, dy] = displayPos(m.id, m.x, m.y);
      if (m.disguised) { // A Mimic looks like a chest (its floor's: m.chestLook)
        if (!drawFlat(mimicChestSprite(m), m.x, m.y, true)) drawLit(visuals.terrain.chest, m.x, m.y);
        continue;
      }
      // The Blob's cells: in Sprites mode each is its own slime; otherwise one soft mass (drawMasses).
      if (massDrawn(m.type)) continue;
      if (visuals.actors[m.type]?.overlay) { drawOverlay(visuals.actors[m.type], m.x, m.y, dx, dy); continue; }
      const spriteId = sprites.variantFor(sprites.lookFor(m.type, m.promo, m.risen, m.mimicLook), m.id);
      if (size > 1) {
        if (!(spritesOn() && sprites.actor(spriteId))) { lastHead = null; drawBig(visuals.actors[m.type], m, dx, dy, size); drawAwareness(m, dx, dy); continue; }
        // A sprite over the whole footprint, lit by its brightest square.
        let lx = m.x; let ly = m.y;
        for (let oy = 0; oy < size; oy++) for (let ox = 0; ox < size; ox++) {
          if (brightness(m.x + ox, m.y + oy) > brightness(lx, ly)) { lx = m.x + ox; ly = m.y + oy; }
        }
        drawLit(visuals.actors[m.type], lx, ly, undefined, dx, dy, spriteId, visuals.actorTiers?.[m.tier], size, flipFor(spriteId, m.faceX));
        drawAwareness(m, dx, dy);
        continue;
      }
      // The risen are grey (a sprite too, unless it has a risen look of its own: goblin.risen).
      const look = m.risen ? { ...visuals.actors[m.type], color: visuals.risenColor, greyed: !spriteId.endsWith('.risen') } : visuals.actors[m.type];
      drawLit(look, m.x, m.y, undefined, dx, dy, spriteId, visuals.actorTiers?.[m.tier], 1, flipFor(spriteId, m.faceX));
      if (m.held > 0 && isVisibleTile(m.x, m.y)) drawHeld(m.heldBy, dx, dy);
      drawAwareness(m, dx, dy);
    }
  }

  // Sprites mode: a light lying on the floor. A dropped torch is its lit picture (embers rise from it:
  // fx.fire.sources); a pool from a thrown Potion of Glow is a soft glow, pulsing, fading as it runs
  // out. Looks: visuals.json groundLights[source] sprite / pool. false: draw the glyph.
  function drawGroundLight(g) {
    const look = visuals.groundLights[g.source] ?? {};
    if (look.sprite) return drawFlat(sprites.item(look.sprite), g.x, g.y, true);
    const p = look.pool;
    if (!p) return false;
    const cx = camera.originX + (g.x + 0.5) * tile, cy = camera.originY + (g.y + 0.6) * tile;
    const left = g.total ? Math.max(0.3, g.turnsLeft / g.total) : 1;
    const pulse = 0.85 + 0.15 * Math.sin((realNow() / (p.pulseMs ?? 1400)) * Math.PI * 2);
    const r = tile * (p.size ?? 0.55);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, p.flat ?? 0.6);
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    grad.addColorStop(0, p.core ?? '#ffffe0');
    grad.addColorStop(0.45, p.color ?? '#e6f2a0');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = (p.alpha ?? 0.8) * left * pulse;
    ctx.fillStyle = grad;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
    return true;
  }

  // Creatures drawn as one soft mass over their squares (visuals.actors[type].mass: the Blob's cells),
  // see-through so what they swallowed shows, under the core and anything standing in them.
  // A mass creature with a picture is drawn as its pictures in Sprites mode instead (Eric 2026-12-15).
  function massDrawn(type) {
    return !!visuals.actors[type]?.mass && !(spritesOn() && sprites.actor(type));
  }
  function drawMasses() {
    const byType = new Map();
    for (const m of state.monsters) if (massDrawn(m.type)) (byType.get(m.type) ?? byType.set(m.type, []).get(m.type)).push(m);
    for (const [type, cells] of byType) {
      const look = visuals.actors[type];
      // massWith: other creatures the mass runs under (the Blob's core sits in its own slime).
      const list = [...cells, ...state.monsters.filter((m) => look.massWith?.includes(m.type))];
      mass.update(type, look, list.map((m) => [m.x, m.y]));
      for (const m of list) {
        if (m.hidden || !state.visible.has(key(m.x, m.y))) continue;
        ctx.globalAlpha = look.alpha * Math.max(visuals.light.actorMinBrightness, brightness(m.x, m.y));
        mass.drawAt(ctx, type, m.x, m.y, camera.originX + m.x * tile, camera.originY + m.y * tile, tile, !!state.darkSeen?.has(key(m.x, m.y)));
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawOverlay(look, x, y, dx, dy) {
    ctx.save();
    ctx.globalAlpha = look.alpha * Math.max(visuals.light.actorMinBrightness, brightness(x, y));
    ctx.fillStyle = state.darkSeen?.has(key(x, y)) ? toGrey(look.color) : look.color;
    const inset = tile * (look.inset ?? 0);
    ctx.fillRect(camera.originX + dx * tile + inset, camera.originY + dy * tile + inset, tile - 2 * inset, tile - 2 * inset);
    ctx.restore();
  }

  // Over its head: what your sneak hit would do if you struck it now (next to you, off guard), else a groggy creature's mark, 'z' asleep, '!!!' spotted, '!' alerted, '?' unaware. Looks: visuals.awareness.
  // In Sprites mode the mark sits centred just above the creature's head (its picture stands taller
  // than its square, so the square's corner is its face); in ASCII, in the square's top-right corner.
  function drawAwareness(m, dx, dy) {
    const look = visuals.awareness;
    const size = m.size ?? 1;
    const p = state.player;
    const near = p.x >= m.x - 1 && p.x <= m.x + size && p.y >= m.y - 1 && p.y <= m.y + size;
    const sneak = near ? sneakOn(state, m) : 0;
    const head = lastHead;
    const mark = (text, color, sz) => (head ? drawMarkAt(text, head.x, head.y - tile * (look.gap ?? 0), color, sz) : drawMark(text, dx + size - 1, dy, color, sz));
    if (sneak) mark(look.sneak.text.replace('{damage}', sneak), look.sneak.color, look.size);
    else if (m.groggy?.mark) mark(m.groggy.mark, visuals.groggy.color, visuals.groggy.size);
    else if (m.asleep) mark(look.asleep.text, look.asleep.color, look.size);
    else if (m.aware) mark(look.spotted.text, look.spotted.color, look.size);
    else if (m.alerted > 0) mark(look.alerted.text, look.alerted.color, look.size);
    else mark(look.unaware.text, look.unaware.color, look.size);
  }

  // A mark centred on (cx, y), its bottom at y (over a creature picture's head).
  function drawMarkAt(text, cx, y, color, size) {
    ctx.save();
    ctx.font = fontAt(tile * size);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = color;
    ctx.fillText(text, cx, y);
    ctx.restore();
  }

  function drawPlayer() {
    const [px, py] = displayPos('player', state.player.x, state.player.y);
    const heroId = sprites.heroLook(heroGear(state.player));
    drawLit(visuals.actors.player, state.player.x, state.player.y, 1, px, py, heroId, null, 1, flipFor(heroId, state.player.faceX));
    if (state.player.held > 0) drawHeld(state.player.heldBy, px, py);
  }

  // A word over a creature's head (a waking bear's 'ZZZ'). Look: visuals.groggy.
  function drawMark(text, dx, dy, color = visuals.groggy.color, size = visuals.groggy.size) {
    ctx.save();
    ctx.font = fontAt(tile * size);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = color;
    ctx.fillText(text, camera.originX + (dx + 1) * tile - 1, camera.originY + dy * tile + 1);
    ctx.restore();
  }

  const isVisibleTile = (x, y) => !!state.visible?.has(`${x},${y}`);

  // Something is holding this creature: a web is drawn as a web over it; anything else
  // (snare, bite, paralysis) as a ring. Shapes, not just colors. Looks: visuals.held.
  function drawHeld(kind, dx, dy) {
    const held = spritesOn() && spriteData?.heldLooks?.[kind];
    const heldSpr = held && sprites.item(held.look);
    if (heldSpr) { // a picture over the creature (sprites.json heldLooks), lit like its square
      const [x, y] = [Math.round(dx), Math.round(dy)];
      const s = tile * (held.size ?? 1);
      ctx.globalAlpha = held.alpha ?? 1;
      sprites.drawShaded(ctx, heldSpr, camera.originX + (dx + 0.5) * tile - s / 2, camera.originY + (dy + 0.5 - (held.lift ?? 0)) * tile - s / 2, s, s,
        1 - sprites.memoryDarkness * (1 - Math.max(brightness(x, y), darkSightAt(x, y))), null, 0, dpr);
      ctx.globalAlpha = 1;
      return;
    }
    const look = visuals.held[kind] ?? visuals.held.default;
    const cx = camera.originX + (dx + 0.5) * tile;
    const cy = camera.originY + (dy + 0.5) * tile;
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

  function draw() {
    ctx.fillStyle = visuals.background;
    ctx.fillRect(0, 0, camera.cssWidth, camera.cssHeight);
    if (!state) return;
    updateCamera();
    ctx.font = mainFont;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawMapLayer();
    if (spritesOn()) fxFire.drawFlames(ctx, camera, tile, isVisibleTile, fireAlpha);
    if (spritesOn()) fxSquares.drawSparks(ctx, camera, tile, isVisibleTile);
    if (spritesOn()) fxSquares.drawFalls(ctx, camera, tile, isVisibleTile);
    drawPreview();
    drawTargeting();
    drawAim();
    drawInspect();
    drawActors();
    if (spritesOn()) fxFire.drawRising(ctx, camera, tile, isVisibleTile);
    if (spritesOn()) fxSquares.drawSteam(ctx, camera, tile, isVisibleTile);
    if (spritesOn()) fxSquares.drawGas(ctx, camera, tile, isVisibleTile);
    fxAuras.draw({ ctx, camera, tile, state, visible: isVisibleTile, spritesOn: spritesOn(), pos: displayPos });
    if (spritesOn()) fxTraps.draw({ ctx, camera, tile, visible: isVisibleTile });
    fxAnims.draw(ctx, camera, tile, isVisibleTile);
    heard.draw(ctx, camera, tile, isVisibleTile);
    drawKnockback();
    fxMissiles.draw({ ctx, camera, tile, sprites: spritesOn(), visible: isVisibleTile });
    drawPopups();
  }

  EventBus.on('state:changed', (s) => {
    state = s;
    invalidateMap();
    trackAnimations();
    if (!frame) loop();
  });
  EventBus.on('preview:changed', (p) => { preview = p; draw(); });
  EventBus.on('targeting:changed', (t) => { targeting = t?.aim ? null : t; draw(); });
  EventBus.on('aim:changed', (a) => { aimView = a; draw(); });
  EventBus.on('inspect:show', ({ x, y }) => { inspected = [x, y]; draw(); });
  EventBus.on('inspect:hide', () => { inspected = null; draw(); });
  EventBus.on('fx:shot', (e) => { if (state) fxMissiles.shot(e, [state.player.x, state.player.y]); if (!frame) loop(); });
  EventBus.on('fx:area', (e) => { fxMissiles.area(e); if (!frame) loop(); });
  EventBus.on('fx:trap', (e) => {
    if (e.victim) trapHits.set(e.victim, { dir: e.dir, start: now() });
    fxTraps.trap(e);
    if (!frame) loop();
  });
  EventBus.on('fx:cast', (e) => { fxTraps.cast(e); if (!frame) loop(); });
  EventBus.on('fx:channel', (e) => { fxAuras.channel(e); if (!frame) loop(); });
  EventBus.on('fx:heard', ({ steps }) => { heard.add(steps); if (!frame) loop(); });
  EventBus.on('fx:bump', ({ id, dx, dy }) => {
    const len = Math.hypot(dx, dy) || 1;
    bumps.set(id, { dx: dx / len, dy: dy / len, start: now() });
    if (!frame) loop();
  });
  const applyDisplay = (s) => {
    useSprites = s?.display === 'sprites' && sprites.available;
    if (useSprites) sprites.load();
  };
  applyDisplay(getSettings());
  setPace({ speed: getSettings()?.speed || 1 });
  EventBus.on('settings:changed', (s) => { applyDisplay(s); if ((s?.speed || 1) !== pace.speed) setPace({ speed: s?.speed || 1 }); invalidateMap(); draw(); });
  new ResizeObserver(resize).observe(canvas);
  resize();

  return { draw };
}
