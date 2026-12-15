// The dungeon's story (lore.js): shown before floor 1 of a new run, and from the menu ("The story").
// Blocks the game's keys while open; Enter, Escape or the button closes it.

import { EventBus } from '../core/event-bus.js?v=0.18.18';

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = text;
  return e;
}

export function createLoreCard(parent, data) {
  const t = data.text.lore;
  const card = el('div', 'lore hidden');
  parent.append(card);
  const isOpen = () => !card.classList.contains('hidden');

  function close() {
    if (!isOpen()) return;
    card.classList.add('hidden');
    EventBus.emit('overlay:closed');
    EventBus.emit('modal:changed', false);
  }

  // Opens a moment later: the title screen closes (and frees the keys) right after a run starts.
  EventBus.on('lore:show', (tale) => setTimeout(() => show(tale), 0));
  function show(tale) {
    const enter = el('button', null, t.enter);
    enter.addEventListener('click', close);
    card.replaceChildren(
      el('h2', null, tale.name),
      el('h3', null, t.history), el('p', null, tale.history),
      el('h3', null, t.threat), el('p', null, tale.threat),
      enter,
    );
    card.classList.remove('hidden');
    EventBus.emit('overlay:opened');
    EventBus.emit('modal:changed', true);
  }
  EventBus.on('ui:back', close);
  EventBus.on('run:starting', () => card.classList.add('hidden'));
  window.addEventListener('keydown', (e) => { if (isOpen() && e.key === 'Enter') { e.preventDefault(); close(); } });
}
