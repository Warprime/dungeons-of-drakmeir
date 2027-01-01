// Canvas renderer. Listens for 'state:changed' and 'preview:changed'; emits 'camera:changed'
// so input can convert taps to tiles. Look comes from data/visuals.json.

import { EventBus } from '../core/event-bus.js?v=0.20.36';
import { getSettings } from '../core/settings.js?v=0.20.36';
import { getCell, key } from '../game/grid.js?v=0.20.36';
import { createSprites } from './sprites.js?v=0.20.36';
import { hashString } from '../core/rng.js?v=0.20.36';
import { createWalls } from './walls.js?v=0.20.36';
import { createWater } from './water.js?v=0.20.36';
import { createMass } from './mass.js?v=0.20.36';
import { createHeard } from './heard.js?v=0.20.36';
import { createFxAnims } from './fx-anims.js?v=0.20.36';
import { createFxFire } from './fx-fire.js?v=0.20.36';
import { createFxMissiles } from './fx-missiles.js?v=0.20.36';
import { createFxTraps } from './fx-traps.js?v=0.20.36';
import { createFxAuras } from './fx-auras.js?v=0.20.36';
import { createSquish } from './squish.js?v=0.20.36';
import { createFxSquares } from './fx-squares.js?v=0.20.36';
import { drawTreasureGlow } from './treasure-glow.js?v=0.20.36';
import { createLevelUpFx } from './fx-levelup.js?v=0.20.36';
import { createMapLayer } from './map-layer.js?v=0.20.36';
import { createStatues } from './statues.js?v=0.20.36';
import { createHeld } from './held.js?v=0.20.36';
import { createRings } from './rings.js?v=0.20.36';

// heroGear(player) -> { armor, weapon }: what the hero wears and holds, for its look (sprites.json heroLooks).
export function createRenderer(canvas, visuals, maxDpr, itemKind, spriteData, gasConfig, heroGear = () => null, isMagic = () => false, sneakOn = () => 0, terrainDefs = {}, lightData = null) {
  const gasDots = (d) => (d >= gasConfig.toxicDensity ? 3 : d >= gasConfig.igniteDensity ? 2 : 1);
  let ctx = canvas.getContext('2d'); // points at the map cache while it is being drawn (buildMapCache)
  let dpr = 1;
  let useSprites = false; // the Display setting (☰ menu, or 'V'): ASCII or Sprites
  const sprites = createSprites(spriteData, () => { invalidateMap(); draw(); }, visuals.readability);
  const spritesOn = () => useSprites && sprites.enabled;
  const walls = createWalls(spriteData, sprites);
  const wallsOn = () => spritesOn() && walls.ready(); // dual-grid rock (walls.js) instead of per-square wall sprites
  // A bridge lies over water (sprites.json overWater): the water is drawn under it as that depth.
  const water = createWater(spriteData, sprites, (cell) => terrainDefs[cell]?.waterDepth ?? spriteData?.overWater?.[cell]?.depth,
    (cell) => !!terrainDefs[cell]?.foul, (cell) => walls.isRock(cell));
  const waterOn = () => spritesOn() && water.ready(); // water squares: floor with a water picture over it (water.js)
  const mass = createMass(); // the Blob's cells as one soft mass (mass.js)
  // Bigger tiles with a mouse (PC), smaller on touch screens.
  const touch = matchMedia('(pointer: coarse)').matches;
  // Crisp squares (docs/readability-plan.md phase 2): the art is ts.art pixels a square, sharp only when a square
  // is a whole multiple of that in screen pixels. Where the base size isn't, it grows to the next one that is
  // (Eric 2026-12-24: bigger, not smaller): a 3x phone 32 -> 42.7 css px, Windows at 125% 64 -> 102.4. 100% and 2x
  // screens keep the base. Picked once at start; a later browser zoom keeps it (still works, just not crisp).
  const ts = visuals.tileSize;
  const baseTile = touch ? ts.touch : ts.desktop;
  const startDpr = Math.min(window.devicePixelRatio || 1, maxDpr);
  const tile = ts.crisp && ts.art ? (Math.ceil((baseTile * startDpr) / ts.art - 1e-6) * ts.art) / startDpr : baseTile;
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
  const levelUpFx = createLevelUpFx(visuals, now); // gold burst on the hero before the perk card
  const fxFire = createFxFire(spriteData, sprites, visuals.fx, realNow); // flames, embers and smoke (Sprites mode)
  const fxMissiles = createFxMissiles(spriteData, sprites, visuals.fx, now); // things in flight, bursts where they land
  const fxTraps = createFxTraps(spriteData, sprites, now); // traps going off, monster spells
  const fxAuras = createFxAuras(spriteData, sprites, visuals, realNow); // a caster charging, you on fire
  const held = createHeld(visuals.held, spriteData, sprites, spritesOn);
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

  // Squash and stretch (render/squish.js): breathing, steps, lunges, hits, falls.
  const rings = createRings(visuals, now); // search and step rings
  const squish = createSquish(visuals.squish, motion, bumps, now, realNow, visuals.animation.bumpMs);
  let squishNext = null; // { sx, sy, lift } for the next creature picture drawLit draws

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
  const impacts = []; // ASCII: a quick red X where a blow lands on a thing that breaks { x, y, start }
  EventBus.on('run:starting', () => { popups.length = 0; impacts.length = 0; rings.clear(); bumps.clear(); waitingMoves.clear(); heard.clear(); fxAnims.clear(); fxFire.clear(); fxMissiles.clear(); fxTraps.clear(); trapHits.clear(); fxSquares.clear(); fxAuras.clear(); levelUpFx.clear(); });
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
    if (p.kind === 'damage' && state) { // the one hit squashes (squish.js)
      const c = p.id === 'player' ? state.player : state.monsters.find((m) => m.id === p.id);
      if (c) { squish.hit(p.id, Math.abs(parseInt(p.text, 10)) || 1, c.maxHp); if (!frame) loop(); }
    }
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

  // A body that will rise (undead.js): faint dark motes drifting up off it until it gets up (visuals.json risingMotes).
  function drawRisingMotes() {
    const look = visuals.risingMotes;
    if (!look || !state.corpses) return;
    const t = now();
    for (const b of state.corpses) {
      if (b.riseAt == null || !isVisibleTile(b.x, b.y)) continue;
      for (let j = 0; j < look.count; j++) {
        const k = ((t / look.cycleMs) + j / look.count + ((b.x * 7 + b.y * 13) % 10) / 10) % 1; // each mote's own phase
        const wob = Math.sin((t / 400) + j * 2.1) * 0.12;
        const x = camera.originX + (b.x + 0.5 + ((j * 0.37) % 0.6) - 0.3 + wob) * tile;
        const y = camera.originY + (b.y + 0.75 - k * look.rise) * tile;
        ctx.globalAlpha = look.alpha * Math.sin(Math.PI * k);
        ctx.fillStyle = look.colors[j % look.colors.length];
        const s = Math.max(2, tile * look.size);
        ctx.fillRect(x - s / 2, y - s / 2, s, s);
      }
    }
    ctx.globalAlpha = 1;
  }

  // A quick red X over a struck thing (ASCII; visuals.json impactMark): full, then fading out.
  function drawImpacts() {
    const look = visuals.impactMark;
    if (!look) { impacts.length = 0; return; }
    ctx.font = fontAt(tile * (look.scale ?? 1));
    for (const p of [...impacts]) {
      const t = (now() - p.start) / look.ms;
      if (t >= 1) { impacts.splice(impacts.indexOf(p), 1); continue; }
      if (!isVisibleTile(p.x, p.y)) continue;
      ctx.globalAlpha = t < 0.5 ? 1 : 1 - (t - 0.5) / 0.5;
      ctx.fillStyle = look.color;
      ctx.fillText(look.glyph, camera.originX + (p.x + 0.5) * tile, camera.originY + (p.y + 0.5) * tile);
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
  // A body about to rise (undead.js riseAt) in sight: its dark motes keep drifting.
  const risingInSight = () => !!state?.corpses?.some((b) => b.riseAt != null && isVisibleTile(b.x, b.y));
  function animating() { return busy() || fireInSight() || risingInSight() || !!(aimView?.impact ?? aimView?.target) || (!!state && squish.idleFrameMs() != null); } // aiming: the target marker pulses
  function busy() {
    const t = now();
    if (squish.busy() || fxMissiles.active() || fxTraps.active() || bumps.size || popups.length || impacts.length || rings.active() || heard.active() || fxAnims.active() || levelUpFx.active()) return true;
    for (const m of motion.values()) if (t - m.start < m.ms) return true;
    for (const start of fireStart.values()) if (t - start < visuals.animation.fireFadeMs) return true;
    return mapLayer.fading(); // the light gliding to the new turn's (map-layer.js)
  }

  // F8: a speed readout (Eric's fire slowdown): frames a second, how long drawing a frame takes, and
  // how long the last turn took to work out. Off unless asked for; nothing saved.
  let perf = null;
  EventBus.on('perf:toggle', () => { perf = perf ? null : { frames: [], draws: [], turnMs: 0, turnStart: 0 }; draw(); });
  EventBus.on('turn:begin', () => { if (perf) perf.turnStart = performance.now(); });
  function timedDraw() {
    if (!perf) { draw(); return; }
    const t0 = performance.now();
    draw();
    const t1 = performance.now();
    perf.frames.push(t1); perf.draws.push(t1 - t0);
    while (perf.frames.length && t1 - perf.frames[0] > 1000) { perf.frames.shift(); perf.draws.shift(); }
    drawPerf();
  }
  function drawPerf() {
    const avg = perf.draws.reduce((a, b) => a + b, 0) / (perf.draws.length || 1);
    const burning = state ? [...state.env.values()].filter((s) => s.burning).length : 0;
    const lines = [`${perf.frames.length} fps`, `draw ${avg.toFixed(1)} ms (max ${Math.max(0, ...perf.draws).toFixed(1)})`,
      `turn ${perf.turnMs.toFixed(0)} ms`, `fire ${burning} sq · ${spritesOn() ? 'sprites' : 'letters'} · dpr ${dpr}`];
    ctx.save();
    ctx.font = '12px monospace'; ctx.textAlign = 'right'; ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(camera.cssWidth - 230, 46, 224, lines.length * 15 + 8);
    ctx.fillStyle = '#9f9';
    lines.forEach((l, i) => ctx.fillText(l, camera.cssWidth - 12, 50 + i * 15));
    ctx.restore();
  }

  function loop(t) {
    frameTime = t ?? null;
    const gap = Math.min(fxFire.frameMs(), squish.idleFrameMs() ?? Infinity); // fire and breathing redraw at their own slower pace
    if (t == null || busy() || t - lastDrawn >= gap - 2) { timedDraw(); lastDrawn = t ?? performance.now(); }
    const more = animating(); // judged at the frame's time too, or the last frame of a slide could stop short
    frameTime = null;
    frame = more ? requestAnimationFrame(loop) : null;
  }

  function fireAlpha(k) {
    const start = fireStart.get(k);
    if (start === undefined) return 1;
    return Math.min(1, (now() - start) / visuals.animation.fireFadeMs);
  }
  // picks: where each creature's picture was drawn this frame (css px), so a click on the picture finds
  // it (input.js); shared by reference with the copies sent in 'camera:changed'.
  let camera = { originX: 0, originY: 0, tile, cssWidth: 0, cssHeight: 0, picks: [] };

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
    // On whole screen pixels (not css pixels), so squares land on the pixel grid at any screen scale.
    camera.originX = Math.round((camera.cssWidth / 2 - (px + 0.5) * tile) * dpr) / dpr;
    camera.originY = Math.round((camera.cssHeight / 2 - (py + 0.5) * tile) * dpr) / dpr;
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

  // The map layer (map-layer.js): terrain, standing things, traps, tile states, light, the map cache.
  const mapLayer = createMapLayer({
    get ctx() { return ctx; }, set ctx(c) { ctx = c; },
    get state() { return state; }, get dpr() { return dpr; }, get camera() { return camera; },
    sprites, walls, water, spriteData, visuals, terrainDefs, tile, mainFont, spritesOn, wallsOn, waterOn,
    drawGlyph, glyphText, toGrey, tint, brightness, darkSightAt, fireAlpha, fxSquares, fxAnims, floorKey, gasDots,
    now, fireStart, heldCell: (x, y) => heldCells.get(key(x, y)),
    shadowsOn: () => getSettings()?.shadows !== false, lightData, isMagic, // wall shadows (light-layer.js)
  });
  function invalidateMap() { mapLayer.invalidateMap(); }

  // Squares drawn as they were until their moment in the playback (fx:cellHold, sent at once, then
  // fx:cellRelease in its beat): the Basilisk lunges at a statue, and only then does it break.
  const heldCells = new Map();
  const { statuesToDraw, drawStatue, drawDisguisedStatue } = createStatues({ state: () => state, visuals, sprites, spritesOn, drawLit, flipFor, heldCell: (x, y) => heldCells.get(key(x, y)) });
  EventBus.on('fx:cellHold', ({ x, y, cell }) => { heldCells.set(key(x, y), cell); invalidateMap(); });
  EventBus.on('fx:cellRelease', ({ x, y, afterMs = 0, cast = null, sfx = null }) => {
    setTimeout(() => {
      heldCells.delete(key(x, y));
      invalidateMap();
      if (cast) EventBus.emit('fx:cast', cast);
      if (sfx) EventBus.emit('sfx', { name: sfx });
      if (!frame) loop();
    }, afterMs / (getSettings()?.speed || 1));
  });
  EventBus.on('run:starting', () => heldCells.clear());

  // The way a tap will walk you (Eric 2026-12-31, like aiming): a dotted line of small dots through the
  // middle of each square on the way, from you to the square, marked with a box and an X.
  function drawPreview() {
    if (!preview || !preview.length) return;
    const look = visuals.pathPreview;
    const mid = ([x, y]) => [camera.originX + (x + 0.5) * tile, camera.originY + (y + 0.5) * tile];
    const [hx, hy] = displayPos('player', state.player.x, state.player.y);
    const points = [mid([hx, hy]), ...preview.map(mid)];
    const gap = tile * (look.dotSpacing ?? 0.2);
    let total = 0;
    for (let i = 1; i < points.length; i++) total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    const skipStart = tile * 0.35; const stop = total - tile * 0.32; // clear of the hero and the X
    ctx.fillStyle = look.color;
    let d = skipStart; let walked = 0;
    for (let i = 1; i < points.length && d < stop; i++) {
      const [ax, ay] = points[i - 1]; const [bx, by] = points[i];
      const seg = Math.hypot(bx - ax, by - ay);
      while (d < walked + seg && d < stop) {
        const k = (d - walked) / seg;
        ctx.beginPath(); ctx.arc(ax + (bx - ax) * k, ay + (by - ay) * k, tile * (look.dotSize ?? 0.045), 0, Math.PI * 2); ctx.fill();
        d += gap;
      }
      walked += seg;
    }
    const [x, y] = preview[preview.length - 1];
    const px = camera.originX + x * tile; const py = camera.originY + y * tile;
    ctx.strokeStyle = look.target;
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 2, py + 2, tile - 4, tile - 4);
    const r = tile * 0.2; const [cx, cy] = mid([x, y]);
    ctx.lineWidth = Math.max(2, tile * 0.06);
    ctx.beginPath(); ctx.moveTo(cx - r, cy - r); ctx.lineTo(cx + r, cy + r); ctx.moveTo(cx + r, cy - r); ctx.lineTo(cx - r, cy + r); ctx.stroke();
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
  let lastBox = null; // where that picture's body is on screen (camera.picks)
  // The creature under the mouse (or just tapped) gets an outline (visuals.json targetHighlight).
  let outlineNext = null;
  let hoverId = null;
  let hoverItem = null; // 'x,y' of the item square under the mouse
  let flash = null; // { id, until }
  const highlighted = (m) => m.id === hoverId || (flash && flash.id === m.id && performance.now() < flash.until);
  function drawLit(look, x, y, minBrightness = visuals.light.actorMinBrightness, dx = x, dy = y, spriteId = null, tier = null, span = 1, flip = false) {
    lastHead = null;
    lastBox = null;
    const squishIn = squishNext; // used only by a creature picture, never left for the next one
    squishNext = null;
    const cell = lightAt(x, y);
    const lit = look.remembered ? 1 - sprites.memoryDarkness : Math.max(minBrightness, cell?.brightness ?? 0, darkSightAt(x, y));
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
      const sq = squishIn ?? { sx: 1, sy: 1, lift: 0 }; // squash and stretch about the feet (squish.js)
      const groundY = top + tile * (span - 1 + (look2.feetAt ?? 1)); // where the feet stand (its bottom row)
      const feetY = groundY - tile * fit.lift - (sq.lift ? Math.round(tile * sq.lift * dpr) / dpr : 0); // lift raises only the creature (a bat flies over its shadow; bobbing by whole pixels)
      const w = size * sq.sx, h = size * sq.sy;
      const midX = left + tile * (span / 2 + fit.shift);
      const sh = look2.shadow;
      if (sh) {
        ctx.save();
        ctx.globalAlpha = sh.alpha * lit;
        ctx.fillStyle = '#000';
        ctx.beginPath();
        const shGrow = grow * fit.shadow * span * sq.sx * (1 - Math.min(0.4, sq.lift * 2)); // wider when squashed, smaller when it bobs up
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
      lastHead = { x: midX, y: feetY - h * ((ref.feet ?? 1) - (ref.head ?? 0)) };
      const halfW = Math.max(tile * 0.35, size * 0.3);
      lastBox = { left: midX - halfW, right: midX + halfW, top: lastHead.y, bottom: feetY };
      // Breathing (squish.js): the body above the waist rises whole screen pixels.
      const breathe = sq.rise ? { cut: (ref.head ?? 0) + ((ref.feet ?? 1) - (ref.head ?? 0)) * sq.cut, up: Math.round(sq.rise * tile * dpr) } : null;
      const hl = outlineNext;
      if (hl) { // the target outline
        ctx.globalAlpha = hl.alpha ?? 1;
        sprites.drawOutline(ctx, spr, midX - w * (ref.mid ?? 0.5), feetY - h * (ref.feet ?? 1), w, h, hl.color, hl.width, dpr, breathe);
        ctx.globalAlpha = 1;
      }
      if (look.stone) sprites.drawStone(ctx, spr, midX - w * (ref.mid ?? 0.5), feetY - h * (ref.feet ?? 1), w, h, lit, hexRgb(look.stone), look.stoneLift ?? 0.35, dpr);
      else sprites.drawShaded(ctx, spr, midX - w * (ref.mid ?? 0.5), feetY - h * (ref.feet ?? 1), w, h,
        darkSeen ? darkSightAt(x, y) + 0.2 : lit, wash, washAmount, dpr, blend, breathe);
      if (flip) ctx.restore();
      return;
    }
    const color = cell ? mixColor(look.color, cell.rgb, visuals.light.actorTintStrength) : look.color;
    if (outlineNext === visuals.targetHighlight) { // ASCII: a box round its square (only the target)
      ctx.strokeStyle = outlineNext.color; ctx.lineWidth = outlineNext.width;
      ctx.strokeRect(camera.originX + dx * tile + 1, camera.originY + dy * tile + 1, tile * span - 2, tile * span - 2);
    }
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
  // outline: a faint edge round it (visuals.spriteOutline.items), fading as the square darkens.
  function drawFlat(spr, x, y, visible, outline = null) {
    if (!spr) return false;
    const px = camera.originX + x * tile;
    const py = camera.originY + y * tile;
    const light = visible ? Math.max(brightness(x, y), darkSightAt(x, y)) : 0;
    if (outline) {
      ctx.globalAlpha = (outline.alpha ?? 1) * (1 - sprites.memoryDarkness * (1 - light));
      sprites.drawOutline(ctx, spr, px, py, tile, tile, outline.color, outline.width, dpr);
      ctx.globalAlpha = 1;
    }
    sprites.drawShaded(ctx, spr, px, py, tile, tile, 1 - sprites.memoryDarkness * (1 - light), null, 0, dpr);
    return true;
  }
  const goldSprite = (g) => (spritesOn() && g.gold ? sprites.item(`gold-${g.look ?? 'pile'}`) : null);
  // An item's picture: gold by its pile, potions, wands, staffs, rings and amulets by their look (the
  // same all run, known or not, so a picture never tells you what it is: potion.crimson, wand.oak), the
  // rest by id. null: draw the glyph.
  // A book (books.js): its own cover of Eric's 16 (sprites.json bookCovers): pinned for some perks,
  // otherwise one from its id, the same every time.
  const bookSprite = (id) => {
    const covers = spriteData.bookCovers;
    if (!id.startsWith('book-') || !covers?.count) return null;
    const perk = id.slice(5);
    const n = covers.pins?.[perk] ?? (hashString(perk) % covers.count) + 1;
    return sprites.item(`book.c${String(n).padStart(2, '0')}`);
  };
  const itemSprite = (g) => {
    if (!spritesOn()) return null;
    if (g.gold) return goldSprite(g);
    // Arrows or bolts: a single one, a bundle or a quiver by how many (sprites.json ammoLooks).
    if (g.ammo) { const a = spriteData.ammoLooks?.[g.ammo]?.find((l) => (g.count ?? 1) >= l.from); return a ? sprites.item(a.look) : null; }
    if (!g.item) return null;
    const look = state.appearances?.get(g.item.id)?.sprite;
    // A torch or lantern left burning on the floor: its lit picture (small-torch.lit), if it has one.
    return (look && sprites.item(look)) || (g.lit && sprites.item(`${g.item.id}.lit`)) || sprites.item(g.item.id) || bookSprite(g.item.id);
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
      if ((state.visible.has(k) || state.memory.has(k)) && drawFlat(itemSprite(g), g.x, g.y, state.visible.has(k), !g.gold && k === hoverItem ? visuals.spriteOutline?.items : null)) continue;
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
    const thud = squish.body(c, state.run.turn); // it just fell: flat for a moment (squish.js)
    if (thud) ctx.scale(thud.sx, thud.sy);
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

  // Aiming (Eric 2026-12-31): what it covers as one shape (a light tint and a dashed edge in the effect's
  // colour), the way there as a dotted line from you to where it lands (straight for shots and zaps, a
  // low arc for throws, the same arc the throw flies: visuals fx.throw), and a pulsing target marker
  // (ring and crosshair) on the square it lands on.
  const ARCED = new Set(['throw', 'rock', 'torch-throw']);
  function drawAim() {
    if (!aimView) return;
    const a = visuals.aim;
    const at = ([x, y]) => [camera.originX + x * tile, camera.originY + y * tile];
    const tint = a.effects?.[aimView.effect] ?? a.effects?.default ?? a.affected;
    const cells = aimView.affected ?? [];
    if (cells.length) {
      const inSet = new Set(cells.map(([x, y]) => `${x},${y}`));
      for (const c of cells) {
        const [px, py] = at(c);
        ctx.fillStyle = aimView.danger && c[0] === state.player.x && c[1] === state.player.y ? a.danger : tint.fill;
        ctx.fillRect(px, py, tile, tile);
      }
      ctx.save();
      ctx.strokeStyle = tint.edge; ctx.lineWidth = Math.max(1.5, tile * 0.04); ctx.setLineDash([tile * 0.14, tile * 0.1]);
      ctx.beginPath();
      for (const [x, y] of cells) { // only the outside edges: one shape
        const [px, py] = at([x, y]);
        if (!inSet.has(`${x},${y - 1}`)) { ctx.moveTo(px, py); ctx.lineTo(px + tile, py); }
        if (!inSet.has(`${x},${y + 1}`)) { ctx.moveTo(px, py + tile); ctx.lineTo(px + tile, py + tile); }
        if (!inSet.has(`${x - 1},${y}`)) { ctx.moveTo(px, py); ctx.lineTo(px, py + tile); }
        if (!inSet.has(`${x + 1},${y}`)) { ctx.moveTo(px + tile, py); ctx.lineTo(px + tile, py + tile); }
      }
      ctx.stroke();
      ctx.restore();
    }
    const end = aimView.impact ?? aimView.target;
    if (end) {
      const [hx, hy] = displayPos('player', state.player.x, state.player.y);
      const x0 = camera.originX + (hx + 0.5) * tile; const y0 = camera.originY + (hy + 0.5) * tile;
      const x1 = camera.originX + (end[0] + 0.5) * tile; const y1 = camera.originY + (end[1] + 0.5) * tile;
      const squares = Math.max(Math.abs(end[0] - state.player.x), Math.abs(end[1] - state.player.y));
      const th = visuals.fx.throw;
      const lift = ARCED.has(aimView.mode) && th ? Math.min(th.maxArc, squares * th.arc) * tile : 0;
      const point = (k) => [x0 + (x1 - x0) * k, y0 + (y1 - y0) * k - Math.sin(k * Math.PI) * lift];
      // Roughly even spacing along the curve: measure it first.
      let length = 0; let prev = point(0);
      for (let i = 1; i <= 24; i++) { const q = point(i / 24); length += Math.hypot(q[0] - prev[0], q[1] - prev[1]); prev = q; }
      const gap = tile * (a.dotSpacing ?? 0.2);
      const skipStart = tile * 0.35; const skipEnd = tile * 0.42; // clear of the hero and the marker
      ctx.fillStyle = a.path;
      for (let d = skipStart; d < length - skipEnd; d += gap) {
        const [px, py] = point(d / Math.max(1, length));
        ctx.beginPath(); ctx.arc(px, py, tile * (a.dotSize ?? 0.045), 0, Math.PI * 2); ctx.fill();
      }
      // The target marker: a ring with four ticks, breathing gently.
      const pulse = 0.5 + 0.5 * Math.sin(now() / (a.pulseMs ?? 900) * Math.PI * 2);
      const r = tile * (0.3 + 0.04 * pulse);
      ctx.save();
      ctx.strokeStyle = a.impact; ctx.globalAlpha = 0.75 + 0.25 * pulse; ctx.lineWidth = Math.max(2, tile * 0.055);
      ctx.beginPath(); ctx.arc(x1, y1, r, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x1 + dx * r * 0.55, y1 + dy * r * 0.55); ctx.lineTo(x1 + dx * r * 1.35, y1 + dy * r * 1.35); }
      ctx.stroke();
      ctx.restore();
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

  // Scrying Orb (game.js state.sensed): a faint ring and dot where a creature you can't see is.
  function drawSensed(m) {
    const look = visuals.sensed;
    if (!look) return;
    const size = m.size ?? 1;
    const cx = camera.originX + (m.x + size / 2) * tile;
    const cy = camera.originY + (m.y + size / 2) * tile;
    ctx.save();
    ctx.globalAlpha = look.alpha;
    ctx.strokeStyle = look.color;
    ctx.fillStyle = look.color;
    ctx.lineWidth = Math.max(1, look.line * tile);
    ctx.beginPath();
    ctx.arc(cx, cy, look.ring * tile * size, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, look.dot * tile * size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawActors() {
    camera.picks.length = 0;
    drawItems();
    mapLayer.drawTrapMarks(); // known traps over bodies and items, outlined
    for (const g of state.groundLights) {
      if (!state.visible.has(key(g.x, g.y))) continue;
      if (spritesOn() && drawGroundLight(g)) continue;
      drawLit(visuals.groundLights[g.source], g.x, g.y);
    }
    drawMasses();
    // Back to front (by row), so a taller sprite in front overlaps the one behind it; the hero
    // is drawn in its row too, and so are the statues' stone figures.
    const row = (a) => (a ? a.y + (a.size ?? 1) - 1 : state.player.y); // a 2×2 creature stands on its bottom row
    // Waterfalls stand in their row too (last in it): you're behind one from the row above (Eric 2026-12-29).
    const falls = spritesOn() ? fxSquares.fallsInSight(isVisibleTile).map(([x, y]) => ({ fall: true, x, y })) : [];
    const order = [...state.monsters, ...statuesToDraw(), null, ...falls].sort((a, b) => row(a) - row(b));
    for (const m of order) {
      if (m === null) { drawPlayer(); continue; }
      if (m.fall) { fxSquares.drawFallAt(ctx, camera, tile, m.x, m.y, heldLight); continue; }
      if (m.statue) { drawStatue(m); continue; }
      if (m.disguised && m.disguisedAs === 'statue') { drawDisguisedStatue(m); continue; } // the Gargoyle Guardian
      if (state.sensed?.includes?.(m.id)) { drawSensed(m); continue; } // Scrying Orb: felt, not seen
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
        if (m.seenThrough) drawSeenThrough(m, dx, dy);
        continue;
      }
      // The Blob's cells: in Sprites mode each is its own slime; otherwise one soft mass (drawMasses).
      if (massDrawn(m.type)) continue;
      if (visuals.actors[m.type]?.overlay) { drawOverlay(visuals.actors[m.type], m.x, m.y, dx, dy); continue; }
      // Made undead (risen, or the Undead trait): their own .risen / .undead look, else greyed. Monsters
      // that are undead by nature (skeletons, zombies) are drawn as themselves.
      const madeUndead = !!(m.risen || m.promo?.traits?.includes('undead'));
      const spriteId = sprites.variantFor(sprites.lookFor(m.type, m.promo, madeUndead, m.mimicLook), m.id);
      if (size > 1) {
        if (!(spritesOn() && sprites.actor(spriteId))) { lastHead = null; drawBig(visuals.actors[m.type], m, dx, dy, size); drawAwareness(m, dx, dy); continue; }
        // A sprite over the whole footprint, lit by its brightest square.
        let lx = m.x; let ly = m.y;
        for (let oy = 0; oy < size; oy++) for (let ox = 0; ox < size; ox++) {
          if (brightness(m.x + ox, m.y + oy) > brightness(lx, ly)) { lx = m.x + ox; ly = m.y + oy; }
        }
        outlineNext = highlighted(m) ? visuals.targetHighlight : null; // only under the mouse (Eric)
        squishNext = squish.of(m.id, m);
        drawLit(visuals.actors[m.type], lx, ly, undefined, dx, dy, spriteId, visuals.actorTiers?.[m.tier], size, flipFor(spriteId, m.faceX));
        outlineNext = null;
        if (lastBox) camera.picks.push({ id: m.id, ...lastBox });
        drawAwareness(m, dx, dy);
        continue;
      }
      // The risen and the Undead are grey (a sprite too, unless it has a look of its own: goblin.risen, goblin.undead).
      const grey = madeUndead;
      const stoned = m.held > 0 && m.heldBy === 'stone' && spritesOn() && sprites.actor(spriteId); // the Basilisk's stare: like a statue
      // Frozen by frost magic (Eric 2026-12-24: cold and blue, not a ring): the stone recolour in ice blue (visuals.held.frost).
      const frosted = m.held > 0 && m.heldBy === 'frost' && spritesOn() && sprites.actor(spriteId);
      const look = stoned ? { ...visuals.actors[m.type], stone: visuals.terrain.statue?.stone ?? '#c9c5b8', stoneLift: visuals.terrain.statue?.stoneLift }
        : frosted ? { ...visuals.actors[m.type], stone: visuals.held.frost.tint, stoneLift: visuals.held.frost.lift }
        : grey ? { ...visuals.actors[m.type], color: visuals.risenColor, greyed: !/\.(risen|undead)$/.test(spriteId) } : visuals.actors[m.type];
      outlineNext = highlighted(m) ? visuals.targetHighlight : null; // only under the mouse (Eric)
      squishNext = stoned || m.held > 0 ? null : squish.of(m.id, m); // stone and held things keep still
      drawLit(look, m.x, m.y, undefined, dx, dy, spriteId, visuals.actorTiers?.[m.tier], 1, flipFor(spriteId, m.faceX));
      outlineNext = null;
      if (lastBox) camera.picks.push({ id: m.id, ...lastBox });
      if (m.held > 0 && !stoned && !frosted && isVisibleTile(m.x, m.y) && !fxTraps.covering(m.id)) held.draw(ctx, camera, tile, dpr, m.heldBy, dx, dy, heldLight);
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

  // Over its head: what your sneak hit would do if you struck it now (next to you, off guard), else a groggy
  // creature's mark, 'z' asleep, '!!!' for spottedTurns turns once it knows where you are, '?' while it checks
  // out a sound or a glimpse of light (not after you yet); else nothing (Eric 2026-12-23). Looks: visuals.awareness.
  // Knowing you: aware and its last idea of where you are isn't just the noise it heard (heardAt).
  const knowsSince = new Map(); // id -> the turn it came to know where you are
  const knowsYou = (m) => m.aware && !(m.heardAt && m.lastKnown && m.lastKnown[0] === m.heardAt[0] && m.lastKnown[1] === m.heardAt[1]);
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
    else {
      const turn = state.run?.turn ?? 0;
      const knows = knowsYou(m);
      if (!knows) knowsSince.delete(m.id);
      else if (!knowsSince.has(m.id)) knowsSince.set(m.id, turn);
      if (knows && turn - knowsSince.get(m.id) < (look.spottedTurns ?? 2)) mark(look.spotted.text, look.spotted.color, look.size);
      else if (!knows && (m.aware || m.alerted > 0)) mark(look.investigating.text, look.investigating.color, look.size);
    }
  }

  // A Mimic seen through by Detection: its chest keeps a warning mark, or your sneak hit's number when
  // you're next to it (visuals.awareness.mimic).
  function drawSeenThrough(m, dx, dy) {
    const look = visuals.awareness;
    const p = state.player;
    const sneak = Math.abs(p.x - m.x) <= 1 && Math.abs(p.y - m.y) <= 1 ? sneakOn(state, m) : 0;
    if (sneak) drawMark(look.sneak.text.replace('{damage}', sneak), dx, dy, look.sneak.color, look.size);
    else drawMark(look.mimic.text, dx, dy, look.mimic.color, look.size);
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
    // Turned to stone (the Basilisk): in Sprites mode the hero is drawn like the statues (Eric), not washed over.
    const statue = visuals.terrain.statue;
    const stoned = state.player.held > 0 && state.player.heldBy === 'stone' && spritesOn() && sprites.actor(heroId);
    const look = stoned ? { ...visuals.actors.player, stone: statue?.stone ?? '#c9c5b8', stoneLift: statue?.stoneLift } : visuals.actors.player;
    squishNext = stoned ? null : squish.of('player', 'player');
    drawLit(look, state.player.x, state.player.y, 1, px, py, heroId, null, 1, flipFor(heroId, state.player.faceX));
    if (state.player.held > 0 && !stoned && !fxTraps.covering('player')) held.draw(ctx, camera, tile, dpr, state.player.heldBy, px, py, heldLight); // a net still falling: not yet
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

  const heldLight = (x, y) => Math.max(brightness(x, y), darkSightAt(x, y));
  const isVisibleTile = (x, y) => !!state.visible?.has(`${x},${y}`);

  function draw() {
    ctx.fillStyle = visuals.background;
    ctx.fillRect(0, 0, camera.cssWidth, camera.cssHeight);
    if (!state) return;
    updateCamera();
    ctx.font = mainFont;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    mapLayer.drawMapLayer();
    if (spritesOn()) fxFire.drawFlames(ctx, camera, tile, isVisibleTile, fireAlpha);
    if (spritesOn()) fxSquares.drawSparks(ctx, camera, tile, isVisibleTile);
    if (spritesOn()) fxSquares.drawFalls(ctx, camera, tile, isVisibleTile, heldLight); // the ripples on the pool; the falling water stands with the creatures (drawActors)
    fxSquares.drawTrails(ctx, camera, tile, isVisibleTile, state.trails, visuals.slimeTrail);
    fxSquares.drawTrails(ctx, camera, tile, isVisibleTile, state.acid, visuals.acidPool); // acid pools (game/acid.js): the same blobs, acid yellow
    drawPreview();
    drawTargeting();
    drawAim();
    drawInspect();
    if (!spritesOn()) drawTreasureGlow(ctx, camera, tile, state, visuals.treasureGlow); // ASCII: a box; sprites: an edge round the picture (map-layer.js)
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
    drawRisingMotes();
    rings.draw(ctx, camera, tile);
    drawImpacts();
    levelUpFx.draw(ctx, camera, tile, () => displayPos('player', state.player.x, state.player.y), fontAt);
    drawPopups();
  }

  EventBus.on('state:changed', (s) => {
    if (perf && perf.turnStart) { perf.turnMs = performance.now() - perf.turnStart; perf.turnStart = 0; }
    state = s;
    invalidateMap();
    trackAnimations();
    if (!frame) loop();
  });
  EventBus.on('preview:changed', (p) => { preview = p; draw(); });
  EventBus.on('targeting:changed', (t) => { targeting = t?.aim ? null : t; draw(); });
  EventBus.on('aim:changed', (a) => { aimView = a; draw(); if (!frame) loop(); });
  EventBus.on('inspect:show', ({ x, y }) => { inspected = [x, y]; draw(); });
  EventBus.on('inspect:hide', () => { inspected = null; draw(); });
  EventBus.on('fx:shot', (e) => { if (state) fxMissiles.shot(e, [state.player.x, state.player.y]); if (!frame) loop(); });
  EventBus.on('fx:area', (e) => { fxMissiles.area(e); if (!frame) loop(); });
  EventBus.on('fx:trap', (e) => {
    if (e.victim) trapHits.set(e.victim, { dir: e.dir, start: now() });
    fxTraps.trap(e);
    if (!frame) loop();
  });
  EventBus.on('fx:levelUp', (e) => { levelUpFx.add(e); if (!frame) loop(); });
  // The creature a click would pick (input.js): outlined while the mouse is on it, or briefly after a tap.
  EventBus.on('target:hover', (id) => { if (id === hoverId) return; hoverId = id; draw(); });
  // The item under the mouse (input.js): its outline (visuals.spriteOutline.items); items have none otherwise.
  EventBus.on('item:hover', (k) => { if (k === hoverItem) return; hoverItem = k; draw(); });
  EventBus.on('target:flash', (id) => {
    flash = { id, until: performance.now() + visuals.targetHighlight.flashMs };
    draw();
    setTimeout(() => draw(), visuals.targetHighlight.flashMs + 20);
  });
  EventBus.on('fx:search', (e) => { rings.add(e.x, e.y, e.reach ?? 1); if (!frame) loop(); });
  EventBus.on('fx:step', (e) => { if (rings.step(e.x, e.y, e.noise)) { if (!frame) loop(); } });
  EventBus.on('fx:cast', (e) => {
    if (!spritesOn() && /^(hit|break)(:|$)/.test(e.id)) impacts.push({ x: e.x, y: e.y, start: now() }); // Sprites mode has its chips and spark
    fxTraps.cast(e);
    if (!frame) loop();
  });
  EventBus.on('fx:teleport', ({ id }) => { motion.delete(id); waitingMoves.delete(id); }); // a teleport: drawn at once where it landed
  EventBus.on('fx:channel', (e) => { fxAuras.channel(e); if (!frame) loop(); });
  EventBus.on('fx:heard', ({ steps }) => { heard.add(steps); if (!frame) loop(); });
  EventBus.on('fx:bump', ({ id, dx, dy }) => {
    const len = Math.hypot(dx, dy) || 1;
    bumps.set(id, { dx: dx / len, dy: dy / len, start: now() });
    if (!frame) loop();
  });
  const applyDisplay = (s) => {
    useSprites = s?.display === 'sprites' && sprites.available;
    sprites.setClear(s?.clearLook !== false); // 'B': the readability look on or off (docs/readability-plan.md)
    if (useSprites) sprites.load();
  };
  applyDisplay(getSettings());
  setPace({ speed: getSettings()?.speed || 1 });
  EventBus.on('settings:changed', (s) => { applyDisplay(s); if ((s?.speed || 1) !== pace.speed) setPace({ speed: s?.speed || 1 }); invalidateMap(); draw(); if (!frame && animating()) loop(); }); // idle motion turned back on
  new ResizeObserver(resize).observe(canvas);
  resize();

  return { draw };
}
