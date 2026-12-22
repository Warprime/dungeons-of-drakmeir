// Floor map (Eric 2026-12-18): the whole floor at once, over the game, opened from the Map button in
// the top bar or the Tab key. Only squares you have seen: rock, floor, water, deep water, secret
// doorways, the stairs, and you. Look only: tapping it does nothing. Opening it is free (no command,
// so replays don't see it). Colours and which terrain draws as what: visuals.json "mapView".
// Listens: 'map:toggle', 'ui:back', 'state:changed', 'run:starting', 'player:died', 'player:won'.
// Emits: 'map:shown', 'overlay:opened/closed', 'modal:changed'.

import { EventBus } from '../core/event-bus.js?v=0.19.84';
import { format } from '../util/format.js?v=0.19.84';
import { getCell, key } from '../game/grid.js?v=0.19.84';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createMapScreen(container, data) {
  const t = data.text.map;
  const v = data.visuals.mapView;
  const panel = el('div', 'floor-map hidden');
  const header = el('div', 'floor-map-header');
  const title = el('h3');
  const closeBtn = el('button', null, t.close);
  closeBtn.addEventListener('click', () => close());
  header.append(title, closeBtn);
  const body = el('div', 'floor-map-body');
  const frame = el('div', 'floor-map-frame');
  const canvas = el('canvas');
  const you = el('div', 'floor-map-you');
  frame.append(canvas, you);
  body.append(frame);
  const legend = el('div', 'floor-map-legend');
  for (const [cls, label] of Object.entries(t.legend)) {
    const item = el('span', 'floor-map-key');
    const swatch = el('span', 'floor-map-swatch');
    swatch.style.background = v.colors[cls];
    item.append(swatch, label);
    item.dataset.kind = cls;
    legend.append(item);
  }
  panel.append(header, body, legend);
  container.append(panel);

  let state = null;
  let shown = false;
  let over = false; // the run has ended: the end screen stays, no map over it
  let otherModal = false; // the menu, title or a lore card is open: no map over it
  let emitting = false;
  const setModal = (open_) => { emitting = true; EventBus.emit('modal:changed', open_); emitting = false; };
  EventBus.on('modal:changed', (open_) => { if (!emitting) otherModal = open_; });

  // What a square draws as: visuals.mapView.terrain names a colour for the cell, anything else is floor.
  const kindOf = (cell) => v.terrain[cell] ?? 'floor';

  function render() {
    if (!state) return;
    const { grid, memory, player, run } = state;
    title.textContent = format(t.title, { floor: run.floor, total: run.totalFloors });
    const gw = grid.width;
    const gh = grid.height;
    // The biggest whole-pixel square that fits the floor in the space under the header.
    const room = body.getBoundingClientRect();
    const pad = v.padding ?? 8;
    const sq = Math.max(2, Math.min(v.maxSquare ?? 32, Math.floor(Math.min((room.width - pad * 2) / gw, (room.height - pad * 2) / gh))));
    const dpr = Math.min(window.devicePixelRatio || 1, data.config.viewport.maxDevicePixelRatio ?? 3);
    canvas.width = Math.round(gw * sq * dpr);
    canvas.height = Math.round(gh * sq * dpr);
    canvas.style.width = `${gw * sq}px`;
    canvas.style.height = `${gh * sq}px`;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = v.background;
    ctx.fillRect(0, 0, gw * sq, gh * sq);
    const marks = [];
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        if (!memory.has(key(x, y))) continue;
        const kind = kindOf(getCell(grid, x, y));
        ctx.fillStyle = v.colors[kind] ?? v.colors.floor;
        ctx.fillRect(x * sq, y * sq, sq, sq);
        if (v.glyphs?.[kind]) marks.push([x, y, v.glyphs[kind]]);
      }
    }
    // The legend lists only what this map shows (no "Secret door" in a dungeon without them).
    const present = new Set(['you']);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (memory.has(key(x, y))) present.add(kindOf(getCell(grid, x, y)));
    for (const item of legend.children) item.hidden = !present.has(item.dataset.kind);
    // The stairs: a dark sign on their bright square, when the squares are big enough to read it.
    if (sq >= (v.glyphMinSquare ?? 12)) {
      ctx.fillStyle = v.glyphColor;
      ctx.font = format(data.visuals.font, { size: Math.round(sq * 0.85) });
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const [x, y, g] of marks) ctx.fillText(g, (x + 0.5) * sq, (y + 0.55) * sq);
    }
    // You: a ring that pulses (main.css), at least youMin pixels across so it shows on a phone.
    const size = Math.max(sq * (v.youScale ?? 1.6), v.youMin ?? 10);
    you.style.width = you.style.height = `${size}px`;
    you.style.left = `${(player.x + 0.5) * sq - size / 2}px`;
    you.style.top = `${(player.y + 0.5) * sq - size / 2}px`;
    you.style.borderColor = v.colors.you;
  }

  function open() {
    if (shown || !state || over || otherModal) return;
    EventBus.emit('ui:back'); // closes the Pack, a quick menu or aiming first, so overlays don't stack
    shown = true;
    panel.classList.remove('hidden');
    render();
    EventBus.emit('overlay:opened');
    setModal(true); // keys belong to the map while it's open (Escape and Tab close it)
    EventBus.emit('map:shown', true);
  }
  function close() {
    if (!shown) return;
    shown = false;
    panel.classList.add('hidden');
    EventBus.emit('overlay:closed');
    setModal(false);
    EventBus.emit('map:shown', false);
  }

  EventBus.on('map:toggle', () => (shown ? close() : open()));
  EventBus.on('ui:back', close);
  EventBus.on('state:changed', (s) => { state = s; if (shown) render(); });
  EventBus.on('run:starting', () => { over = false; close(); });
  EventBus.on('player:died', () => { over = true; close(); });
  EventBus.on('player:won', () => { over = true; close(); });
  window.addEventListener('resize', () => { if (shown) render(); });
}
