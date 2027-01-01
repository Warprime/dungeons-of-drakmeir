// The dungeon's story (lore.js): shown before floor 1 of a new run, and from the menu ("The story").
// Also the world prologue (text.json world): once per device before the first story, and from the
// menu ("The World"). Blocks the game's keys while open; Enter, Escape or the button closes it.

import { EventBus } from '../core/event-bus.js?v=0.20.36';
import { getSettings, setSetting } from '../core/settings.js?v=0.20.36';
import { format } from '../util/format.js?v=0.20.36';

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = text;
  return e;
}

// A story paragraph with its key phrases (lore.json: wrapped in *stars*) highlighted (Eric 2026-12-29:
// after the tenth read you only want the important part).
function storyText(text) {
  const p = el('p');
  text.split('*').forEach((part, i) => { if (part) p.append(i % 2 ? el('mark', 'lore-key', part) : part); });
  return p;
}

export function createLoreCard(parent, data) {
  const t = data.text.lore;
  const w = data.text.world;
  const wyrm = { wyrm: data.lore.world.wyrm.name, wyrmTitle: data.lore.world.wyrm.title };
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
  // The first story on this device comes after the world prologue.
  let next = null;
  EventBus.on('lore:show', (tale) => setTimeout(() => {
    if (getSettings()?.seenWorld) { show(tale); return; }
    setSetting('seenWorld', true);
    showWorld(() => show(tale));
  }, 0));
  EventBus.on('lore:world', () => setTimeout(() => showWorld(null), 0));

  function open(...children) {
    card.replaceChildren(...children);
    card.scrollTop = 0;
    if (isOpen()) return;
    card.classList.remove('hidden');
    EventBus.emit('overlay:opened');
    EventBus.emit('modal:changed', true);
  }
  function showWorld(then) {
    next = then;
    const go = el('button', null, then ? w.continue : w.close);
    go.addEventListener('click', advance);
    open(el('h2', null, w.title), ...w.paragraphs.map((p) => el('p', null, format(p, wyrm))), go);
  }
  // Continue from the prologue to the story, or close.
  function advance() {
    const then = next;
    next = null;
    if (then) then(); else close();
  }
  function show(tale) {
    const enter = el('button', null, t.enter);
    enter.addEventListener('click', close);
    open(
      el('h2', null, tale.name),
      el('h3', null, t.history), storyText(tale.history),
      el('h3', null, t.threat), storyText(tale.threat),
      enter,
    );
  }
  EventBus.on('ui:back', () => { next = null; close(); });
  EventBus.on('run:starting', () => card.classList.add('hidden'));
  window.addEventListener('keydown', (e) => { if (isOpen() && e.key === 'Enter') { e.preventDefault(); advance(); } });
}
