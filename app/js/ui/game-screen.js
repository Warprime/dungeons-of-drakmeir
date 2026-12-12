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

  mapWrap.append(canvas, tooltip, death);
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

  EventBus.on('inspect:show', ({ x, y, left, top }) => {
    if (!latestState) return;
    tooltip.replaceChildren(...inspectLines(latestState, data, x, y).map((line) => el('div', null, line)));
    tooltip.classList.remove('hidden');
    const maxLeft = mapWrap.clientWidth - tooltip.offsetWidth - 4;
    tooltip.style.left = `${Math.max(4, Math.min(maxLeft, left + 12))}px`;
    tooltip.style.top = `${Math.max(4, top - tooltip.offsetHeight - 12)}px`;
  });
  EventBus.on('inspect:hide', () => tooltip.classList.add('hidden'));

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
