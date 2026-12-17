// Levelling UI: the XP bar under the top bar, "+XP" numbers that drop from the bar
// (so your eye goes up to it, Eric), and the level-up card with three perk choices.

import { EventBus } from '../core/event-bus.js?v=0.19.22';
import { format } from '../util/format.js?v=0.19.22';
import { getSettings } from '../core/settings.js?v=0.19.22';
import { xpToReach, rankOf } from '../game/progression.js?v=0.19.22';

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = text;
  return e;
}

export function createLevelUi(root, mapWrap, data) {
  const prog = data.progression;
  const t = data.text.levelUp;
  const hud = root.querySelector('.hud');
  const bar = el('div', 'xp-bar');
  const fill = el('div', 'xp-fill');
  bar.append(fill);
  hud.append(bar);
  const floats = el('div', 'xp-floats');
  mapWrap.append(floats);
  const card = el('div', 'levelup hidden');
  mapWrap.append(card);

  let state = null;
  let playing = false;
  let waiting = null; // an offer to show once the turn has finished playing

  function renderBar() {
    if (!state) return;
    const p = state.player;
    const from = xpToReach(prog, p.level ?? 1);
    const to = xpToReach(prog, (p.level ?? 1) + 1);
    fill.style.width = `${Math.max(0, Math.min(1, ((p.xp ?? 0) - from) / Math.max(1, to - from))) * 100}%`;
  }

  // "+4 XP" drops down from the bar and fades.
  function floatXp(amount) {
    if (!getSettings().popups) return;
    const f = el('div', 'xp-float', format(t.xpGain, { amount }));
    f.style.left = `${8 + (floats.childElementCount % 3) * 46}px`;
    floats.append(f);
    f.addEventListener('animationend', () => f.remove());
  }

  function show(offer) {
    if (playing) { waiting = offer; return; }
    const p = state.player;
    card.replaceChildren(
      el('h2', null, format(t.title, { level: offer.level })),
      el('p', 'levelup-sub', format(t.subtitle, { hp: prog.levels.hpPerLevel })),
    );
    for (const id of offer.perks) {
      const perk = prog.perks.list[id];
      const b = el('button', 'perk');
      b.append(el('span', 'perk-name', perk.name), el('span', 'perk-rank', format(t.rank, { rank: rankOf(p, id) + 1, max: perk.maxRank })),
        el('span', 'perk-desc', perk.description));
      b.addEventListener('click', () => { card.classList.add('hidden'); EventBus.emit('perk:choose', id); });
      card.append(b);
    }
    card.classList.remove('hidden');
    EventBus.emit('sfx', { name: 'levelUp' });
  }

  EventBus.on('state:changed', (s) => { state = s; renderBar(); });
  EventBus.on('xp:gain', ({ amount }) => { floatXp(amount); renderBar(); });
  EventBus.on('turn:begin', () => { playing = true; });
  EventBus.on('turn:end', () => {
    playing = false;
    if (waiting) { const o = waiting; waiting = null; show(o); }
  });
  EventBus.on('levelup:offer', show);
  EventBus.on('run:starting', () => { card.classList.add('hidden'); waiting = null; playing = false; floats.replaceChildren(); });
}
