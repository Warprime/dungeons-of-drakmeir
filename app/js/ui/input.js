// Touch/mouse + keyboard input. Turns player intent into 'command' events.
// Tap a tile: preview path. Tap it again: travel. Tap adjacent enemy: attack. Tap yourself: wait.
// Travel stops on 'travel:interrupt' (monster seen, damage taken, blocked).
// Long-press (touch) or hover (mouse) inspects a tile. 'torch:start' enters torch targeting.
// While the last turn is still playing ('playback:busy', ui/sequencer.js) a command waits and is sent
// once it has played: you always see what the monsters did. Only the latest one waits.

import { EventBus } from '../core/event-bus.js?v=0.20.31';
import { key, chebyshev, DIRS_8, getCell } from '../game/grid.js?v=0.20.31';
import { findPath } from '../game/pathing.js?v=0.20.31';
import { playerCanEnter, isDangerous } from '../game/movement.js?v=0.20.31';
import { isKnownTrap } from '../game/traps.js?v=0.20.31';
import { canReach } from '../game/combat-traits.js?v=0.20.31';
import { monsterAt, nearestTile, tilesOf } from '../game/creatures.js?v=0.20.31';
import { getSettings, setSetting } from '../core/settings.js?v=0.20.31';

const KEYS = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
  // WASD, with QEZX for the diagonals (Eric 2026-12-28: players walk with WASD; Search moved to Space).
  w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0],
  q: [-1, -1], e: [1, -1], z: [-1, 1], x: [1, 1],
};

import { format } from '../util/format.js?v=0.20.31';

export function createInput(canvas, visuals, catalog = null, logText = {}) {
  let state = null;
  let camera = null;
  let preview = null;
  let travelTimer = null;
  let mode = 'normal'; // 'normal' | 'torch' | 'aim'
  let aim = null; // { mode: 'throw'|'zap'|'shoot', uid, target, preview }
  let torchTarget = null;
  let torchRegion = null;

  const maxTravel = () => visuals.travelMaxSteps ?? Infinity;
  const setPreview = (path) => { preview = path; EventBus.emit('preview:changed', path); };

  let playing = false; // the last turn is still playing back
  let waiting = null; // the command that waits for it
  function send(cmd) {
    if (playing) { waiting = cmd; return; }
    EventBus.emit('command', cmd);
  }
  EventBus.on('playback:busy', (busy) => {
    playing = busy;
    // Sent on its own, never from inside the turn that just finished playing.
    if (!busy && waiting) setTimeout(() => { const c = waiting; waiting = null; if (c && !playing) send(c); else if (c) waiting = c; }, 0);
  });
  const speed = () => getSettings()?.speed || 1;

  function stopTravel() {
    if (travelTimer) clearTimeout(travelTimer);
    travelTimer = null;
    travelTarget = null;
    if (preview) setPreview(null); // a turn can stop travel many times (a mass of monsters in view): redraw once
  }

  function visibleMonsterAt(x, y) {
    const m = monsterAt(state, x, y);
    return !!m && !m.disguised && !m.hidden && state.visible.has(key(x, y));
  }
  // A creature you can see any square of (a 2×2 one fills four).
  const seenAnywhere = (m) => tilesOf(m).some(([a, b]) => visibleMonsterAt(a, b));
  // The square a click on a creature means: its square nearest you (a 2×2 creature's top-left can be
  // two steps away while you stand beside its lower squares: that was a walk round it, not an attack).
  const aimSquare = (m) => nearestTile(m, state.player.x, state.player.y);

  function knownPassable(x, y) {
    return state.memory.has(key(x, y)) && playerCanEnter(state, x, y);
  }
  // A square you've never seen: travel assumes you can walk it (Eric: a tap into the dark walks
  // there), and finds out on the way (travelNext re-plans when it turns out to be a wall).
  function unexplored(x, y) {
    return x >= 0 && y >= 0 && x < state.grid.width && y < state.grid.height && !state.memory.has(key(x, y));
  }
  let travelTarget = null;
  let travelInto = false; // the walk ends by stepping into its target: hitting a crate or egg sac, opening a chest or door

  // The route to (tx, ty) over known ground and unexplored squares; [] if there is none.
  function planPath(tx, ty, into = travelInto) {
    const { x, y } = state.player;
    const isTarget = (px, py) => px === tx && py === ty;
    if (into) { // walk up to it: the target square itself only has to be there, not walkable
      const okInto = (px, py) => isTarget(px, py) || (knownPassable(px, py) && !visibleMonsterAt(px, py) && !isKnownTrap(state, px, py) && getCell(state.grid, px, py) !== 'chest');
      const p = findPath(x, y, tx, ty, (px, py) => (unexplored(px, py) || okInto(px, py)) && (isTarget(px, py) || !isDangerous(state, px, py)));
      return p.length ? p : findPath(x, y, tx, ty, (px, py) => unexplored(px, py) || okInto(px, py));
    }
    // Travel never walks over a known trap (only onto one you tapped, which disarms or warns).
    const ok = (px, py) => unexplored(px, py) || (knownPassable(px, py) && (isTarget(px, py) || (!visibleMonsterAt(px, py) && !isKnownTrap(state, px, py) && getCell(state.grid, px, py) !== 'chest')));
    // Route around fire when possible.
    const path = findPath(x, y, tx, ty, (px, py) => ok(px, py) && !isDangerous(state, px, py));
    return path.length ? path : findPath(x, y, tx, ty, ok);
  }

  // ---- aiming: throw a potion, zap a wand, shoot a ranged weapon ----
  function emitAim() {
    EventBus.emit('aim:changed', aim ? { mode: aim.mode, uid: aim.uid, target: aim.target, ...(aim.preview ?? {}) } : null);
    EventBus.emit('targeting:changed', aim ? { aim: true, valid: [] } : null);
  }

  // The wand or staff in your hands with a charge left (the main hand's first), or null.
  function heldWand() {
    const eq = state?.player?.equip ?? {};
    return [eq.rightHand, eq.leftHand].find((i) => i && catalog?.get(i.id)?.kind === 'wand' && (catalog.get(i.id).def.endless || i.charges > 0)) ?? null;
  }

  function startAim(aimMode, uid, target = null) {
    if (!state || state.dead) return;
    stopTravel();
    endTorch();
    mode = 'aim';
    aim = { mode: aimMode, uid, target: null, preview: null };
    EventBus.emit('overlay:opened');
    if (target) selectAimTarget(target[0], target[1]);
    else emitAim();
  }

  function endAim() {
    if (mode !== 'aim') return;
    mode = 'normal';
    aim = null;
    emitAim();
    EventBus.emit('overlay:closed');
  }

  function selectAimTarget(tx, ty) {
    aim.target = [tx, ty];
    aim.preview = null;
    EventBus.emit('aim:preview', { mode: aim.mode, uid: aim.uid, x: tx, y: ty });
    emitAim();
  }

  function aimTap(tx, ty) {
    if (tx === state.player.x && ty === state.player.y) { endAim(); return; }
    if (aim.target && aim.target[0] === tx && aim.target[1] === ty) {
      const { mode: m, uid } = aim;
      endAim();
      send({ t: m, uid, x: tx, y: ty });
      return;
    }
    selectAimTarget(tx, ty);
  }

  // ---- torch targeting ----
  function torchTiles() {
    const { x, y } = state.player;
    return DIRS_8.map(([dx, dy]) => [x + dx, y + dy]);
  }

  function emitTargeting() {
    EventBus.emit('targeting:changed', mode === 'torch'
      ? { valid: torchTiles(), target: torchTarget, region: torchRegion }
      : null);
  }

  function endTorch() {
    if (mode === 'normal') return;
    mode = 'normal';
    torchTarget = null;
    torchRegion = null;
    emitTargeting();
    EventBus.emit('targeting:ended');
    EventBus.emit('overlay:closed');
  }

  function torchTap(tx, ty) {
    const valid = torchTiles().some(([x, y]) => x === tx && y === ty);
    if (!valid) { endTorch(); return; }
    if (torchTarget && torchTarget[0] === tx && torchTarget[1] === ty) {
      endTorch();
      send({ t: 'ignite', x: tx, y: ty });
      return;
    }
    torchTarget = [tx, ty];
    torchRegion = null;
    EventBus.emit('torch:preview', { x: tx, y: ty });
    emitTargeting();
  }

  const x0 = () => state.player.x;
  const y0 = () => state.player.y;

  function step(dx, dy) { send({ t: 'move', dx, dy }); }

  function travelNext() {
    if (!preview || !preview.length || !state || state.dead) { stopTravel(); return; }
    if (playing) { travelTimer = setTimeout(travelNext, 20); return; } // the last step's turn is still playing
    // The dark ahead turned out to be rock: find another way, or stop.
    const blocked = ([px, py]) => state.memory.has(key(px, py)) && !playerCanEnter(state, px, py) && !(travelInto && px === travelTarget?.[0] && py === travelTarget?.[1]);
    if (preview.some(blocked) && travelTarget) {
      const again = planPath(...travelTarget);
      if (!again.length || again.length > maxTravel()) { stopTravel(); return; }
      setPreview(again);
    }
    const [nx, ny] = preview[0];
    const { x, y } = state.player;
    if (chebyshev(x, y, nx, ny) !== 1) { stopTravel(); return; }
    step(nx - x, ny - y);
    if (!preview) return; // interrupted during the step
    if (state.player.x === nx && state.player.y === ny) {
      setPreview(preview.slice(1));
      travelTimer = setTimeout(travelNext, visuals.travelStepMs / speed());
    } else {
      stopTravel(); // attacked or blocked
    }
  }

  function tileFromEvent(event) {
    const rect = canvas.getBoundingClientRect();
    const cx = event.clientX - rect.left;
    const cy = event.clientY - rect.top;
    return [Math.floor((cx - camera.originX) / camera.tile), Math.floor((cy - camera.originY) / camera.tile)];
  }

  // The creature a click at this point means (Eric 2026-12-18): the one on the square, else the one
  // whose picture is under the pointer (Sprites mode: creatures stand up into the row above, a bat
  // flies higher still; the renderer lists where it drew each in camera.picks). Never your own square.
  function targetFromEvent(event) {
    const [tx, ty] = tileFromEvent(event);
    if (state.player.x === tx && state.player.y === ty) return null;
    if (visibleMonsterAt(tx, ty)) return monsterAt(state, tx, ty);
    const rect = canvas.getBoundingClientRect();
    const cx = event.clientX - rect.left;
    const cy = event.clientY - rect.top;
    const picks = camera.picks ?? [];
    for (let i = picks.length - 1; i >= 0; i--) { // the front-most picture first (drawn last)
      const p = picks[i];
      if (cx < p.left || cx > p.right || cy < p.top || cy > p.bottom) continue;
      const m = state.monsters.find((o) => o.id === p.id);
      if (m && m.hp > 0 && seenAnywhere(m)) return m;
    }
    return null;
  }

  // The square a click means: the picked creature's, else the one under the pointer.
  function clickedTile(event) {
    const m = targetFromEvent(event);
    return m ? aimSquare(m) : tileFromEvent(event);
  }

  // On touch, a tap that only selects (preview or nothing) also shows what's on that tile.
  function showTapInfo(event, tx, ty) {
    if (event.pointerType === 'mouse') return;
    const rect = canvas.getBoundingClientRect();
    EventBus.emit('inspect:show', { x: tx, y: ty, left: event.clientX - rect.left, top: event.clientY - rect.top });
  }

  function onTap(event) {
    if (!state || !camera || state.dead) return;
    const picked = mode === 'torch' ? null : targetFromEvent(event);
    const [tx, ty] = picked ? aimSquare(picked) : tileFromEvent(event);
    const { x, y } = state.player;
    if (event.pointerType !== 'mouse') EventBus.emit('inspect:hide');
    if (picked && event.pointerType !== 'mouse') EventBus.emit('target:flash', picked.id); // show what the tap hit
    if (mode === 'torch') { torchTap(tx, ty); showTapInfo(event, tx, ty); return; }
    if (mode === 'aim') { aimTap(tx, ty); showTapInfo(event, tx, ty); return; }

    if (travelTimer) { stopTravel(); return; }
    if (tx === x && ty === y) {
      setPreview(null);
      const itemsHere = state.items.some((i) => i.x === x && i.y === y);
      send({ t: itemsHere ? 'pickup' : 'wait' });
      return;
    }
    const found = monsterAt(state, tx, ty);
    const monster = found && !found.disguised && !found.hidden && seenAnywhere(found) ? found : null;
    // With a ranged weapon, tapping a distant visible enemy aims at it; tap again to fire.
    if (monster && state.player.stats.ranged && chebyshev(x, y, tx, ty) > 1) {
      setPreview(null);
      startAim('shoot', null, [tx, ty]);
      return;
    }
    // A wand or staff in hand (Eric 2026-12-26): tapping a distant visible enemy aims a zap; tap again to zap.
    const wand = monster && chebyshev(x, y, tx, ty) > 1 ? heldWand() : null;
    if (wand) {
      setPreview(null);
      startAim('zap', wand.uid, [tx, ty]);
      return;
    }
    if (monster && canReach(state, monster)) {
      setPreview(null);
      send({ t: 'attack', x: tx, y: ty });
      return;
    }
    const cell = state.grid.cells[ty * state.grid.width + tx];
    if (chebyshev(x, y, tx, ty) === 1 && state.terrain[cell]?.hp && state.memory.has(key(tx, ty))) {
      setPreview(null);
      step(tx - x, ty - y); // chop / smash breakable terrain
      return;
    }
    if (chebyshev(x, y, tx, ty) === 1 && state.chests?.some((c) => c.x === tx && c.y === ty) && state.memory.has(key(tx, ty))) {
      setPreview(null);
      step(tx - x, ty - y); // a chest beside you: open it (a locked one says what it needs)
      return;
    }
    // A door beside you (a found secret door, a closed door in the Keep): one tap opens it, like a chest.
    const isDoor = state.terrain[cell]?.opensTo || state.secretDoors?.some((d) => d.found && !d.opened && d.x === tx && d.y === ty);
    if (chebyshev(x, y, tx, ty) === 1 && isDoor && state.memory.has(key(tx, ty))) {
      setPreview(null);
      step(tx - x, ty - y);
      return;
    }
    // A known trap beside you: a tap is a step, like the keys (the first warns, the next steps on or
    // disarms). As a route it took four taps to jump down a sinkhole; a player thought it was broken.
    if (chebyshev(x, y, tx, ty) === 1 && isKnownTrap(state, tx, ty) && state.memory.has(key(tx, ty))) {
      setPreview(null);
      step(tx - x, ty - y);
      return;
    }
    if (chebyshev(x, y, tx, ty) === 1 && (monster || visibleMonsterAt(tx, ty))) {
      setPreview(null);
      step(tx - x, ty - y);
      return;
    }

    const last = preview && preview[preview.length - 1];
    if (last && last[0] === tx && last[1] === ty) {
      travelTimer = setTimeout(travelNext, 0);
      return;
    }
    showTapInfo(event, tx, ty);
    // Something to break, open or search a few squares off (a crate, a mine cart, an egg sac or cocoon,
    // a chest, a door): walk up to it and step into it, as a tap beside it does (Eric 2026-12-29).
    travelInto = state.memory.has(key(tx, ty)) && !knownPassable(tx, ty) && (!!state.terrain[cell]?.hp || !!isDoor || state.chests?.some((c) => c.x === tx && c.y === ty));
    if (!travelInto && !knownPassable(tx, ty) && !unexplored(tx, ty)) { setPreview(null); return; }
    travelTarget = [tx, ty];
    const path = planPath(tx, ty);
    // A long way round (a tap on the far side of a wall) isn't a walk you meant: no route (visuals travelMaxSteps).
    setPreview(path.length && path.length <= maxTravel() ? path : null);
  }

  let packOpen = false; // I closes the Pack when it's open (else it opens the Pack's quick menu)
  EventBus.on('pack:shown', (open) => { packOpen = open; });
  let modal = false; // title or menu open over the map: keys belong to it
  EventBus.on('modal:changed', (open) => { modal = open; if (open) { stopTravel(); waiting = null; } });

  let mapOpen = false; // the floor map (ui/map-screen.js): Tab opens and closes it
  EventBus.on('map:shown', (open) => { mapOpen = open; });

  function onKey(event) {
    if (event.key === 'F8') { event.preventDefault(); EventBus.emit('perf:toggle'); return; } // speed readout (renderer.js)
    // Keys (Eric 2026-12-23): M the map, Tab or Escape the menu.
    if ((event.key === 'm' || event.key === 'M') && (mapOpen || (!modal && state && !state.dead && !state.won))) {
      stopTravel(); EventBus.emit('map:toggle'); return;
    }
    if (event.key === 'Tab') {
      event.preventDefault(); // not the browser's move-focus
      if (modal) EventBus.emit('ui:back'); // closes the menu (or whatever is open over the map)
      else if (mapOpen) EventBus.emit('map:toggle');
      else if (state && !state.dead) { stopTravel(); EventBus.emit('menu:toggle'); }
      return;
    }
    if (modal) {
      if (event.key === 'Escape') EventBus.emit('ui:back');
      return;
    }
    if (!state || state.dead) return;
    if (event.key === 'Escape' && mapOpen) { EventBus.emit('map:toggle'); return; }
    if (event.key === 'Escape' && mode === 'normal' && !packOpen) { stopTravel(); EventBus.emit('menu:toggle'); return; }
    const dir = KEYS[event.key] ?? KEYS[event.key.toLowerCase()];
    if (event.key === 'Escape' && mode === 'aim') { endAim(); return; }
    // Walking, searching, picking up or going down while aiming gives up the aim first (Eric 2027-01-01):
    // an aim left on after R or F (beside E and D) made a later click to walk pick a target instead,
    // often one left far behind.
    if (mode === 'aim' && (dir || [' ', '.', 'g', '>'].includes(event.key))) endAim();
    if (event.key === 'Escape' && mode === 'normal') { EventBus.emit('ui:back'); return; } // closes the Pack
    if (dir && mode === 'torch') { torchTap(state.player.x + dir[0], state.player.y + dir[1]); event.preventDefault(); return; }
    if (dir) { stopTravel(); step(dir[0], dir[1]); event.preventDefault(); return; }
    if (event.key === ' ' || event.key === '.') { // Search (Space; '.' as in other roguelikes)
      stopTravel(); send({ t: 'wait' }); event.preventDefault(); }
    if (event.key === 'Enter' && mode === 'aim') { if (aim.target) aimTap(aim.target[0], aim.target[1]); return; } // confirm the throw or shot
    if (event.key === '>' || event.key === 'Enter') { stopTravel(); send({ t: 'descend' }); }
    if (event.key === 'g') { stopTravel(); send({ t: 'pickup' }); }
    if (event.key === 'o' || event.key === 'O') { stopTravel(); EventBus.emit('hotkey', 'closeDoor'); return; } // Close door (the Keep)
    if (event.key === 'r' || event.key === 'R') { stopTravel(); startAim('rock', null); return; }
    if (event.key === 'i' || event.key === 'I') { stopTravel(); if (packOpen) EventBus.emit('ui:back'); else EventBus.emit('hotkey', 'pack'); return; }
    if (event.key === 'v') setSetting('display', getSettings().display === 'sprites' ? 'ascii' : 'sprites');
    if (event.key === 'b') setSetting('clearLook', getSettings().clearLook === false); // readability look on/off, for comparing
    if (event.key === 'h') setSetting('shadows', getSettings().shadows === false); // wall shadows on/off, for comparing
    if (event.key === 'f' && !state.player.stats.ranged) { stopTravel(); EventBus.emit('hotkey', 'ranged'); return; } // the Ranged menu (wands)
    if (event.key === 'f' && state.player.stats.ranged) {
      // Aim at the nearest visible enemy (or, with none in sight, at any square: shoot into the dark).
      const seen = state.monsters.filter((m) => m.hp > 0 && seenAnywhere(m)).map(aimSquare)
        .sort((a, b) => chebyshev(x0(), y0(), a[0], a[1]) - chebyshev(x0(), y0(), b[0], b[1]));
      if (mode === 'aim' && aim.target) aimTap(aim.target[0], aim.target[1]);
      else if (mode === 'aim') endAim();
      else startAim('shoot', null, seen.length ? seen[0] : null); // none in sight: pick any square
    }
    // T works like the Torch button (its quick menu, or Cancel while choosing a tile).
    if (event.key === 't' || event.key === 'T') { stopTravel(); EventBus.emit('hotkey', 'torch'); return; }
    if (event.key === 'Escape' && mode === 'torch') EventBus.emit('torch:start');
  }

  // Tap on release; a long press inspects instead of tapping.
  let press = null;
  canvas.addEventListener('pointerdown', (event) => {
    window.focus();
    const timer = setTimeout(() => {
      if (!press) return;
      press.inspected = true;
      inspect(event);
    }, visuals.inspect.longPressMs);
    press = { x: event.clientX, y: event.clientY, timer, inspected: false };
  });
  // The mouse resting on the map: hover() runs again after every turn and whenever the map scrolls under it,
  // so the outline and the info panel show what is there now (a monster hurt or moved, the camera followed you).
  let resting = null; // { clientX, clientY, tile }
  function rehover() {
    if (!resting || press || !state || !camera) return;
    hover(resting);
  }
  EventBus.on('turn:end', rehover);
  canvas.addEventListener('pointermove', (event) => {
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) {
      clearTimeout(press.timer);
    }
    if (event.pointerType === 'mouse' && !press) hover(event);
  });
  function hover(event) {
    resting = { clientX: event.clientX, clientY: event.clientY, pointerType: 'mouse', tile: null };
    { // hover on desktop: outline what a click would hit
      const m = state && camera && mode !== 'torch' ? targetFromEvent(event) : null;
      EventBus.emit('target:hover', m?.id ?? null);
      // No creature: an item on the square under the mouse gets its outline (Eric: items only on hover).
      const [ix, iy] = !m && state && camera ? tileFromEvent(event) : [null, null];
      const item = ix !== null && state.memory.has(`${ix},${iy}`) && state.items.some((g) => g.x === ix && g.y === iy && !g.gold);
      EventBus.emit('item:hover', item ? `${ix},${iy}` : null);
      canvas.style.cursor = m ? 'pointer' : '';
      if (state && camera) resting.tile = tileFromEvent(event).join(',');
      inspect(event);
    }
  }
  canvas.addEventListener('pointerup', (event) => {
    if (!press) return;
    clearTimeout(press.timer);
    const wasInspect = press.inspected;
    press = null;
    if (wasInspect) { EventBus.emit('inspect:hide'); return; }
    onTap(event);
  });
  // Touch fires pointerleave after every tap, so only the mouse leaving hides the panel.
  canvas.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'mouse') { resting = null; EventBus.emit('inspect:hide'); EventBus.emit('target:hover', null); EventBus.emit('item:hover', null); canvas.style.cursor = ''; }
  });

  function inspect(event) {
    if (!state || !camera) return;
    const [x, y] = clickedTile(event);
    const rect = canvas.getBoundingClientRect();
    EventBus.emit('inspect:show', { x, y, left: event.clientX - rect.left, top: event.clientY - rect.top });
  }

  window.addEventListener('keydown', onKey);
  EventBus.on('torch:start', () => {
    if (!state || state.dead) return;
    if (mode === 'aim') { endAim(); return; } // the Torch button doubles as Cancel
    if (mode === 'torch') { endTorch(); return; }
    stopTravel();
    mode = 'torch';
    emitTargeting();
    EventBus.emit('overlay:opened');
  });
  EventBus.on('aim:start', ({ mode: m, uid }) => startAim(m, uid));
  EventBus.on('aim:confirm', () => { if (mode === 'aim' && aim.target) aimTap(aim.target[0], aim.target[1]); }); // the Throw / Fire / Zap button
  EventBus.on('aim:previewResult', (result) => {
    if (mode !== 'aim' || !aim.target || result.x !== aim.target[0] || result.y !== aim.target[1]) return;
    aim.preview = result;
    emitAim();
  });
  EventBus.on('ui:back', endAim);
  EventBus.on('torch:previewResult', ({ target, region }) => {
    if (mode !== 'torch' || !torchTarget || target[0] !== torchTarget[0] || target[1] !== torchTarget[1]) return;
    torchRegion = region;
    emitTargeting();
  });
  EventBus.on('state:changed', (s) => { state = s; });
  EventBus.on('camera:changed', (c) => {
    camera = c;
    if (resting && state && tileFromEvent(resting).join(',') !== resting.tile) rehover(); // the map scrolled under the mouse
  });
  // A walk cut short says why, when nothing else did (Eric 2026-12-29: stopping after one step with no
  // reason felt like a bug). Hurt, a trap or door spotted, gas: those write their own line.
  const STOP_LINES = { seen: 'travelStopSeen', near: 'travelStopNear', unseen: 'travelStopUnseen' };
  EventBus.on('travel:interrupt', (reason) => {
    const p = state?.player;
    const cut = travelTimer !== null && travelTarget && p && !(p.x === travelTarget[0] && p.y === travelTarget[1]);
    stopTravel();
    const line = cut && logText[STOP_LINES[reason?.why]];
    if (line) EventBus.emit('log', format(line, { monster: reason.monster ?? '' }));
  });
  EventBus.on('run:restart', () => { stopTravel(); endTorch(); endAim(); waiting = null; });
  EventBus.on('ui:back', endTorch);
}
