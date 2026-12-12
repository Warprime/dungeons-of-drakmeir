// Touch/mouse + keyboard input. Turns player intent into 'command' events.
// Tap a tile: preview path. Tap it again: travel. Tap adjacent enemy: attack. Tap yourself: wait.
// Travel stops on 'travel:interrupt' (monster seen, damage taken, blocked).

import { EventBus } from '../core/event-bus.js';
import { getCell, key, chebyshev } from '../game/grid.js';
import { findPath } from '../game/pathing.js';

const KEYS = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
  w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0],
  q: [-1, -1], e: [1, -1], z: [-1, 1], c: [1, 1],
};

export function createInput(canvas, visuals) {
  let state = null;
  let camera = null;
  let preview = null;
  let travelTimer = null;

  const setPreview = (path) => { preview = path; EventBus.emit('preview:changed', path); };

  function stopTravel() {
    if (travelTimer) clearTimeout(travelTimer);
    travelTimer = null;
    setPreview(null);
  }

  function visibleMonsterAt(x, y) {
    return state.monsters.some((m) => m.x === x && m.y === y && state.visible.has(key(m.x, m.y)));
  }

  function knownPassable(x, y) {
    if (!state.memory.has(key(x, y))) return false;
    const cell = getCell(state.grid, x, y);
    return cell !== null && !state.terrain[cell].blocksMove;
  }

  function step(dx, dy) { EventBus.emit('command', { t: 'move', dx, dy }); }

  function travelNext() {
    if (!preview || !preview.length || !state || state.dead) { stopTravel(); return; }
    const [nx, ny] = preview[0];
    const { x, y } = state.player;
    if (chebyshev(x, y, nx, ny) !== 1) { stopTravel(); return; }
    step(nx - x, ny - y);
    if (!preview) return; // interrupted during the step
    if (state.player.x === nx && state.player.y === ny) {
      setPreview(preview.slice(1));
      travelTimer = setTimeout(travelNext, visuals.travelStepMs);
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

  function onTap(event) {
    if (!state || !camera || state.dead) return;
    const [tx, ty] = tileFromEvent(event);
    const { x, y } = state.player;

    if (travelTimer) { stopTravel(); return; }
    if (tx === x && ty === y) { setPreview(null); EventBus.emit('command', { t: 'wait' }); return; }
    if (chebyshev(x, y, tx, ty) === 1 && visibleMonsterAt(tx, ty)) {
      setPreview(null);
      step(tx - x, ty - y);
      return;
    }

    const last = preview && preview[preview.length - 1];
    if (last && last[0] === tx && last[1] === ty) {
      travelTimer = setTimeout(travelNext, 0);
      return;
    }
    if (!knownPassable(tx, ty)) { setPreview(null); return; }
    const isTarget = (px, py) => px === tx && py === ty;
    const path = findPath(x, y, tx, ty, (px, py) => knownPassable(px, py) && (isTarget(px, py) || !visibleMonsterAt(px, py)));
    setPreview(path.length ? path : null);
  }

  function onKey(event) {
    if (!state || state.dead) return;
    const dir = KEYS[event.key] ?? KEYS[event.key.toLowerCase()];
    if (dir) { stopTravel(); step(dir[0], dir[1]); event.preventDefault(); return; }
    if (event.key === ' ' || event.key === '.') { stopTravel(); EventBus.emit('command', { t: 'wait' }); event.preventDefault(); }
    if (event.key === '>' || event.key === 'Enter') { stopTravel(); EventBus.emit('command', { t: 'descend' }); }
  }

  canvas.addEventListener('pointerdown', (event) => { window.focus(); onTap(event); });
  window.addEventListener('keydown', onKey);
  EventBus.on('state:changed', (s) => { state = s; });
  EventBus.on('camera:changed', (c) => { camera = c; });
  EventBus.on('travel:interrupt', stopTravel);
  EventBus.on('run:restart', stopTravel);
}
