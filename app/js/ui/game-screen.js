// Game screen layout: status row, map canvas, message log, action bar, death overlay.

import { EventBus } from '../core/event-bus.js';
import { format } from '../util/format.js';
import { getCell, key } from '../game/grid.js';

function el(tag, className, textContent) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (textContent !== undefined) node.textContent = textContent;
  return node;
}

// Builds the inspect text for a tile: terrain, states, light, and any visible monster.
function inspectLines(state, data, x, y) {
  const { text } = data;
  const k = key(x, y);
  if (!state.memory.has(k)) return [text.inspect.unknown];
  const cell = getCell(state.grid, x, y);
  const lines = [state.terrain[cell].name];
  const tileState = state.env.get(k);
  if (tileState) {
    const names = Object.keys(text.inspect.states).filter((s) => tileState[s]).map((s) => text.inspect.states[s]);
    if (names.length) lines[0] += ` (${names.join(', ')})`;
  }
  if (state.player.x === x && state.player.y === y) lines.unshift(text.inspect.you);
  if (state.visible.has(k)) {
    const monster = state.monsters.find((m) => m.x === x && m.y === y);
    if (monster) {
      const def = data.monsters.find((d) => d.id === monster.type);
      lines.unshift(`${def.name} — ${format(text.inspect.hp, { hp: monster.hp, max: monster.maxHp })}`);
    }
    const light = state.light.get(k);
    if (light?.names?.size) lines.push(format(text.inspect.lit, { sources: [...light.names].join(', ') }));
  }
  return lines;
}

export function buildGameScreen(root, data) {
  const { text } = data;
  const screen = el('div', 'game-screen');
  const hud = el('div', 'hud');
  const mapWrap = el('div', 'map-wrap');
  const canvas = el('canvas', 'map');
  const death = el('div', 'death hidden');
  const logBox = el('div', 'log');
  const actions = el('div', 'actions');
  const waitBtn = el('button', null, text.actions.wait);
  const descendBtn = el('button', null, text.actions.descend);
  const torchBtn = el('button', null, text.actions.torch);
  const tooltip = el('div', 'inspect hidden');
  const SVG = 'http://www.w3.org/2000/svg';
  const callout = document.createElementNS(SVG, 'svg');
  callout.setAttribute('class', 'callout hidden');
  const line = document.createElementNS(SVG, 'line');
  const marker = document.createElementNS(SVG, 'rect');
  callout.append(line, marker);
  let camera = null;
  EventBus.on('camera:changed', (c) => { camera = c; });

  mapWrap.append(canvas, callout, tooltip, death);
  actions.append(waitBtn, torchBtn, descendBtn);
  let latestState = null;
  screen.append(hud, mapWrap, logBox, actions);
  root.replaceChildren(screen);

  const messages = [];
  const MAX_LINES = 2;

  waitBtn.addEventListener('click', () => EventBus.emit('command', { t: 'wait' }));
  descendBtn.addEventListener('click', () => EventBus.emit('command', { t: 'descend' }));
  torchBtn.addEventListener('click', () => EventBus.emit('torch:start'));

  let targetingActive = false;
  EventBus.on('targeting:changed', (t) => {
    torchBtn.textContent = t ? text.actions.cancel : text.actions.torch;
    if (t && !targetingActive) EventBus.emit('log', text.log.torchTargeting);
    targetingActive = !!t;
  });

  // Inspect panel sits in a corner away from the tile, with a faint line pointing at it,
  // so it never covers what you're looking at.
  EventBus.on('inspect:show', ({ x, y }) => {
    if (!latestState || !camera) return;
    tooltip.replaceChildren(...inspectLines(latestState, data, x, y).map((text_) => el('div', null, text_)));
    tooltip.classList.remove('hidden');
    callout.classList.remove('hidden');

    const size = camera.tile;
    const cx = camera.originX + (x + 0.5) * size;
    const cy = camera.originY + (y + 0.5) * size;
    const W = mapWrap.clientWidth;
    const H = mapWrap.clientHeight;
    const pw = tooltip.offsetWidth;
    const ph = tooltip.offsetHeight;
    const margin = 8;
    const onRight = cx < W / 2; // panel on the side opposite the tile
    const onBottom = cy < ph + margin * 4; // tile near the top: panel goes to the bottom
    const left = onRight ? W - pw - margin : margin;
    const top = onBottom ? H - ph - margin : margin;
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;

    const anchorX = onRight ? left : left + pw;
    const anchorY = onBottom ? top : top + ph;
    line.setAttribute('x1', anchorX);
    line.setAttribute('y1', anchorY);
    line.setAttribute('x2', cx);
    line.setAttribute('y2', cy);
    marker.setAttribute('x', cx - size / 2 + 1);
    marker.setAttribute('y', cy - size / 2 + 1);
    marker.setAttribute('width', size - 2);
    marker.setAttribute('height', size - 2);
    line.setAttribute('stroke', data.visuals.inspect.lineColor);
    marker.setAttribute('stroke', data.visuals.inspect.lineColor);
  });
  EventBus.on('inspect:hide', () => {
    tooltip.classList.add('hidden');
    callout.classList.add('hidden');
  });

  // Registered before the game's own restart handler runs, so the old run's log is cleared first.
  EventBus.on('run:restart', () => { messages.length = 0; logBox.replaceChildren(); });

  EventBus.on('log', (line) => {
    messages.push(line);
    while (messages.length > MAX_LINES) messages.shift();
    logBox.replaceChildren(...messages.map((m, i) => el('div', i === messages.length - 1 ? 'new' : null, m)));
  });

  EventBus.on('state:changed', (state) => {
    latestState = state;
    const { player, run } = state;
    const h = text.hud;
    const [lo, hi] = player.weapon.damage;
    hud.textContent = `${h.health} ${Math.max(0, player.hp)}/${player.maxHp} · ${h.damage} ${lo}–${hi} · `
      + `${h.armor} ${player.armor.armor} · ${h.glow} ${player.glow} · ${h.floor}${run.floor}`;
    hud.classList.toggle('low', player.hp <= player.maxHp / 3);
    const cell = getCell(state.grid, player.x, player.y);
    descendBtn.disabled = state.terrain[cell].action !== 'descend';
    torchBtn.disabled = player.light?.element !== 'fire';
    if (!state.dead) death.classList.add('hidden');
  });

  EventBus.on('player:died', ({ floor, killer }) => {
    const restart = el('button', null, text.death.restart);
    restart.addEventListener('click', () => EventBus.emit('run:restart'));
    death.replaceChildren(
      el('h2', null, text.death.title),
      el('p', null, format(text.death.detail, { floor, killer })),
      restart,
    );
    death.classList.remove('hidden');
  });

  return { canvas };
}
