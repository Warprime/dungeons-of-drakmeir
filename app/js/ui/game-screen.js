// Game screen layout: status row, map canvas, message log, action bar, death overlay.

import { EventBus } from '../core/event-bus.js';
import { format } from '../util/format.js';
import { getCell } from '../game/grid.js';

function el(tag, className, textContent) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (textContent !== undefined) node.textContent = textContent;
  return node;
}

export function buildGameScreen(root, text) {
  const screen = el('div', 'game-screen');
  const hud = el('div', 'hud');
  const mapWrap = el('div', 'map-wrap');
  const canvas = el('canvas', 'map');
  const death = el('div', 'death hidden');
  const logBox = el('div', 'log');
  const actions = el('div', 'actions');
  const waitBtn = el('button', null, text.actions.wait);
  const descendBtn = el('button', null, text.actions.descend);

  mapWrap.append(canvas, death);
  actions.append(waitBtn, descendBtn);
  screen.append(hud, mapWrap, logBox, actions);
  root.replaceChildren(screen);

  const messages = [];
  const MAX_LINES = 2;

  waitBtn.addEventListener('click', () => EventBus.emit('command', { t: 'wait' }));
  descendBtn.addEventListener('click', () => EventBus.emit('command', { t: 'descend' }));

  // Registered before the game's own restart handler runs, so the old run's log is cleared first.
  EventBus.on('run:restart', () => { messages.length = 0; logBox.replaceChildren(); });

  EventBus.on('log', (line) => {
    messages.push(line);
    while (messages.length > MAX_LINES) messages.shift();
    logBox.replaceChildren(...messages.map((m, i) => el('div', i === messages.length - 1 ? 'new' : null, m)));
  });

  EventBus.on('state:changed', (state) => {
    const { player, run } = state;
    const h = text.hud;
    const [lo, hi] = player.weapon.damage;
    hud.textContent = `${h.health} ${Math.max(0, player.hp)}/${player.maxHp} · ${h.damage} ${lo}–${hi} · `
      + `${h.armor} ${player.armor.armor} · ${h.glow} ${player.glow} · ${h.floor}${run.floor}`;
    hud.classList.toggle('low', player.hp <= player.maxHp / 3);
    const cell = getCell(state.grid, player.x, player.y);
    descendBtn.disabled = state.terrain[cell].action !== 'descend';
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
